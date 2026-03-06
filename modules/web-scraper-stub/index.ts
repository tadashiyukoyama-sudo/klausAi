import fs from "node:fs";
import path from "node:path";
import type { McpModule } from "../../server/src/core/types";

function loadJson<T>(fileName: string): T {
  return JSON.parse(fs.readFileSync(path.join(__dirname, fileName), "utf8")) as T;
}
const manifest = loadJson<any>("manifest.json");
const configSchema = loadJson<any>("config.schema.json");

function stripTags(html: string) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export const module: McpModule = {
  manifest,
  configSchema,
  async runTool(ctx, toolName, args, config) {
    const mode = String((config as any).mode ?? "stub");
    const maxBytes = Number((config as any).maxBytes ?? 200000);
    const userAgent = String((config as any).userAgent ?? "AgentOS-LocalDev/0.1");

    switch (toolName) {
      case "selfTest":
        return mode === "live"
          ? { ok: true, status: "live", note: "Live fetch enabled." }
          : { ok: false, status: "not configured", note: "Set mode=live to enable external fetching." };

      case "fetchPage": {
        const url = String(args?.url ?? "").trim();
        if (!url) throw new Error("web-scraper-stub.fetchPage requires url");
        if (mode !== "live") {
          return { ok: false, status: "not configured", message: "Stub mode: no external fetch performed." };
        }
        const res = await ctx.services.http.fetch(url, { headers: { "user-agent": userAgent } });
        const text = await res.text();
        const truncated = text.length > maxBytes ? text.slice(0, maxBytes) : text;
        return {
          ok: true,
          url,
          status: res.status,
          contentType: res.headers.get("content-type"),
          html: truncated,
          truncated: text.length > maxBytes
        };
      }

      case "extractText": {
        const html = String(args?.html ?? "");
        return { ok: true, text: stripTags(html) };
      }

      default:
        throw new Error(`Unknown tool: web-scraper-stub.${toolName}`);
    }
  }
};

