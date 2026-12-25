import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import { setupMediaRoutes } from "./server/mediaManager";
import { createApiRouter } from "./server/apiRouter";
import {
  cloudflareContextMiddleware,
  createRateLimiter,
  getCdnBaseUrl,
  securityHeadersMiddleware,
  setEdgeCacheHeaders,
  verifyTurnstileToken,
} from "./server/cloudflareSecurity";
import { isAllowedOfflineMediaUrl } from "./functions/api/media/offline-proxy";
import { Readable } from "stream";

async function startServer() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.use(cloudflareContextMiddleware);
  app.use(securityHeadersMiddleware);
  app.use(express.json({ limit: "10mb" }));
  app.use(express.urlencoded({ extended: true, limit: "10mb" }));
  const PORT = 3000;

  // Targeted rate limiters using real client IP (CF-Connecting-IP aware)
  const apiLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 180,
    keyPrefix: "api",
    skip: (req) =>
      req.path === "/health" ||
      req.path === "/v1/health" ||
      req.path.startsWith("/media/stream/"),
  });
  const uploadLimiter = createRateLimiter({
    windowMs: 10 * 60_000,
    max: 20,
    keyPrefix: "upload",
    message: "Upload limit reached. Please wait a few minutes before uploading again.",
  });
  const translateLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 30,
    keyPrefix: "translate",
  });
  const autoIndexLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 30,
    keyPrefix: "autoindex",
  });
  const turnstileLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 30,
    keyPrefix: "turnstile",
  });

  // Prevent accidental CDN caching of dynamic API responses by default
  app.use("/api", (req, res, next) => {
    if (
      !req.path.startsWith("/media/stream/") &&
      req.path !== "/indexed-content"
    ) {
      setEdgeCacheHeaders(res, { noStore: true });
    }
    next();
  });
  app.use("/api", apiLimiter);
  app.use(["/api/media/upload", "/api/v1/media/upload"], uploadLimiter);

  // Cloudflare non-secret readiness check and Turnstile token verification
  app.get("/api/security/cloudflare-status", (req, res) => {
    setEdgeCacheHeaders(res, { noStore: true });
    res.json({
      proxiedViaCloudflare: Boolean(req.cf?.proxied),
      cfCountry: req.cf?.country || null,
      originVerifyEnabled: Boolean(process.env.CLOUDFLARE_ORIGIN_VERIFY_SECRET?.trim()),
      turnstileEnabled: Boolean(process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY?.trim()),
      cdnConfigured: Boolean(getCdnBaseUrl()),
    });
  });

  app.get("/api/location/country", (req, res) => {
    setEdgeCacheHeaders(res, { noStore: true });
    const headerCandidates = [
      req.cf?.country,
      req.headers["cf-ipcountry"],
      req.headers["x-appengine-country"],
      req.headers["cloudfront-viewer-country"],
      req.headers["x-vercel-ip-country"],
    ];
    let country: string | null = null;
    for (const candidate of headerCandidates) {
      const value = Array.isArray(candidate) ? candidate[0] : candidate;
      if (typeof value === "string") {
        const upper = value.trim().toUpperCase();
        if (/^[A-Z]{2}$/.test(upper) && upper !== "XX" && upper !== "T1" && upper !== "ZZ") {
          country = upper;
          break;
        }
      }
    }
    res.json({ country });
  });

  app.post("/api/security/verify-turnstile", turnstileLimiter, async (req, res) => {
    const token = req.body?.token;
    const result = await verifyTurnstileToken(token, req.cf?.ip);
    if (!result.ok) {
      return res.status(403).json({
        success: false,
        configured: result.configured,
        error: "Human verification failed. Please try again.",
        errorCodes: result.errorCodes,
      });
    }
    return res.json({
      success: true,
      configured: result.configured,
      skipped: Boolean(result.skipped),
    });
  });

  // Same-origin streaming proxy for saving Firebase Storage videos into browser IndexedDB
  app.get("/api/media/offline-proxy", async (req, res) => {
    const rawTarget = typeof req.query.url === "string" ? req.query.url : "";
    const target = isAllowedOfflineMediaUrl(rawTarget);
    if (!target) {
      return res.status(403).json({ error: "Media URL is not allowed for offline proxy." });
    }

    try {
      const upstream = await fetch(target.toString(), {
        method: "GET",
        redirect: "follow",
      });
      if (!upstream.ok || !upstream.body) {
        return res
          .status(upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502)
          .json({ error: `Upstream storage returned ${upstream.status}.` });
      }

      const rawContentType = (upstream.headers.get("content-type") || "").toLowerCase();
      const safeContentType =
        rawContentType.startsWith("video/") ||
        rawContentType.startsWith("image/") ||
        rawContentType.startsWith("application/octet-stream")
          ? upstream.headers.get("content-type")!
          : "video/mp4";

      res.setHeader("Content-Type", safeContentType);
      res.setHeader("Content-Disposition", "inline");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "private, max-age=3600");

      const contentLength = upstream.headers.get("content-length");
      if (contentLength && /^\d+$/.test(contentLength)) {
        res.setHeader("Content-Length", contentLength);
      }

      const nodeStream = Readable.fromWeb(upstream.body as unknown as import("stream/web").ReadableStream);
      nodeStream.on("error", () => {
        if (!res.headersSent) res.status(502).end();
        else res.end();
      });
      nodeStream.pipe(res);
    } catch {
      if (!res.headersSent) {
        res.status(502).json({ error: "Failed to fetch media from storage host." });
      }
    }
  });

  // Mount media storage, video streaming and referential asset management
  setupMediaRoutes(app);

  // Mount Buvaki REST API for Native Desktop Apps (Python PyQt/Tkinter) and Web
  app.use("/api", createApiRouter());
  app.get("/docs", (req, res) => res.redirect("/api/docs"));

  // Google Translate & Gemini AI Translation endpoint
  app.post("/api/translate", translateLimiter, async (req, res) => {
    try {
      const { text, title, content, targetLanguage, targetCode } = req.body || {};
      const MAX_TEXT_LENGTH = 5000;
      const safeTarget =
        typeof targetLanguage === "string" && targetLanguage.trim()
          ? targetLanguage.trim().slice(0, 40)
          : "Spanish";

      const langMap: Record<string, string> = {
        English: 'en',
        Spanish: 'es',
        French: 'fr',
        German: 'de',
        Japanese: 'ja',
        Chinese: 'zh-CN',
        Arabic: 'ar',
        Portuguese: 'pt',
        Hindi: 'hi',
        Swahili: 'sw',
      };

      const rawCode =
        typeof targetCode === "string" && targetCode.trim()
          ? targetCode.trim()
          : langMap[safeTarget] || safeTarget.toLowerCase().slice(0, 2) || 'es';
      const langCode = /^[a-z]{2,3}(-[A-Za-z]{2})?$/.test(rawCode) ? rawCode : 'es';
      const target = safeTarget;

      if (
        (typeof text === "string" && text.length > MAX_TEXT_LENGTH) ||
        (typeof title === "string" && title.length > MAX_TEXT_LENGTH) ||
        (typeof content === "string" && content.length > MAX_TEXT_LENGTH)
      ) {
        return res.status(400).json({ error: "Text exceeds maximum allowed length" });
      }

      const performTranslation = async (inputStr: string): Promise<string> => {
        if (!inputStr || !inputStr.trim()) return "";

        // 1. Try Google Translate free GTX API
        try {
          const gtxUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${langCode}&dt=t&q=${encodeURIComponent(inputStr)}`;
          const gtxRes = await fetch(gtxUrl);
          if (gtxRes.ok) {
            const data = await gtxRes.json();
            if (Array.isArray(data) && Array.isArray(data[0])) {
              const translated = data[0].map((item: any) => item[0]).filter(Boolean).join('');
              if (translated && translated.trim()) {
                return translated.trim();
              }
            }
          }
        } catch (gtxErr) {
          console.warn("Google GTX translation failed, trying Gemini:", gtxErr);
        }

        // 2. Try Gemini API if key is present
        if (process.env.GEMINI_API_KEY) {
          try {
            const ai = new GoogleGenAI({ 
              apiKey: process.env.GEMINI_API_KEY,
              httpOptions: {
                headers: {
                  'User-Agent': 'aistudio-build',
                }
              }
            });
            const prompt = `Translate the following text into ${target}. Preserve tone, emojis, and formatting. Output ONLY the translated text without commentary or quotes:\n\n${inputStr}`;
            const geminiRes = await ai.models.generateContent({
              model: "gemini-3.6-flash",
              contents: prompt,
            });
            if (geminiRes.text && geminiRes.text.trim()) {
              return geminiRes.text.trim();
            }
          } catch (geminiErr) {
            console.warn("Gemini translation error:", geminiErr);
          }
        }

        return inputStr;
      };

      if (title !== undefined || content !== undefined) {
        const [translatedTitle, translatedContent] = await Promise.all([
          title ? performTranslation(title) : Promise.resolve(""),
          content ? performTranslation(content) : Promise.resolve(""),
        ]);

        return res.json({
          translatedTitle: translatedTitle || title,
          translatedContent: translatedContent || content,
          translatedText: translatedTitle || title,
          language: target,
        });
      }

      if (text) {
        const translatedText = await performTranslation(text);
        return res.json({
          translatedText: translatedText || text,
          language: target,
        });
      }

      return res.status(400).json({ error: "Text, title, or content is required" });
    } catch (err: any) {
      console.error("Translation Endpoint Error:", err);
      const target = req.body.targetLanguage || "Spanish";
      return res.json({
        translatedTitle: req.body.title ? `[${target}] ${req.body.title}` : undefined,
        translatedContent: req.body.content ? `[${target}] ${req.body.content}` : undefined,
        translatedText: req.body.text ? `[${target}] ${req.body.text}` : req.body.title,
        language: target,
        isFallback: true
      });
    }
  });

  // ==========================================
  // SEO, SEARCH ENGINE & AUTO-INDEXING ROUTES
  // ==========================================

  // In-memory cache & registry for auto-indexed items on server
  const serverIndexedItems: Map<string, any> = new Map();

  // Helper to escape XML
  const escapeXml = (unsafe: string): string => {
    return (unsafe || '').replace(/[<>&'"]/g, (c) => {
      switch (c) {
        case '<': return '&lt;';
        case '>': return '&gt;';
        case '&': return '&amp;';
        case '\'': return '&apos;';
        case '"': return '&quot;';
        default: return c;
      }
    });
  };

  // Helper to fetch live posts and subbuvakis from Firestore REST API
  const fetchLiveContentForSitemap = async () => {
    const DOMAIN = 'https://buvaki.com';
    const staticEntries = [
      { loc: `${DOMAIN}/`, priority: '1.0', changefreq: 'daily' },
      { loc: `${DOMAIN}/longs`, priority: '1.0', changefreq: 'daily' },
      { loc: `${DOMAIN}/chat`, priority: '0.8', changefreq: 'daily' },
      { loc: `${DOMAIN}/explore`, priority: '0.8', changefreq: 'weekly' },
    ];

    const subBuvakiEntries: Array<{ loc: string; priority: string; changefreq: string }> = [
      { loc: `${DOMAIN}/b/photography`, priority: '0.8', changefreq: 'weekly' },
      { loc: `${DOMAIN}/b/tech`, priority: '0.8', changefreq: 'weekly' },
      { loc: `${DOMAIN}/b/design`, priority: '0.8', changefreq: 'weekly' },
      { loc: `${DOMAIN}/b/gaming`, priority: '0.8', changefreq: 'weekly' },
      { loc: `${DOMAIN}/b/cyberpunk`, priority: '0.8', changefreq: 'weekly' },
      { loc: `${DOMAIN}/b/general`, priority: '0.8', changefreq: 'weekly' },
    ];

    const postAndVideoEntries: Array<{
      loc: string;
      lastmod: string;
      priority: string;
      changefreq: string;
      video?: {
        thumbnailLoc: string;
        title: string;
        description: string;
        contentLoc: string;
        duration: number;
        publicationDate: string;
      };
    }> = [];

    // Check cached / registered items
    for (const item of serverIndexedItems.values()) {
      const type = item.type;
      const isVideo = type === 'short' || type === 'long' || item.videoUrl;
      const path = isVideo && type === 'short' ? `/short/${item.id}` : isVideo && type === 'long' ? `/long/${item.id}` : `/post/${item.id}`;
      const loc = `${DOMAIN}${path}`;
      const now = new Date().toISOString().split('T')[0];

      postAndVideoEntries.push({
        loc,
        lastmod: item.publishedTime?.split('T')[0] || now,
        priority: isVideo ? '0.85' : '0.7',
        changefreq: 'weekly',
        video: isVideo ? {
          thumbnailLoc: item.imageUrl || `${DOMAIN}/og-image.png`,
          title: item.title || 'Buvaki Video',
          description: item.description || item.title || 'Watch on Buvaki',
          contentLoc: item.videoUrl || loc,
          duration: item.duration ? 120 : 60,
          publicationDate: item.publishedTime?.split('T')[0] || now,
        } : undefined,
      });
    }

    return { staticEntries, subBuvakiEntries, postAndVideoEntries };
  };

  // 1. ROBOTS.TXT
  app.get("/robots.txt", (req, res) => {
    setEdgeCacheHeaders(res, {
      browserMaxAge: 3600,
      edgeMaxAge: 3600,
      staleWhileRevalidate: 86400,
    });
    res.type("text/plain");
    res.send(`User-agent: *
Allow: /

# Sitemaps
Sitemap: https://buvaki.com/sitemap.xml
`);
  });

  // 2. SITEMAP.XML (Google Video & Web standard)
  app.get("/sitemap.xml", async (req, res) => {
    try {
      const { staticEntries, subBuvakiEntries, postAndVideoEntries } = await fetchLiveContentForSitemap();
      const now = new Date().toISOString().split('T')[0];

      let xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">
`;

      // Static pages
      for (const entry of staticEntries) {
        xml += `  <url>
    <loc>${escapeXml(entry.loc)}</loc>
    <lastmod>${now}</lastmod>
    <changefreq>${entry.changefreq}</changefreq>
    <priority>${entry.priority}</priority>
  </url>\n`;
      }

      // Sub-Buvakis
      for (const sub of subBuvakiEntries) {
        xml += `  <url>
    <loc>${escapeXml(sub.loc)}</loc>
    <lastmod>${now}</lastmod>
    <changefreq>${sub.changefreq}</changefreq>
    <priority>${sub.priority}</priority>
  </url>\n`;
      }

      // Posts, Shorts, and Longs
      for (const post of postAndVideoEntries) {
        let videoXml = '';
        if (post.video) {
          videoXml = `
    <video:video>
      <video:thumbnail_loc>${escapeXml(post.video.thumbnailLoc)}</video:thumbnail_loc>
      <video:title>${escapeXml(post.video.title)}</video:title>
      <video:description>${escapeXml(post.video.description)}</video:description>
      <video:content_loc>${escapeXml(post.video.contentLoc)}</video:content_loc>
      <video:publication_date>${post.video.publicationDate}</video:publication_date>
      <video:duration>${post.video.duration}</video:duration>
    </video:video>`;
        }

        xml += `  <url>
    <loc>${escapeXml(post.loc)}</loc>
    <lastmod>${post.lastmod}</lastmod>
    <changefreq>${post.changefreq}</changefreq>
    <priority>${post.priority}</priority>${videoXml}
  </url>\n`;
      }

      xml += `</urlset>`;

      setEdgeCacheHeaders(res, {
        browserMaxAge: 3600,
        edgeMaxAge: 3600,
        staleWhileRevalidate: 86400,
      });
      res.type("application/xml");
      res.send(xml);
    } catch (err: any) {
      console.error("Error generating sitemap:", err);
      res.status(500).send("Error generating sitemap");
    }
  });

  // 3. API AUTO-INDEX (Receives and indexes new posts, shorts, longs, subbuvakis)
  app.post("/api/autoindex", autoIndexLimiter, (req, res) => {
    try {
      const { item, items } = req.body || {};
      const rawList = Array.isArray(items) ? items : item ? [item] : [];
      const listToProcess = rawList.slice(0, 50);

      let processed = 0;
      for (const entry of listToProcess) {
        if (entry && typeof entry.id === "string" && entry.id.trim() && entry.id.length <= 128) {
          serverIndexedItems.set(entry.id.trim(), {
            ...entry,
            id: entry.id.trim(),
            indexedAt: new Date().toISOString(),
          });
          processed += 1;
        }
      }

      return res.json({
        success: true,
        indexedCount: serverIndexedItems.size,
        message: `Successfully auto-indexed ${processed} items.`,
      });
    } catch (err: any) {
      console.error("Auto-index error:", err);
      return res.status(500).json({ error: "Failed to process auto-index request" });
    }
  });

  // 4. API INDEXED CONTENT (JSON feed of all indexed pages, posts, shorts, longs)
  app.get("/api/indexed-content", (req, res) => {
    setEdgeCacheHeaders(res, {
      browserMaxAge: 60,
      edgeMaxAge: 300,
      staleWhileRevalidate: 600,
    });
    const all = Array.from(serverIndexedItems.values());
    const stats = {
      totalIndexed: all.length,
      postsCount: all.filter((i) => i.type === 'post').length,
      shortsCount: all.filter((i) => i.type === 'short').length,
      longsCount: all.filter((i) => i.type === 'long').length,
      subBuvakisCount: all.filter((i) => i.type === 'subBuvaki').length,
      lastIndexed: new Date().toISOString(),
    };

    return res.json({ stats, items: all });
  });

  // Safe JSON error handler for API routes (e.g. upload size/type limits, malformed JSON)
  app.use("/api", (err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) {
      return next(err);
    }
    const status = err?.status || (err?.code === "LIMIT_FILE_SIZE" ? 413 : 400);
    const safeMessage =
      err?.code === "LIMIT_FILE_SIZE"
        ? "Uploaded file exceeds the maximum allowed size."
        : err?.type === "entity.parse.failed"
        ? "Invalid JSON request body."
        : status >= 500
        ? "Internal server error"
        : err?.message || "Request could not be processed";
    return res.status(status).json({ error: safeMessage });
  });

  // Vite middleware for development vs production
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use('/assets', express.static(path.join(distPath, 'assets'), {
      maxAge: '1y',
      immutable: true,
      setHeaders: (res) => {
        setEdgeCacheHeaders(res, {
          browserMaxAge: 31536000,
          edgeMaxAge: 31536000,
          immutable: true,
        });
      },
    }));
    app.use(express.static(distPath, {
      setHeaders: (res, filePath) => {
        if (path.basename(filePath) === 'index.html') {
          res.setHeader('Cache-Control', 'no-cache');
          res.setHeader('CDN-Cache-Control', 'no-store');
          res.setHeader('Cloudflare-CDN-Cache-Control', 'no-store');
        } else {
          setEdgeCacheHeaders(res, {
            browserMaxAge: 3600,
            edgeMaxAge: 86400,
            staleWhileRevalidate: 3600,
          });
        }
      },
    }));
    app.get('*', (req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('CDN-Cache-Control', 'no-store');
      res.setHeader('Cloudflare-CDN-Cache-Control', 'no-store');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
