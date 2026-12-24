interface PagesEnv {
  GEMINI_API_KEY?: string;
}

interface PagesContext {
  request: Request;
  env: PagesEnv;
}

const MAX_TEXT_LENGTH = 5000;

const LANG_MAP: Record<string, string> = {
  English: "en",
  Spanish: "es",
  French: "fr",
  German: "de",
  Japanese: "ja",
  Chinese: "zh-CN",
  Arabic: "ar",
  Portuguese: "pt",
  Hindi: "hi",
  Swahili: "sw",
};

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

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function translateText(
  inputStr: string,
  targetLanguage: string,
  langCode: string,
  geminiApiKey?: string
): Promise<string> {
  if (!inputStr.trim()) return "";

  try {
    const gtxUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(langCode)}&dt=t&q=${encodeURIComponent(inputStr)}`;
    const gtxRes = await fetchWithTimeout(gtxUrl, { method: "GET" }, 6000);
    if (gtxRes.ok) {
      const data = await gtxRes.json();
      if (Array.isArray(data) && Array.isArray(data[0])) {
        const translated = data[0]
          .map((item: unknown) => (Array.isArray(item) ? String(item[0] || "") : ""))
          .filter(Boolean)
          .join("");
        if (translated.trim()) {
          return translated.trim();
        }
      }
    }
  } catch {
    // Fall through to Gemini API fallback when configured
  }

  if (geminiApiKey) {
    try {
      const prompt = `Translate the following text into ${targetLanguage}. Preserve tone, emojis, and formatting. Output ONLY the translated text without commentary or quotes:\n\n${inputStr}`;
      const geminiRes = await fetchWithTimeout(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": geminiApiKey,
          },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
          }),
        },
        8000
      );
      if (geminiRes.ok) {
        const payload = (await geminiRes.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const out = payload.candidates?.[0]?.content?.parts?.[0]?.text;
        if (typeof out === "string" && out.trim()) {
          return out.trim();
        }
      }
    } catch {
      // Return original text on upstream error
    }
  }

  return inputStr;
}

export const onRequestPost = async (context: PagesContext): Promise<Response> => {
  let body: Record<string, unknown> = {};
  try {
    const parsed = await context.request.json();
    if (!parsed || typeof parsed !== "object") {
      return jsonResponse({ error: "Invalid JSON request body." }, 400);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: "Invalid JSON request body." }, 400);
  }

  const text = typeof body.text === "string" ? body.text : undefined;
  const title = typeof body.title === "string" ? body.title : undefined;
  const content = typeof body.content === "string" ? body.content : undefined;
  const targetLanguage =
    typeof body.targetLanguage === "string" && body.targetLanguage.trim()
      ? body.targetLanguage.trim().slice(0, 40)
      : "Spanish";

  const rawCode =
    typeof body.targetCode === "string" && body.targetCode.trim()
      ? body.targetCode.trim()
      : LANG_MAP[targetLanguage] || targetLanguage.toLowerCase().slice(0, 2) || "es";
  const langCode = /^[a-z]{2,3}(-[A-Za-z]{2})?$/.test(rawCode) ? rawCode : "es";

  if (
    (text && text.length > MAX_TEXT_LENGTH) ||
    (title && title.length > MAX_TEXT_LENGTH) ||
    (content && content.length > MAX_TEXT_LENGTH)
  ) {
    return jsonResponse({ error: "Text exceeds maximum allowed length" }, 400);
  }

  const geminiKey = context.env.GEMINI_API_KEY?.trim();

  if (title !== undefined || content !== undefined) {
    const [translatedTitle, translatedContent] = await Promise.all([
      title ? translateText(title, targetLanguage, langCode, geminiKey) : Promise.resolve(""),
      content ? translateText(content, targetLanguage, langCode, geminiKey) : Promise.resolve(""),
    ]);

    return jsonResponse(
      {
        translatedTitle: translatedTitle || title,
        translatedContent: translatedContent || content,
        translatedText: translatedTitle || title,
        language: targetLanguage,
      },
      200
    );
  }

  if (text) {
    const translatedText = await translateText(text, targetLanguage, langCode, geminiKey);
    return jsonResponse(
      {
        translatedText: translatedText || text,
        language: targetLanguage,
      },
      200
    );
  }

  return jsonResponse({ error: "Text, title, or content is required" }, 400);
};
