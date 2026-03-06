import Ajv, { type ValidateFunction } from "ajv";
import addFormats from "ajv-formats";
import path from "node:path";
import fs from "node:fs/promises";
import type {
  Ctx,
  JsonObject,
  LoadedModule,
  ModuleApiItem,
  ModuleManifest,
  ToolManifestEntry,
} from "./types";
import { StateStore } from "./store";
import { authorize } from "./policy";

class EngineError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number = 400,
    public readonly details?: any
  ) {
    super(message);
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export class Engine {
  private readonly modulesByName = new Map<string, LoadedModule>();
  private readonly ajv: Ajv;
  private readonly configValidators = new Map<string, ValidateFunction>();
  private readonly toolArgValidators = new Map<string, ValidateFunction>();

  constructor(
    private readonly agentosRoot: string,
    private readonly store: StateStore,
    loadedModules: LoadedModule[]
  ) {
    for (const m of loadedModules) this.modulesByName.set(m.name, m);

    this.ajv = new Ajv({ allErrors: true, strict: false });
    addFormats(this.ajv);
  }

  listModules(): ModuleApiItem[] {
    const snapshot = this.store.getSnapshot();
    const items: ModuleApiItem[] = [];
    for (const [name, mod] of this.modulesByName.entries()) {
      const state = snapshot.modules[name] ?? { enabled: false, config: {} };
      const status: ModuleApiItem["status"] = mod.error
        ? "Error"
        : state.enabled
          ? "Enabled"
          : "Disabled";
      items.push({
        name,
        manifest: mod.manifest,
        configSchema: mod.configSchema,
        enabled: !!state.enabled,
        config: (state.config ?? {}) as JsonObject,
        status,
        error: mod.error,
      });
    }
    items.sort((a, b) => a.name.localeCompare(b.name));
    return items;
  }

  async setModuleConfig(name: string, config: JsonObject): Promise<void> {
    const mod = this.getModuleOrThrow(name);
    if (!mod.configSchema) throw new EngineError("Module config schema unavailable", 400);

    const validate = this.getConfigValidator(name, mod.configSchema);
    const ok = validate(config);
    if (!ok) {
      throw new EngineError("Config validation failed", 400, validate.errors);
    }
    await this.store.setModuleConfig(name, config);
  }

  async setModuleEnabled(name: string, enabled: boolean): Promise<void> {
    const mod = this.getModuleOrThrow(name);
    if (enabled) {
      if (mod.error || !mod.impl) throw new EngineError("Module cannot be enabled (load error)", 400, mod.error);
      if (!mod.configSchema) throw new EngineError("Module config schema unavailable", 400);
      const state = this.store.getModuleState(name);
      const validate = this.getConfigValidator(name, mod.configSchema);
      const ok = validate(state.config ?? {});
      if (!ok) {
        throw new EngineError("Config validation failed", 400, validate.errors);
      }
    }
    await this.store.setModuleEnabled(name, enabled);
  }

  async callTool(toolFullName: string, args: any, caller?: Ctx["caller"]): Promise<any> {
    const [moduleName, toolName] = this.parseToolName(toolFullName);
    const mod = this.getModuleOrThrow(moduleName);
    if (mod.error || !mod.impl) throw new EngineError("Module load error", 400, mod.error);

    const state = this.store.getModuleState(moduleName);
    if (!state.enabled) throw new EngineError("Module is disabled", 400);

    const toolEntry = this.findTool(mod.manifest, toolName, moduleName);
    const decision = authorize(`${moduleName}.${toolName}`, toolEntry.perm);
    if (!decision.allowed) throw new EngineError("Not authorized", 403, decision.reason);

    if (toolEntry.inputSchema && isObject(toolEntry.inputSchema)) {
      const validator = this.getToolArgsValidator(`${moduleName}.${toolName}`, toolEntry.inputSchema as JsonObject);
      const ok = validator(args ?? {});
      if (!ok) throw new EngineError("Tool args validation failed", 400, validator.errors);
    }

    const ctx = await this.buildCtx(caller ?? { id: "panel", type: "http" });
    try {
      return await mod.impl.runTool(ctx, toolName, args ?? {}, (state.config ?? {}) as JsonObject);
    } catch (err: any) {
      throw new EngineError(err?.message ?? "Tool failed", 500, {
        tool: toolFullName,
        stack: err?.stack,
      });
    }
  }

  private getModuleOrThrow(name: string): LoadedModule {
    const mod = this.modulesByName.get(name);
    if (!mod) throw new EngineError(`Unknown module: ${name}`, 404);
    return mod;
  }

  private parseToolName(tool: string): [string, string] {
    if (typeof tool !== "string" || !tool.includes(".")) {
      throw new EngineError(`Invalid tool name: ${tool}`, 400);
    }
    const idx = tool.indexOf(".");
    const moduleName = tool.slice(0, idx).trim();
    const toolName = tool.slice(idx + 1).trim();
    if (!moduleName || !toolName) throw new EngineError(`Invalid tool name: ${tool}`, 400);
    return [moduleName, toolName];
  }

  private findTool(manifest: ModuleManifest | null, toolName: string, moduleName: string): ToolManifestEntry {
    const tools = manifest?.tools ?? [];
    const found = tools.find((t) => t.name === toolName);
    if (!found) throw new EngineError(`Unknown tool: ${moduleName}.${toolName}`, 404);
    return found;
  }

  private getConfigValidator(moduleName: string, schema: JsonObject): ValidateFunction {
    const cached = this.configValidators.get(moduleName);
    if (cached) return cached;
    const validate = this.ajv.compile(schema);
    this.configValidators.set(moduleName, validate);
    return validate;
  }

  private getToolArgsValidator(toolFullName: string, schema: JsonObject): ValidateFunction {
    const cached = this.toolArgValidators.get(toolFullName);
    if (cached) return cached;
    const validate = this.ajv.compile(schema);
    this.toolArgValidators.set(toolFullName, validate);
    return validate;
  }

  private async buildCtx(caller: Ctx["caller"]): Promise<Ctx> {
    const snapshot = this.store.getSnapshot();
    const tenantId = "local";
    const storageRoot = path.join(this.agentosRoot, ".data", "storage");
    await fs.mkdir(storageRoot, { recursive: true });

    const storage = {
      read: async (relPath: string) => {
        const abs = this.safeDataPath(storageRoot, relPath);
        try {
          return await fs.readFile(abs);
        } catch {
          return null;
        }
      },
      write: async (relPath: string, data: Buffer | string) => {
        const abs = this.safeDataPath(storageRoot, relPath);
        await fs.mkdir(path.dirname(abs), { recursive: true });
        await fs.writeFile(abs, data);
      },
      resolve: (relPath: string) => this.safeDataPath(storageRoot, relPath),
      list: async (relDir: string) => {
        const abs = this.safeDataPath(storageRoot, relDir);
        try {
          const entries = await fs.readdir(abs, { withFileTypes: true });
          return entries.map((e) => e.name);
        } catch {
          return [];
        }
      },
    };

    const log = {
      info: (msg: string, meta?: any) => console.log(`[INFO] ${msg}`, meta ?? ""),
      warn: (msg: string, meta?: any) => console.warn(`[WARN] ${msg}`, meta ?? ""),
      error: (msg: string, meta?: any) => console.error(`[ERROR] ${msg}`, meta ?? ""),
    };

    const ctx: Ctx = {
      tenantId,
      caller,
      state: { modules: snapshot.modules },
      services: {
        http: {
          fetch: (globalThis as any).fetch
            ? (globalThis.fetch as typeof fetch)
            : (() => {
                throw new Error("global fetch is not available (requires Node 18+)");
              }),
        },
        clock: { now: () => new Date().toISOString() },
        storage,
        llm: undefined,
      },
      tools: {
        call: async (tool: string, args: any) => this.callTool(tool, args, { id: "engine", type: "internal" }),
      },
      log,
    };
    return ctx;
  }

  private safeDataPath(baseDir: string, relPath: string): string {
    if (typeof relPath !== "string" || relPath.trim() === "") {
      throw new EngineError("Invalid storage path", 400);
    }
    if (path.isAbsolute(relPath)) throw new EngineError("Absolute paths are not allowed", 400);
    const normalized = relPath.replaceAll("\\", "/");
    if (normalized.includes("..")) throw new EngineError("Path traversal is not allowed", 400);
    return path.join(baseDir, normalized);
  }
}

export function asHttpError(err: any): { statusCode: number; body: any } {
  if (err instanceof EngineError) {
    return {
      statusCode: err.statusCode,
      body: { ok: false, error: err.message, details: err.details },
    };
  }
  return {
    statusCode: 500,
    body: { ok: false, error: "Internal error" },
  };
}
