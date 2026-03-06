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
  if (!v) throw new Error(`llm-openai not configured: missing ${name}`);
  return v;
}

async function fetchJson(fetchFn: typeof fetch, url: string, init: RequestInit, timeoutMs: number) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, { ...init, signal: ac.signal });
    const text = await res.text();
    const json = text ? JSON.parse(text) : null;
    if (!res.ok) throw new Error(`OpenAI HTTP ${res.status}: ${String(text).slice(0, 500)}`);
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
    const apiStyle = requiredString((config as any).apiStyle, "apiStyle");
    const timeoutMs = Number((config as any).timeoutMs ?? 30000);

    switch (toolName) {
      case "selfTest":
        return { ok: true, configured: true, baseUrl, model, apiStyle };

      case "chat": {
        const input = requiredString(args?.input, "args.input");
        const system = String(args?.system ?? "").trim();
        const temperature = typeof args?.temperature === "number" ? args.temperature : undefined;

        if (apiStyle === "responses") {
          const url = `${baseUrl}/responses`;
          const payload: any = { model, input: system ? `${system}\n\n${input}` : input };
          if (typeof temperature === "number") payload.temperature = temperature;
          const json = await fetchJson(
            ctx.services.http.fetch,
            url,
            {
              method: "POST",
              headers: {
                authorization: `Bearer ${apiKey}`,
                "content-type": "application/json"
              },
              body: JSON.stringify(payload)
            },
            timeoutMs
          );
          const text = json?.output_text ?? null;
          return { provider: "openai", model, text, raw: json };
        }

        if (apiStyle === "chat_completions") {
          const url = `${baseUrl}/chat/completions`;
          const payload: any = {
            model,
            messages: [
              ...(system ? [{ role: "system", content: system }] : []),
              { role: "user", content: input }
            ]
          };
          if (typeof temperature === "number") payload.temperature = temperature;
          const json = await fetchJson(
            ctx.services.http.fetch,
            url,
            {
              method: "POST",
              headers: {
                authorization: `Bearer ${apiKey}`,
                "content-type": "application/json"
              },
              body: JSON.stringify(payload)
            },
            timeoutMs
          );
          const text = json?.choices?.[0]?.message?.content ?? null;
          return { provider: "openai", model, text, raw: json };
        }

        throw new Error(`Unsupported apiStyle: ${apiStyle}`);
      }

      default:
        throw new Error(`Unknown tool: llm-openai.${toolName}`);
    }
  }
};

