/**
 * Minta JSON ke model AI. Gemini dipakai kalau GEMINI_API_KEY ada,
 * kalau tidak pakai Claude (ANTHROPIC_API_KEY). Retry otomatis kalau server sibuk.
 */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function gemini(system: string, user: string, maxTokens: number): Promise<string> {
  const model = process.env.GEMINI_MODEL || "gemini-3.8-flash";
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: "user", parts: [{ text: user }] }],
    generationConfig: { responseMimeType: "application/json", maxOutputTokens: maxTokens, temperature: 0.7 },
  });

  for (let attempt = 1; ; attempt++) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: { "x-goog-api-key": process.env.GEMINI_API_KEY ?? "", "Content-Type": "application/json" },
        body,
      }
    );
    if ((res.status === 429 || res.status === 503) && attempt < 3) {
      await sleep(attempt * 2000);
      continue;
    }
    if (!res.ok) throw new Error(`Gemini API ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    return (data.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("");
  }
}

async function claude(system: string, user: string, maxTokens: number): Promise<string> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": process.env.ANTHROPIC_API_KEY ?? "",
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: process.env.ANTHROPIC_MODEL || "claude-haiku-5-5",
      max_tokens: maxTokens,
      system: system + "\n\nBalas HANYA dengan JSON valid, tanpa teks lain dan tanpa backtick.",
      messages: [{ role: "user", content: user }],
    }),
  });
  if (!res.ok) throw new Error(`Claude API ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = (await res.json()) as { content?: { type: string; text?: string }[] };
  return (data.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
}

/** Ambil objek JSON pertama dari teks (buang ```json kalau ada) */
export function extractJSON(raw: string): unknown {
  const clean = raw.replace(/```json|```/g, "").trim();
  try {
    return JSON.parse(clean);
  } catch {
    const s = clean.indexOf("{");
    const e = clean.lastIndexOf("}");
    if (s >= 0 && e > s) return JSON.parse(clean.slice(s, e + 1));
    throw new Error("Balasan AI bukan JSON");
  }
}

export async function generateJSON(system: string, user: string, maxTokens = 8192): Promise<unknown> {
  const raw = process.env.GEMINI_API_KEY
    ? await gemini(system, user, maxTokens)
    : await claude(system, user, maxTokens);
  return extractJSON(raw);
}
