import fs from "node:fs";
import path from "node:path";
import type { McpModule } from "../../server/src/core/types";

function loadJson<T>(fileName: string): T {
  return JSON.parse(fs.readFileSync(path.join(__dirname, fileName), "utf8")) as T;
}
const manifest = loadJson<any>("manifest.json");
const configSchema = loadJson<any>("config.schema.json");

type Item = { id: string; text: string; metadata?: any };
const db = new Map<string, Item[]>();

function norm(s: string) {
  return s.toLowerCase();
}

export const module: McpModule = {
  manifest,
  configSchema,
  async runTool(_ctx, toolName, args, config) {
    const backend = String((config as any).backend ?? "stub");
    if (backend !== "stub") {
      const apiKey = String((config as any).apiKey ?? "").trim();
      if (!apiKey) {
        return { ok: false, status: "not configured", message: "Non-stub backend selected but apiKey is missing." };
      }
      return { ok: false, status: "not implemented", todo: "Implement real vector backend integration." };
    }

    switch (toolName) {
      case "selfTest":
        return { ok: true, backend: "stub", note: "Naive in-memory keyword scoring (no embeddings)." };

      case "upsert": {
        const namespace = String(args?.namespace ?? "default");
        const items = Array.isArray(args?.items) ? (args.items as Item[]) : [];
        const prior = db.get(namespace) ?? [];
        const next = [...prior];
        for (const it of items) {
          if (!it?.id || !it?.text) continue;
          const idx = next.findIndex((x) => x.id === it.id);
          if (idx >= 0) next[idx] = it;
          else next.push(it);
        }
        db.set(namespace, next);
        return { ok: true, namespace, count: items.length, total: next.length };
      }

      case "query": {
        const namespace = String(args?.namespace ?? "default");
        const q = String(args?.query ?? "").trim();
        const topK = Number(args?.topK ?? 5);
        const items = db.get(namespace) ?? [];
        const qn = norm(q);
        const scored = items
          .map((it) => {
            const t = norm(it.text);
            const score = qn ? (t.includes(qn) ? 1 : 0) : 0;
            return { id: it.id, text: it.text, metadata: it.metadata ?? null, score };
          })
          .filter((r) => r.score > 0)
          .sort((a, b) => b.score - a.score)
          .slice(0, topK);
        return { namespace, query: q, matches: scored };
      }

      default:
        throw new Error(`Unknown tool: memory-vector-stub.${toolName}`);
    }
  }
};

