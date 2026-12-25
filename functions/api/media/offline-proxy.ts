const ALLOWED_BUCKET = "pistabish.firebasestorage.app";

export function isAllowedOfflineMediaUrl(rawUrl: string): URL | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password || parsed.port) return null;

  const host = parsed.hostname.toLowerCase();
  if (host === "firebasestorage.googleapis.com") {
    const prefix = `/v0/b/${ALLOWED_BUCKET}/o/`;
    if (parsed.pathname.startsWith(prefix)) {
      return parsed;
    }
    return null;
  }

  if (host === "storage.googleapis.com") {
    const prefix = `/${ALLOWED_BUCKET}/`;
    if (parsed.pathname.startsWith(prefix)) {
      return parsed;
    }
    return null;
  }

  return null;
}

function jsonError(message: string, status: number): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate, private",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

interface PagesContext {
  request: Request;
}

export const onRequestGet = async (context: PagesContext): Promise<Response> => {
  const reqUrl = new URL(context.request.url);
  const rawTarget = reqUrl.searchParams.get("url") || "";
  const target = isAllowedOfflineMediaUrl(rawTarget);

  if (!target) {
    return jsonError("Media URL is not allowed for offline proxy.", 403);
  }

  let upstream: Response;
  try {
    upstream = await fetch(target.toString(), {
      method: "GET",
      redirect: "follow",
    });
  } catch {
    return jsonError("Failed to fetch media from storage host.", 502);
  }

  if (!upstream.ok || !upstream.body) {
    return jsonError(
      `Upstream storage returned ${upstream.status}.`,
      upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502
    );
  }

  const rawContentType = (upstream.headers.get("Content-Type") || "").toLowerCase();
  const safeContentType =
    rawContentType.startsWith("video/") ||
    rawContentType.startsWith("image/") ||
    rawContentType.startsWith("application/octet-stream")
      ? upstream.headers.get("Content-Type")!
      : "video/mp4";

  const headers = new Headers();
  headers.set("Content-Type", safeContentType);
  headers.set("Content-Disposition", "inline");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Cache-Control", "private, max-age=3600");

  const contentLength = upstream.headers.get("Content-Length");
  if (contentLength && /^\d+$/.test(contentLength)) {
    headers.set("Content-Length", contentLength);
  }

  return new Response(upstream.body, {
    status: 200,
    headers,
  });
};
