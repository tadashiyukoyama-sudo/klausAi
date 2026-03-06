export type ModuleStatus = "Enabled" | "Disabled" | "Error";

export interface ToolManifestEntry {
  name: string;
  perm: string;
  inputSchema: any;
}

export interface ModuleManifest {
  name?: string;
  version?: string;
  tools: ToolManifestEntry[];
}

export interface ModuleApiItem {
  name: string;
  manifest: ModuleManifest | null;
  configSchema: any | null;
  enabled: boolean;
  config: any;
  status: ModuleStatus;
  error?: string;
}

async function http<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {};
  const hasBody = init?.body != null;
  if (hasBody) headers["content-type"] = "application/json";

  const res = await fetch(path, {
    ...init,
    headers: {
      ...headers,
      ...(init?.headers ?? {}),
    },
  });

  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  if (!res.ok || (data && data.ok === false)) {
    const message =
      data?.error ??
      (text ? text.slice(0, 300) : null) ??
      `HTTP ${res.status}`;
    const details = data?.details;
    const err = new Error(message);
    (err as any).details = details ?? (data ? data : text);
    throw err;
  }

  return (data ?? {}) as T;
}

export async function listModules(): Promise<ModuleApiItem[]> {
  return await http<ModuleApiItem[]>("/api/modules");
}

export async function toggleModule(name: string, enabled: boolean): Promise<void> {
  await http("/api/modules/" + encodeURIComponent(name) + "/toggle", {
    method: "POST",
    body: JSON.stringify({ enabled }),
  });
}

export async function saveModuleConfig(name: string, config: any): Promise<void> {
  await http("/api/modules/" + encodeURIComponent(name) + "/config", {
    method: "POST",
    body: JSON.stringify({ config }),
  });
}

export async function callTool(tool: string, args: any): Promise<any> {
  const res = await http<{ ok: true; result: any }>("/api/tools/call", {
    method: "POST",
    body: JSON.stringify({ tool, args }),
  });
  return res.result;
}
