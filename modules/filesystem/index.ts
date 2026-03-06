import fs from "node:fs";
import path from "node:path";
import type { McpModule } from "../../server/src/core/types";

function loadJson<T>(fileName: string): T {
  return JSON.parse(fs.readFileSync(path.join(__dirname, fileName), "utf8")) as T;
}
const manifest = loadJson<any>("manifest.json");
const configSchema = loadJson<any>("config.schema.json");

function safeRel(p: any, allowEmpty = false) {
  const s = String(p ?? "").replaceAll("\\", "/").trim();
  if (allowEmpty && s === "") return "";
  if (!s || s.includes("..") || s.startsWith("/")) throw new Error("Invalid path");
  return s;
}

export const module: McpModule = {
  manifest,
  configSchema,
  async runTool(ctx, toolName, args, config) {
    const rootSubdir = safeRel((config as any).rootSubdir ?? "fsroot");
    const allowWrite = !!(config as any).allowWrite;
    const maxBytes = Number((config as any).maxBytes ?? 1048576);
    const root = `${rootSubdir}`.replace(/\/+$/, "");

    switch (toolName) {
      case "selfTest":
        return { ok: true, sandboxRoot: ctx.services.storage.resolve(root), allowWrite, maxBytes };

      case "readFile": {
        const rel = safeRel(args?.path);
        const buf = await ctx.services.storage.read(`${root}/${rel}`);
        if (!buf) return { ok: false, error: "not found" };
        if (buf.byteLength > maxBytes) throw new Error(`File exceeds maxBytes (${maxBytes})`);
        return { ok: true, content: buf.toString("utf8") };
      }

      case "writeFile": {
        if (!allowWrite) throw new Error("Write disabled by config (allowWrite=false)");
        const rel = safeRel(args?.path);
        const content = String(args?.content ?? "");
        if (Buffer.byteLength(content, "utf8") > maxBytes) throw new Error(`Content exceeds maxBytes (${maxBytes})`);
        await ctx.services.storage.write(`${root}/${rel}`, content);
        return { ok: true };
      }

      case "listDir": {
        const rel = safeRel(args?.path ?? "", true);
        const items = await ctx.services.storage.list(rel ? `${root}/${rel}` : root);
        items.sort();
        return { ok: true, items };
      }

      default:
        throw new Error(`Unknown tool: filesystem.${toolName}`);
    }
  }
};

