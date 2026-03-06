import fs from "node:fs";
import path from "node:path";
import type { McpModule } from "../../server/src/core/types";

function loadJson<T>(fileName: string): T {
  return JSON.parse(fs.readFileSync(path.join(__dirname, fileName), "utf8")) as T;
}
const manifest = loadJson<any>("manifest.json");
const configSchema = loadJson<any>("config.schema.json");

export const module: McpModule = {
  manifest,
  configSchema,
  async runTool(_ctx, toolName, args, config) {
    const mode = String((config as any).mode ?? "stub");
    if (mode !== "stub") {
      return { ok: false, status: "not configured", message: "Only stub mode is implemented." };
    }

    switch (toolName) {
      case "selfTest":
        return { ok: true, status: "stub", message: "Stub search returns deterministic demo results." };
      case "search": {
        const query = String(args?.query ?? "").trim();
        const topK = Number(args?.topK ?? 5);
        const results = Array.from({ length: Math.max(1, Math.min(topK, 20)) }).map((_, i) => ({
          rank: i + 1,
          title: `Stub result #${i + 1} for "${query}"`,
          url: `https://example.com/search?q=${encodeURIComponent(query)}&r=${i + 1}`,
          snippet: "This is a stub. Wire a real search provider to replace this output."
        }));
        return { ok: true, query, results };
      }
      default:
        throw new Error(`Unknown tool: web-search-stub.${toolName}`);
    }
  }
};

