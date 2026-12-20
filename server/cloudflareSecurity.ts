import crypto from "crypto";
import path from "path";
import type { NextFunction, Request, Response } from "express";

export interface CloudflareRequestInfo {
  ip: string;
  country: string | null;
  ray: string | null;
  proto: string;
  proxied: boolean;
}

declare global {
  namespace Express {
    interface Request {
      cf?: CloudflareRequestInfo;
    }
  }
}

const IP_PATTERN = /^[0-9a-fA-F:.]{3,45}$/;
const ORIGIN_VERIFY_EXEMPT_PATHS = new Set(["/api/health", "/api/v1/health"]);

export function getClientIp(req: Request): string {
  const cfIpHeader = req.headers["cf-connecting-ip"];
  const rawCfIp = Array.isArray(cfIpHeader) ? cfIpHeader[0] : cfIpHeader;
  if (typeof rawCfIp === "string") {
    const trimmed = rawCfIp.trim();
    if (IP_PATTERN.test(trimmed)) {
      return trimmed;
    }
  }

  return req.ip || req.socket.remoteAddress || "unknown";
}

function getCfProto(req: Request): string {
  const visitorHeader = req.headers["cf-visitor"];
  const rawVisitor = Array.isArray(visitorHeader) ? visitorHeader[0] : visitorHeader;
  if (typeof rawVisitor === "string" && rawVisitor.length < 128) {
    try {
      const parsed = JSON.parse(rawVisitor) as { scheme?: string };
      if (parsed.scheme === "https" || parsed.scheme === "http") {
        return parsed.scheme;
      }
    } catch {
      // Ignore malformed header
    }
  }

  const forwarded = req.headers["x-forwarded-proto"];
  const rawForwarded = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  if (typeof rawForwarded === "string") {
    const first = rawForwarded.split(",")[0]?.trim().toLowerCase();
    if (first === "https" || first === "http") {
      return first;
    }
  }

  return req.protocol === "https" ? "https" : "http";
}

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Extracts Cloudflare edge headers onto req.cf and optionally enforces
 * origin verification when CLOUDFLARE_ORIGIN_VERIFY_SECRET is set.
 */
export function cloudflareContextMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const rayHeader = req.headers["cf-ray"];
  const countryHeader = req.headers["cf-ipcountry"];
  const ray = Array.isArray(rayHeader) ? rayHeader[0] : rayHeader;
  const country = Array.isArray(countryHeader) ? countryHeader[0] : countryHeader;
  const ip = getClientIp(req);
  const proto = getCfProto(req);

  req.cf = {
    ip,
    country: typeof country === "string" && /^[A-Z0-9]{2,3}$/.test(country) ? country : null,
    ray: typeof ray === "string" && ray.length <= 64 ? ray : null,
    proto,
    proxied: Boolean(ray && req.headers["cf-connecting-ip"]),
  };

  const expectedSecret = process.env.CLOUDFLARE_ORIGIN_VERIFY_SECRET?.trim();
  if (expectedSecret && !ORIGIN_VERIFY_EXEMPT_PATHS.has(req.path)) {
    const providedHeader = req.headers["x-origin-verify"];
    const provided = Array.isArray(providedHeader) ? providedHeader[0] : providedHeader;
    if (typeof provided !== "string" || !constantTimeEquals(provided.trim(), expectedSecret)) {
      res.status(403).json({ error: "Direct origin access is disabled" });
      return;
    }
  }

  next();
}

/**
 * Sets baseline security headers compatible with Cloudflare proxy,
 * Firebase Auth Google Sign-In popups, and iframe preview hosting.
 */
export function securityHeadersMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader(
    "Permissions-Policy",
    "camera=(), microphone=(self), geolocation=(), payment=()"
  );
  res.setHeader("X-DNS-Prefetch-Control", "off");
  res.setHeader("X-Permitted-Cross-Domain-Policies", "none");

  // Keeps Firebase Google Sign-In popups functioning properly
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");

  const isHttps = req.cf?.proto === "https" || req.secure;
  if (isHttps) {
    res.setHeader(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains"
    );
  }

  // Intentionally omits frame-ancestors 'none' and X-Frame-Options so iframe previews remain functional.
  res.setHeader(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https:",
      "style-src 'self' 'unsafe-inline' https:",
      "font-src 'self' data: https:",
      "img-src 'self' data: blob: https:",
      "media-src 'self' data: blob: https:",
      "connect-src 'self' https: wss: ws:",
      "frame-src 'self' https:",
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; ")
  );

  res.vary("Accept-Encoding");
  next();
}

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  keyPrefix: string;
  message?: string;
  skip?: (req: Request) => boolean;
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const MAX_BUCKETS = 10000;

