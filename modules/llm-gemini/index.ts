import fs from "node:fs";
import path from "node:path";
import type { McpModule } from "../../server/src/core/types";

function loadJson<T>(fileName: string): T {
  return JSON.parse(fs.readFileSync(path.join(__dirname, fileName), "utf8")) as T;
}
const manifest = loadJson<any>("manifest.json");
const configSchema = loadJson<any>("config.schema.json");

function requiredString(value: any, name: string): string {
  const v = String(value ?? "").trim();
  if (!v) throw new Error(`llm-gemini not configured: missing ${name}`);
  return v;
}

async function fetchJson(fetchFn: typeof fetch, url: string, init: RequestInit, timeoutMs: number) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, { ...init, signal: ac.signal });
    const text = await res.text();
    const json = text ? JSON.parse(text) : null;
    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}: ${String(text).slice(0, 500)}`);
    return json;
  } finally {
    clearTimeout(t);
  }
}

export const module: McpModule = {
  manifest,
  configSchema,
  async runTool(ctx, toolName, args, config) {
    const apiKey = requiredString((config as any).apiKey, "apiKey");
    const baseUrl = requiredString((config as any).baseUrl, "baseUrl").replace(/\/+$/, "");
    const model = requiredString((config as any).model, "model");
    const timeoutMs = Number((config as any).timeoutMs ?? 30000);

    switch (toolName) {
      case "selfTest":
        return { ok: true, configured: true, baseUrl, model };

      case "chat": {
        const input = requiredString(args?.input, "args.input");
        const system = String(args?.system ?? "").trim();
        const prompt = system ? `${system}\n\n${input}` : input;

        const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent`;
        const payload = { contents: [{ role: "user", parts: [{ text: prompt }] }] };
        const json = await fetchJson(
          ctx.services.http.fetch,
          url,
          {
            method: "POST",
            headers: {
              "x-goog-api-key": apiKey,
              "content-type": "application/json"
            },
            body: JSON.stringify(payload)
          },
          timeoutMs
        );

        const parts = json?.candidates?.[0]?.content?.parts ?? [];
        const text = Array.isArray(parts)
          ? parts.map((p: any) => p?.text).filter(Boolean).join("")
          : null;
        return { provider: "gemini", model, text, raw: json };
      }

      default:
        throw new Error(`Unknown tool: llm-gemini.${toolName}`);
    }
  }
};

