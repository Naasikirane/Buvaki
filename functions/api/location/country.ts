interface CfRequest extends Request {
  cf?: {
    country?: string;
  };
}

interface PagesContext {
  request: CfRequest;
}

export const onRequestGet = (context: PagesContext): Response => {
  const candidates = [
    context.request.cf?.country,
    context.request.headers.get("cf-ipcountry"),
  ];

  let country: string | null = null;
  for (const raw of candidates) {
    if (typeof raw === "string") {
      const upper = raw.trim().toUpperCase();
      if (/^[A-Z]{2}$/.test(upper) && upper !== "XX" && upper !== "T1" && upper !== "ZZ") {
        country = upper;
        break;
      }
    }
  }

  return new Response(JSON.stringify({ country }), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate, private",
      "X-Content-Type-Options": "nosniff",
    },
  });
};
