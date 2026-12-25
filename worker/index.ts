import { onRequestGet as handleLocationCountry } from "../functions/api/location/country";
import { onRequestGet as handleCloudflareStatus } from "../functions/api/security/cloudflare-status";
import { onRequestPost as handleVerifyTurnstile } from "../functions/api/security/verify-turnstile";
import { onRequestPost as handleTranslate } from "../functions/api/translate";
import { onRequestGet as handleOfflineProxy } from "../functions/api/media/offline-proxy";

interface AssetsBinding {
  fetch(request: Request): Promise<Response>;
}

interface CfRequest extends Request {
  cf?: {
    country?: string;
  };
}

interface WorkerEnv {
  ASSETS: AssetsBinding;
  CLOUDFLARE_TURNSTILE_SECRET_KEY?: string;
  GEMINI_API_KEY?: string;
  CDN_BASE_URL?: string;
}

function jsonError(message: string, status: number, allow?: string): Response {
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store, no-cache, must-revalidate, private",
    "X-Content-Type-Options": "nosniff",
  };
  if (allow) {
    headers.Allow = allow;
  }
  return new Response(JSON.stringify({ error: message }), { status, headers });
}

export default {
  async fetch(request: CfRequest, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;
    const method = request.method.toUpperCase();

    if (pathname.startsWith("/api/")) {
      if (pathname === "/api/location/country") {
        if (method !== "GET") {
          return jsonError("Method not allowed", 405, "GET");
        }
        return handleLocationCountry({ request });
      }

      if (pathname === "/api/security/cloudflare-status") {
        if (method !== "GET") {
          return jsonError("Method not allowed", 405, "GET");
        }
        return handleCloudflareStatus({ request, env });
      }

      if (pathname === "/api/security/verify-turnstile") {
        if (method !== "POST") {
          return jsonError("Method not allowed", 405, "POST");
        }
        return handleVerifyTurnstile({ request, env });
      }

      if (pathname === "/api/translate") {
        if (method !== "POST") {
          return jsonError("Method not allowed", 405, "POST");
        }
        return handleTranslate({ request, env });
      }

      if (pathname === "/api/media/offline-proxy") {
        if (method !== "GET") {
          return jsonError("Method not allowed", 405, "GET");
        }
        return handleOfflineProxy({ request });
      }

      return jsonError("API endpoint not found", 404);
    }

    return env.ASSETS.fetch(request);
  },
};
