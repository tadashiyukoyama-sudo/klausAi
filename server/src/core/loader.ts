import fs from "node:fs/promises";
import type { Dirent } from "node:fs";
import path from "node:path";
import type { JsonObject, LoadedModule, McpModule, ModuleManifest } from "./types";

function safeJsonParse<T>(raw: string, label: string): T {
  try {
    return JSON.parse(raw) as T;
  } catch (err: any) {
    throw new Error(`${label} is not valid JSON: ${err?.message ?? String(err)}`);
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateManifest(manifest: any): ModuleManifest {
  if (!isObject(manifest) || !Array.isArray((manifest as any).tools)) {
    throw new Error(`manifest.json missing required "tools" array`);
  }
  for (const tool of (manifest as any).tools) {
    if (!isObject(tool) || typeof tool.name !== "string" || typeof tool.perm !== "string") {
      throw new Error(`manifest.json tools entries must include { name: string, perm: string, inputSchema: object }`);
    }
    if (!isObject(tool.inputSchema)) {
      throw new Error(`manifest.json tool "${tool.name}" inputSchema must be an object`);
    }
  }
  return manifest as unknown as ModuleManifest;
}

export async function loadModules(agentosRoot: string): Promise<LoadedModule[]> {
  const modulesDir = path.join(agentosRoot, "modules");
  let entries: Dirent[] = [];
  try {
    entries = await fs.readdir(modulesDir, { withFileTypes: true });
  } catch (err: any) {
    // If modules/ doesn't exist, treat as empty.
    return [];
  }

  const results: LoadedModule[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const name = entry.name;
    const dir = path.join(modulesDir, name);

    const record: LoadedModule = {
      name,
      dir,
      manifest: null,
      configSchema: null,
      impl: null,
    };

    try {
      const manifestRaw = await fs.readFile(path.join(dir, "manifest.json"), "utf8");
      record.manifest = validateManifest(safeJsonParse<ModuleManifest>(manifestRaw, `${name}/manifest.json`));
    } catch (err: any) {
      record.error = err?.message ?? String(err);
      results.push(record);
      continue;
    }

    try {
      const schemaRaw = await fs.readFile(path.join(dir, "config.schema.json"), "utf8");
      record.configSchema = safeJsonParse<JsonObject>(schemaRaw, `${name}/config.schema.json`);
      if (!isObject(record.configSchema)) throw new Error("config.schema.json must be a JSON object");
    } catch (err: any) {
      record.error = err?.message ?? String(err);
      results.push(record);
      continue;
    }

    try {
      const indexPath = path.join(dir, "index.ts");
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const loaded = require(indexPath) as { module?: McpModule };
      const impl = loaded?.module;
      if (!impl || typeof impl.runTool !== "function") {
        throw new Error(`index.ts must export "module" with a runTool(ctx, toolName, args, config) function`);
      }
      if (!impl.manifest || !impl.configSchema) {
        throw new Error(`exported module is missing manifest and/or configSchema`);
      }
      record.impl = impl;
    } catch (err: any) {
      record.error = err?.message ?? String(err);
      results.push(record);
      continue;
    }

    results.push(record);
  }

  results.sort((a, b) => a.name.localeCompare(b.name));
  return results;
}
