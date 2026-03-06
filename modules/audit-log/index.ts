import fs from "node:fs";
import path from "node:path";
import type { McpModule } from "../../server/src/core/types";

function loadJson<T>(fileName: string): T {
  return JSON.parse(fs.readFileSync(path.join(__dirname, fileName), "utf8")) as T;
}
const manifest = loadJson<any>("manifest.json");
const configSchema = loadJson<any>("config.schema.json");

function parseLines(buf: Buffer | null): string[] {
  if (!buf) return [];
  return buf
    .toString("utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

export const module: McpModule = {
  manifest,
  configSchema,
  async runTool(ctx, toolName, args, config) {
    const filePath = String((config as any).filePath ?? "audit/audit.jsonl");
    const maxLines = Number((config as any).maxLines ?? 5000);

    switch (toolName) {
      case "selfTest":
        return { ok: true, filePath, maxLines };

      case "append": {
        const action = String(args?.action ?? "").trim();
        if (!action) throw new Error("audit-log.append requires action");
        const entry = {
          ts: ctx.services.clock.now(),
          tenantId: ctx.tenantId,
          caller: ctx.caller,
          action,
          record: args?.record ?? null
        };
        const buf = await ctx.services.storage.read(filePath);
        const lines = parseLines(buf);
        lines.push(JSON.stringify(entry));
        const next = lines.slice(Math.max(0, lines.length - maxLines)).join("\n") + "\n";
        await ctx.services.storage.write(filePath, next);
        return { ok: true };
      }

      case "queryRecent": {
        const limit = Math.max(1, Math.min(500, Number(args?.limit ?? 50)));
        const buf = await ctx.services.storage.read(filePath);
        const lines = parseLines(buf).slice(-limit);
        const entries = lines
          .map((l) => {
            try {
              return JSON.parse(l);
            } catch {
              return { parseError: true, raw: l };
            }
          })
          .reverse();
        return { ok: true, entries };
      }

      default:
        throw new Error(`Unknown tool: audit-log.${toolName}`);
    }
  }
};

