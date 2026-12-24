interface CfRequest extends Request {
  cf?: {
    country?: string;
  };
}

interface PagesEnv {
  CLOUDFLARE_TURNSTILE_SECRET_KEY?: string;
  CDN_BASE_URL?: string;
}

interface PagesContext {
  request: CfRequest;
  env: PagesEnv;
}

export const onRequestGet = (context: PagesContext): Response => {
  const hasRay = Boolean(context.request.headers.get("cf-ray"));
  const country = context.request.cf?.country || context.request.headers.get("cf-ipcountry") || null;

  return new Response(
    JSON.stringify({
      proxiedViaCloudflare: hasRay || Boolean(context.request.cf),
      cfCountry:
        typeof country === "string" && /^[A-Z0-9]{2,3}$/.test(country) ? country : null,
      originVerifyEnabled: false,
      turnstileEnabled: Boolean(context.env.CLOUDFLARE_TURNSTILE_SECRET_KEY?.trim()),
      cdnConfigured: Boolean(context.env.CDN_BASE_URL?.trim()),
    }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store, no-cache, must-revalidate, private",
        "X-Content-Type-Options": "nosniff",
      },
    }
  );
};
