interface PagesEnv {
  CLOUDFLARE_TURNSTILE_SECRET_KEY?: string;
}

interface PagesContext {
  request: Request;
  env: PagesEnv;
}

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate, private",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export const onRequestPost = async (context: PagesContext): Promise<Response> => {
  const secret = context.env.CLOUDFLARE_TURNSTILE_SECRET_KEY?.trim();
  if (!secret) {
    return jsonResponse({ success: true, configured: false, skipped: true }, 200);
  }

  let body: { token?: unknown } = {};
  try {
    const parsed = await context.request.json();
    if (parsed && typeof parsed === "object") {
      body = parsed as { token?: unknown };
    }
  } catch {
    return jsonResponse({ success: false, configured: true, error: "Invalid JSON request body." }, 400);
  }

  const token = body.token;
  if (typeof token !== "string" || !token.trim() || token.length > 2048) {
    return jsonResponse(
      {
        success: false,
        configured: true,
        error: "Human verification failed. Please try again.",
        errorCodes: ["missing-input-response"],
      },
      403
    );
  }

  const remoteIp = context.request.headers.get("cf-connecting-ip")?.trim();
  const form = new URLSearchParams();
  form.append("secret", secret);
  form.append("response", token.trim());
  if (remoteIp && /^[0-9a-fA-F:.]{3,45}$/.test(remoteIp)) {
    form.append("remoteip", remoteIp);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
      signal: controller.signal,
    });

    if (!response.ok) {
      return jsonResponse(
        {
          success: false,
          configured: true,
          error: "Human verification failed. Please try again.",
          errorCodes: ["verification-request-failed"],
        },
        403
      );
    }

    const payload = (await response.json()) as {
      success?: boolean;
      "error-codes"?: string[];
    };

    if (!payload.success) {
      return jsonResponse(
        {
          success: false,
          configured: true,
          error: "Human verification failed. Please try again.",
          errorCodes: Array.isArray(payload["error-codes"]) ? payload["error-codes"] : undefined,
        },
        403
      );
    }

    return jsonResponse({ success: true, configured: true, skipped: false }, 200);
  } catch {
    return jsonResponse(
      {
        success: false,
        configured: true,
        error: "Human verification timed out. Please try again.",
        errorCodes: ["verification-timeout"],
      },
      403
    );
  } finally {
    clearTimeout(timer);
  }
};
