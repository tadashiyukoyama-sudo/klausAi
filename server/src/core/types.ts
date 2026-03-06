export type Json =
  | null
  | boolean
  | number
  | string
  | Json[]
  | { [key: string]: Json };

export type JsonObject = { [key: string]: Json };

export type ModuleStatus = "Enabled" | "Disabled" | "Error";

export interface ToolManifestEntry {
  name: string; // tool name WITHOUT module prefix
  perm: string;
  inputSchema: JsonObject;
}

export interface ModuleManifest {
  name?: string;
  version?: string;
  tools: ToolManifestEntry[];
}

export interface StorageService {
  read(relPath: string): Promise<Buffer | null>;
  write(relPath: string, data: Buffer | string): Promise<void>;
  resolve(relPath: string): string;
  list(relDir: string): Promise<string[]>;
}

export interface Ctx {
  tenantId: string; // for future multi-tenant; local dev uses "local"
  caller: { id: string; type: string };
  state: {
    modules: Record<string, { enabled: boolean; config: JsonObject }>;
  };
  services: {
    http: { fetch: typeof fetch };
    clock: { now: () => string };
    storage: StorageService;
    llm?: { complete: (input: any) => Promise<any> };
  };
  tools: {
    call: (tool: string, args: any) => Promise<any>;
  };
  log: {
    info: (msg: string, meta?: any) => void;
    warn: (msg: string, meta?: any) => void;
    error: (msg: string, meta?: any) => void;
  };
}

export interface McpModule {
  manifest: ModuleManifest;
  configSchema: JsonObject;
  runTool: (
    ctx: Ctx,
    toolName: string,
    args: any,
    config: JsonObject
  ) => Promise<any> | any;
  onEvent?: (ctx: Ctx, event: any, config: JsonObject) => Promise<void> | void;
}

export interface LoadedModule {
  name: string;
  dir: string;
  manifest: ModuleManifest | null;
  configSchema: JsonObject | null;
  impl: McpModule | null;
  error?: string;
}

export interface ModuleApiItem {
  name: string;
  manifest: ModuleManifest | null;
  configSchema: JsonObject | null;
  enabled: boolean;
  config: JsonObject;
  status: ModuleStatus;
  error?: string;
}

export interface ToolCallRequestBody {
  tool: string; // "module.tool"
  args?: any;
}