export function createRateLimiter(options: RateLimitOptions) {
  const { windowMs, max, keyPrefix, message, skip } = options;
  const buckets = new Map<string, RateLimitBucket>();

  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets.entries()) {
      if (bucket.resetAt <= now) {
        buckets.delete(key);
      }
    }
  }, Math.max(windowMs, 60_000));
  cleanupTimer.unref();

  return (req: Request, res: Response, next: NextFunction): void => {
    if (skip?.(req)) {
      next();
      return;
    }

    const now = Date.now();
    const clientIp = req.cf?.ip || getClientIp(req);
    const key = `${keyPrefix}:${clientIp}`;

    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      if (buckets.size >= MAX_BUCKETS) {
        const firstKey = buckets.keys().next().value;
        if (firstKey) {
          buckets.delete(firstKey);
        }
      }
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;
    const remaining = Math.max(0, max - bucket.count);
    const resetSeconds = Math.ceil((bucket.resetAt - now) / 1000);

    res.setHeader("RateLimit-Limit", String(max));
    res.setHeader("RateLimit-Remaining", String(remaining));
    res.setHeader("RateLimit-Reset", String(Math.max(1, resetSeconds)));

    if (bucket.count > max) {
      res.setHeader("Retry-After", String(Math.max(1, resetSeconds)));
      res.status(429).json({
        error: message || "Too many requests. Please try again shortly.",
      });
      return;
    }

    next();
  };
}

export interface EdgeCacheOptions {
  browserMaxAge?: number;
  edgeMaxAge?: number;
  staleWhileRevalidate?: number;
  immutable?: boolean;
  noStore?: boolean;
}

export function setEdgeCacheHeaders(res: Response, options: EdgeCacheOptions): void {
  if (options.noStore) {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.setHeader("CDN-Cache-Control", "no-store");
    res.setHeader("Cloudflare-CDN-Cache-Control", "no-store");
    return;
  }

  const browserMaxAge = Math.max(0, options.browserMaxAge ?? 0);
  const edgeMaxAge = Math.max(0, options.edgeMaxAge ?? browserMaxAge);
  const swr = Math.max(0, options.staleWhileRevalidate ?? 0);

  const browserParts = ["public", `max-age=${browserMaxAge}`];
  if (edgeMaxAge > 0) browserParts.push(`s-maxage=${edgeMaxAge}`);
  if (swr > 0) browserParts.push(`stale-while-revalidate=${swr}`);
  if (options.immutable) browserParts.push("immutable");

  const edgeParts = ["public", `max-age=${edgeMaxAge}`];
  if (swr > 0) edgeParts.push(`stale-while-revalidate=${swr}`);
  if (options.immutable) edgeParts.push("immutable");

  res.setHeader("Cache-Control", browserParts.join(", "));
  res.setHeader("CDN-Cache-Control", edgeParts.join(", "));
  res.setHeader("Cloudflare-CDN-Cache-Control", edgeParts.join(", "));
}

export interface TurnstileVerificationResult {
  ok: boolean;
  configured: boolean;
  skipped?: boolean;
  errorCodes?: string[];
}

export async function verifyTurnstileToken(
  token: string | undefined,
  remoteIp?: string
): Promise<TurnstileVerificationResult> {
  const secret = process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY?.trim();
  if (!secret) {
    return { ok: true, configured: false, skipped: true };
  }

  if (!token || typeof token !== "string" || token.length > 2048) {
    return { ok: false, configured: true, errorCodes: ["missing-input-response"] };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const form = new URLSearchParams();
    form.append("secret", secret);
    form.append("response", token);
    if (remoteIp && remoteIp !== "unknown") {
      form.append("remoteip", remoteIp);
    }

    const response = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
        signal: controller.signal,
      }
    );

    if (!response.ok) {
      return { ok: false, configured: true, errorCodes: ["verification-request-failed"] };
    }

    const payload = (await response.json()) as {
      success?: boolean;
      "error-codes"?: string[];
    };

    return {
      ok: Boolean(payload.success),
      configured: true,
      errorCodes: Array.isArray(payload["error-codes"]) ? payload["error-codes"] : undefined,
    };
  } catch {
    return { ok: false, configured: true, errorCodes: ["verification-timeout"] };
  } finally {
    clearTimeout(timeout);
  }
}

export function getCdnBaseUrl(): string | null {
  const raw = process.env.CDN_BASE_URL?.trim();
  if (!raw) return null;

  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function resolveCdnUrl(relativePath: string): string {
  const origin = getCdnBaseUrl();
  if (!origin || !relativePath.startsWith("/")) {
    return relativePath;
  }
  return `${origin}${relativePath}`;
}

export function isPathWithinDir(targetPath: string, baseDir: string): boolean {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  return resolvedTarget.startsWith(resolvedBase + path.sep);
}
