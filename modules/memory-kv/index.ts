import fs from "node:fs";
import path from "node:path";
import type { McpModule } from "../../server/src/core/types";

function loadJson<T>(fileName: string): T {
  return JSON.parse(fs.readFileSync(path.join(__dirname, fileName), "utf8")) as T;
}
const manifest = loadJson<any>("manifest.json");
const configSchema = loadJson<any>("config.schema.json");

async function readStore(ctx: any, file: string): Promise<Record<string, any>> {
  const raw = await ctx.services.storage.read(file);
  if (!raw) return {};
  try {
    return JSON.parse(raw.toString("utf8")) as Record<string, any>;
  } catch {
    return {};
  }
}

async function writeStore(ctx: any, file: string, obj: Record<string, any>): Promise<void> {
  await ctx.services.storage.write(file, JSON.stringify(obj, null, 2));
}

export const module: McpModule = {
  manifest,
  configSchema,
  async runTool(ctx, toolName, args, config) {
    const namespace = String((config as any).namespace ?? "default");
    const file = `kv/${ctx.tenantId}/${namespace}.json`;
    const key = typeof args?.key === "string" ? args.key : undefined;

    switch (toolName) {
      case "get": {
        if (!key) throw new Error("memory-kv.get requires key");
        const store = await readStore(ctx, file);
        return { found: Object.prototype.hasOwnProperty.call(store, key), key, value: store[key] ?? null };
      }
      case "set": {
        if (!key) throw new Error("memory-kv.set requires key");
        const store = await readStore(ctx, file);
        store[key] = args?.value;
        await writeStore(ctx, file, store);
        return { ok: true, key };
      }
      case "delete": {
        if (!key) throw new Error("memory-kv.delete requires key");
        const store = await readStore(ctx, file);
        const existed = Object.prototype.hasOwnProperty.call(store, key);
        delete store[key];
        await writeStore(ctx, file, store);
        return { ok: true, key, existed };
      }
      case "list": {
        const prefix = typeof args?.prefix === "string" ? args.prefix : "";
        const store = await readStore(ctx, file);
        const keys = Object.keys(store).filter((k) => (prefix ? k.startsWith(prefix) : true));
        keys.sort();
        return { keys };
      }
      default:
        throw new Error(`Unknown tool: memory-kv.${toolName}`);
    }
  }
};

