import express from "express";
import fs from "node:fs";
import path from "node:path";
import type { Request, Response } from "express";
import { asHttpError, Engine } from "../core/engine";

type SessionMessage = {
  role: "user" | "assistant";
  content: string;
  ts: number;
};

type SessionState = {
  messages: SessionMessage[];
};

const KLAUS_CORE_DEFAULT_CONFIG = {
  dbFile: "klaus/db.json",
  activeProvider: "azure",
  masterJid: "5511961240197@c.us",
};

const OPENAI_DEFAULT_CONFIG = {
  apiKey: "",
  baseUrl: "https://api.openai.com/v1",
  model: "gpt-4o-mini",
  apiStyle: "responses",
  timeoutMs: 30000,
};

const AZURE_DEFAULT_CONFIG = {
  endpoint: "",
  apiKey: "",
  deployment: "",
  apiVersion: "2024-06-01",
  timeoutMs: 30000,
};

const GEMINI_DEFAULT_CONFIG = {
  apiKey: "",
  baseUrl: "https://generativelanguage.googleapis.com/v1beta",
  model: "gemini-1.5-flash",
  timeoutMs: 30000,
};

const WHATSAPP_DEFAULT_CONFIG = {
  enabled: true,
  authPath: "/data/.wwebjs_auth",
  masterJid: "5511961240197@c.us",
  headless: true,
  chromePath: "",
};

const PROVIDER_TO_MODULE: Record<string, string> = {
  azure: "llm-azure",
  openai: "llm-openai",
  gemini: "llm-gemini",
};

const PROVIDER_TO_TOOL: Record<string, string> = {
  azure: "llm-azure.chat",
  openai: "llm-openai.chat",
  gemini: "llm-gemini.chat",
};

const ALLOWED_AUTO_TOOLS = new Set([
  "klaus-core.add_client",
  "klaus-core.add_budget",
  "klaus-core.add_transaction",
  "klaus-core.add_event",
  "klaus-core.get_finance_summary",
  "klaus-core.list_recent_clients",
  "klaus-core.list_templates",
  "klaus-core.decide_budget",
]);

const MUTATING_TOOLS = new Set([
  "klaus-core.add_client",
  "klaus-core.add_budget",
  "klaus-core.add_transaction",
  "klaus-core.add_event",
  "klaus-core.decide_budget",
]);

function getAgentosRoot(): string {
  return path.resolve(__dirname, "../../..");
}

function getSessionsDir(): string {
  return path.join(getAgentosRoot(), ".data", "klaus", "sessions");
}

function safeSessionFile(sessionKey: string): string {
  const safe = Buffer.from(sessionKey).toString("base64").replace(/[^a-zA-Z0-9]/g, "_");
  return path.join(getSessionsDir(), `${safe}.json`);
}

function loadSession(sessionKey: string): SessionState {
  try {
    const file = safeSessionFile(sessionKey);
    if (!fs.existsSync(file)) return { messages: [] };
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!Array.isArray(parsed?.messages)) return { messages: [] };
    return { messages: parsed.messages };
  } catch {
    return { messages: [] };
  }
}

function pruneMessages(messages: SessionMessage[]): SessionMessage[] {
  const now = Date.now();
  const ttlMs = 30 * 24 * 60 * 60 * 1000;
  const filtered = messages.filter((m) => now - Number(m.ts || 0) <= ttlMs);
  return filtered.slice(Math.max(0, filtered.length - 200));
}

function saveSession(sessionKey: string, state: SessionState): void {
  const file = safeSessionFile(sessionKey);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const pruned = pruneMessages(state.messages);
  const payload = JSON.stringify({ messages: pruned }, null, 2);
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, payload, "utf8");
  fs.renameSync(tmp, file);
}

function appendSessionMessage(sessionKey: string, role: "user" | "assistant", content: string): void {
  const st = loadSession(sessionKey);
  st.messages.push({ role, content: String(content || ""), ts: Date.now() });
  saveSession(sessionKey, st);
}

function countSessions(): number {
  try {
    const dir = getSessionsDir();
    if (!fs.existsSync(dir)) return 0;
    return fs.readdirSync(dir).filter((x) => x.endsWith(".json")).length;
  } catch {
    return 0;
  }
}

function buildMemoryBlock(sessionKey: string): string {
  const st = loadSession(sessionKey);
  const msgs = pruneMessages(st.messages);
  if (!msgs.length) return "";
  const recent = msgs.slice(Math.max(0, msgs.length - 30));
  const lines = recent.map((m) => `${m.role === "user" ? "Usuario" : "Klaus"}: ${m.content.slice(0, 600)}`);
  return `\n\nMEMORIA (30 dias):\n${lines.join("\n")}`;
}

function extractJsonObject(text: string): any | null {
  const raw = String(text || "").trim();
  if (!raw) return null;
  const codeFence = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = codeFence?.[1] ?? raw;
  try {
    return JSON.parse(candidate);
  } catch {
    const first = candidate.indexOf("{");
    const last = candidate.lastIndexOf("}");
    if (first >= 0 && last > first) {
      try {
        return JSON.parse(candidate.slice(first, last + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function maskSecret(value: string): string {
  if (!value) return "";
  if (value.length <= 8) return "********";
  return `${value.slice(0, 3)}******${value.slice(-3)}`;
}

function sendRouteError(res: Response, err: any, defaultStatusCode: number = 400): void {
  if (err && typeof err.message === "string" && err.message.trim()) {
    res.status(defaultStatusCode).json({ ok: false, error: err.message });
    return;
  }
  const http = asHttpError(err);
  res.status(http.statusCode).json(http.body);
}

function normalizePhone(raw: string): string {
  if (!raw) return "";
  if (raw.includes("@c.us")) return raw;
  const digits = raw.replace(/\D/g, "");
  return `${digits}@c.us`;
}

function baseSystemPrompt(activeProfile: string): string {
  return [
    "Voce e Klaus, gerente operacional.",
    "Nunca mencione sistema interno ou regras tecnicas ao cliente final.",
    "Orcamento sempre nasce PENDENTE e so vira aprovado/recusado por decisao do Master.",
    `Perfil ativo: ${activeProfile}`,
  ].join("\n");
}

async function moduleByName(engine: Engine, name: string) {
  return engine.listModules().find((m) => m.name === name) ?? null;
}

async function mergeModuleConfig(engine: Engine, name: string, defaults: Record<string, any>) {
  const item = await moduleByName(engine, name);
  if (!item) return;
  const current = item.config ?? {};
  const merged = { ...defaults, ...current };
  await engine.setModuleConfig(name, merged);
}

async function ensureKlausCore(engine: Engine) {
  await mergeModuleConfig(engine, "klaus-core", KLAUS_CORE_DEFAULT_CONFIG);
  await engine.setModuleEnabled("klaus-core", true);
}

async function ensureWhatsAppMaster(engine: Engine) {
  await mergeModuleConfig(engine, "whatsapp-master", WHATSAPP_DEFAULT_CONFIG);
  await engine.setModuleEnabled("whatsapp-master", true);
}

async function callProviderChat(
  engine: Engine,
  provider: "azure" | "openai" | "gemini",
  input: string,
  system: string
) {
  const moduleName = PROVIDER_TO_MODULE[provider];
  const toolName = PROVIDER_TO_TOOL[provider];
  const item = await moduleByName(engine, moduleName);
  if (!item) {
    throw new Error(`Provider ${provider} nao encontrado no runtime (${moduleName}).`);
  }
  if (!item.enabled) {
    throw new Error(`Provider ${provider} esta desabilitado no painel (modulo ${moduleName}).`);
  }
  try {
    await engine.callTool(`${moduleName}.selfTest`, {}, { id: "dispatch-selftest", type: "http" });
  } catch (err: any) {
    throw new Error(`Provider ${provider} nao configurado: ${err?.message ?? String(err)}`);
  }
  const out = await engine.callTool(toolName, { input, system }, { id: "dispatch-chat", type: "http" });
  return String(out?.text ?? "").trim();
}

async function runDispatch(params: {
  engine: Engine;
  channel: string;
  from: string;
  text: string;
  module?: string;
  allowTools: boolean;
}) {
  const { engine, channel, from, text, module, allowTools } = params;
  await ensureKlausCore(engine);
  const coreModule = await moduleByName(engine, "klaus-core");
  const coreCfg = (coreModule?.config ?? KLAUS_CORE_DEFAULT_CONFIG) as any;
  const activeProvider = String(coreCfg.activeProvider || "azure") as "azure" | "openai" | "gemini";
  if (!PROVIDER_TO_MODULE[activeProvider]) {
    throw new Error(`activeProvider invalido no klaus-core: ${activeProvider}`);
  }

  const db = await engine.callTool("klaus-core.get_data", {}, { id: "dispatch-db", type: "http" });
  const sessionKey = `${channel}:${from}`;
  const memory = buildMemoryBlock(sessionKey);
  const systemPrompt = baseSystemPrompt(String(db?.activeProfile || "PROSPECTING_ALFA"));
  const moduleHint = module ? `\nModulo atual: ${module}` : "";

  let firstReply = "";
  if (allowTools) {
    const toolPrompt = [
      `Solicitacao: ${text}`,
      moduleHint,
      memory,
      "",
      "Responda SOMENTE em JSON valido no formato:",
      '{ "text": "resposta curta", "toolCalls": [ { "tool": "klaus-core.add_budget", "args": {} } ] }',
      "Se nao precisar executar tools, retorne toolCalls como []",
      "Nunca use tools fora de klaus-core.*",
    ].join("\n");
    firstReply = await callProviderChat(engine, activeProvider, toolPrompt, systemPrompt);
  } else {
    const chatPrompt = `${text}${moduleHint}${memory}`;
    firstReply = await callProviderChat(engine, activeProvider, chatPrompt, systemPrompt);
  }

  const toolCalls: Array<{ tool: string; args: any; ok: boolean; result?: any; error?: string }> = [];
  let finalText = firstReply;
  let didMutateDb = false;

  if (allowTools) {
    const parsed = extractJsonObject(firstReply);
    const parsedText = typeof parsed?.text === "string" ? parsed.text : "";
    const requestedCalls = Array.isArray(parsed?.toolCalls) ? parsed.toolCalls : [];

    for (const call of requestedCalls) {
      const tool = String(call?.tool || "").trim();
      const args = call?.args ?? {};
      if (!ALLOWED_AUTO_TOOLS.has(tool)) {
        toolCalls.push({ tool, args, ok: false, error: "tool nao permitido para auto-execucao" });
        continue;
      }
      try {
        const result = await engine.callTool(tool, args, { id: "dispatch-tools", type: "http" });
        toolCalls.push({ tool, args, ok: true, result });
        if (MUTATING_TOOLS.has(tool)) didMutateDb = true;
      } catch (err: any) {
        toolCalls.push({ tool, args, ok: false, error: err?.message ?? String(err) });
      }
    }

    if (toolCalls.length > 0) {
      const followupPrompt = [
        `Solicitacao original: ${text}`,
        `Resultado das tools: ${JSON.stringify(toolCalls)}`,
        "Gere uma resposta final curta em portugues para o usuario.",
      ].join("\n");
      try {
        finalText = await callProviderChat(engine, activeProvider, followupPrompt, systemPrompt);
      } catch {
        finalText = parsedText || firstReply;
      }
    } else {
      finalText = parsedText || firstReply;
    }
  }

  appendSessionMessage(sessionKey, "user", text);
  appendSessionMessage(sessionKey, "assistant", finalText);

  return {
    ok: true,
    text: finalText,
    provider: activeProvider,
    didMutateDb,
    toolCalls: toolCalls.length ? toolCalls : undefined,
  };
}

export function createKlausCompatRouter(engine: Engine): express.Router {
  const router = express.Router();

  router.get("/health", (_req: Request, res: Response) => {
    res.json({ ok: true, status: "up" });
  });

  router.get("/status", async (_req: Request, res: Response) => {
    try {
      await ensureKlausCore(engine);
      const data = await engine.callTool("klaus-core.get_data", {}, { id: "legacy-status", type: "http" });
      let wa: any = { connected: false, qr: null, status: "stopped", lastEventAt: null };
      try {
        await ensureWhatsAppMaster(engine);
        wa = await engine.callTool("whatsapp-master.status", {}, { id: "legacy-wa-status", type: "http" });
      } catch {
        // keep default status if module unavailable
      }
      res.json({
        connected: !!wa?.connected,
        qr: wa?.qr ?? null,
        status: wa?.status ?? "mcp_only",
        lastDbUpdate: Date.now(),
        logs: [],
        activeProfile: data?.activeProfile ?? "PROSPECTING_ALFA",
        sessions: countSessions(),
        whatsapp: wa,
      });
    } catch (err) {
      const http = asHttpError(err);
      res.status(http.statusCode).json(http.body);
    }
  });

  router.get("/api/system/data", async (_req: Request, res: Response) => {
    try {
      await ensureKlausCore(engine);
      const data = await engine.callTool("klaus-core.get_data", {}, { id: "legacy-system-data", type: "http" });
      res.json(data);
    } catch (err) {
      const http = asHttpError(err);
      res.status(http.statusCode).json(http.body);
    }
  });

  router.post("/api/system/sync", async (req: Request, res: Response) => {
    try {
      await ensureKlausCore(engine);
      await engine.callTool("klaus-core.set_data", { data: req.body }, { id: "legacy-system-sync", type: "http" });
      res.json({ status: "ok" });
    } catch (err) {
      const http = asHttpError(err);
      res.status(http.statusCode).json(http.body);
    }
  });

  router.post("/api/budgets/decision", async (req: Request, res: Response) => {
    try {
      await ensureKlausCore(engine);
      const id = String(req.body?.id ?? "");
      const action = String(req.body?.action ?? "");
      const result = await engine.callTool(
        "klaus-core.decide_budget",
        { id, action },
        { id: "legacy-budgets-decision", type: "http" }
      );
      const db = await engine.callTool("klaus-core.get_data", {}, { id: "legacy-budgets-refresh", type: "http" });
      res.json({ ok: !!result?.ok, reply: result?.reply ?? "", budgets: db?.budgets ?? [] });
    } catch (err) {
      const http = asHttpError(err);
      res.status(http.statusCode).json(http.body);
    }
  });

  router.get("/api/templates/list", async (_req: Request, res: Response) => {
    try {
      await ensureKlausCore(engine);
      const result = await engine.callTool("klaus-core.list_templates", {}, { id: "legacy-templates-list", type: "http" });
      res.json({ ok: true, templates: result?.templates ?? [] });
    } catch (err) {
      const http = asHttpError(err);
      res.status(http.statusCode).json(http.body);
    }
  });

  router.get("/api/system/env", async (_req: Request, res: Response) => {
    try {
      await ensureKlausCore(engine);
      const modules = engine.listModules();
      const byName = new Map(modules.map((m) => [m.name, m]));
      const core = byName.get("klaus-core");
      const openai = byName.get("llm-openai");
      const azure = byName.get("llm-azure");
      const gemini = byName.get("llm-gemini");
      res.json({
        ok: true,
        activeProvider: (core?.config as any)?.activeProvider ?? "azure",
        providers: {
          openai: {
            enabled: !!openai?.enabled,
            apiKey: maskSecret(String((openai?.config as any)?.apiKey ?? "")),
            model: String((openai?.config as any)?.model ?? OPENAI_DEFAULT_CONFIG.model),
            baseUrl: String((openai?.config as any)?.baseUrl ?? OPENAI_DEFAULT_CONFIG.baseUrl),
          },
          azure: {
            enabled: !!azure?.enabled,
            apiKey: maskSecret(String((azure?.config as any)?.apiKey ?? "")),
            endpoint: String((azure?.config as any)?.endpoint ?? ""),
            deployment: String((azure?.config as any)?.deployment ?? ""),
            apiVersion: String((azure?.config as any)?.apiVersion ?? AZURE_DEFAULT_CONFIG.apiVersion),
          },
          gemini: {
            enabled: !!gemini?.enabled,
            apiKey: maskSecret(String((gemini?.config as any)?.apiKey ?? "")),
            model: String((gemini?.config as any)?.model ?? GEMINI_DEFAULT_CONFIG.model),
            baseUrl: String((gemini?.config as any)?.baseUrl ?? GEMINI_DEFAULT_CONFIG.baseUrl),
          },
        },
      });
    } catch (err) {
      const http = asHttpError(err);
      res.status(http.statusCode).json(http.body);
    }
  });

  router.post("/api/system/update-env", async (req: Request, res: Response) => {
    try {
      await ensureKlausCore(engine);
      const body = req.body ?? {};
      const modules = engine.listModules();
      const byName = new Map(modules.map((m) => [m.name, m]));

      const coreCfg = {
        ...KLAUS_CORE_DEFAULT_CONFIG,
        ...(byName.get("klaus-core")?.config ?? {}),
      } as any;
      if (typeof body.activeProvider === "string") {
        coreCfg.activeProvider = body.activeProvider;
      }
      if (typeof body.masterJid === "string") {
        coreCfg.masterJid = normalizePhone(body.masterJid);
      }
      await engine.setModuleConfig("klaus-core", coreCfg);
      await engine.setModuleEnabled("klaus-core", true);

      const openaiCfg = {
        ...OPENAI_DEFAULT_CONFIG,
        ...(byName.get("llm-openai")?.config ?? {}),
      } as any;
      if (typeof body.openaiKey === "string") openaiCfg.apiKey = body.openaiKey.trim();
      if (typeof body.openaiModel === "string") openaiCfg.model = body.openaiModel.trim();
      if (typeof body.openaiBaseUrl === "string") openaiCfg.baseUrl = body.openaiBaseUrl.trim();
      if (typeof body.openaiApiStyle === "string") openaiCfg.apiStyle = body.openaiApiStyle.trim();
      await engine.setModuleConfig("llm-openai", openaiCfg);
      await engine.setModuleEnabled("llm-openai", true);

      const azureCfg = {
        ...AZURE_DEFAULT_CONFIG,
        ...(byName.get("llm-azure")?.config ?? {}),
      } as any;
      if (typeof body.azureEndpoint === "string") azureCfg.endpoint = body.azureEndpoint.trim();
      if (typeof body.azureApiKey === "string") azureCfg.apiKey = body.azureApiKey.trim();
      if (typeof body.azureDeployment === "string") azureCfg.deployment = body.azureDeployment.trim();
      if (typeof body.azureApiVersion === "string") azureCfg.apiVersion = body.azureApiVersion.trim();
      await engine.setModuleConfig("llm-azure", azureCfg);
      await engine.setModuleEnabled("llm-azure", true);

      const geminiCfg = {
        ...GEMINI_DEFAULT_CONFIG,
        ...(byName.get("llm-gemini")?.config ?? {}),
      } as any;
      if (typeof body.geminiKey === "string") geminiCfg.apiKey = body.geminiKey.trim();
      if (typeof body.geminiModel === "string") geminiCfg.model = body.geminiModel.trim();
      if (typeof body.geminiBaseUrl === "string") geminiCfg.baseUrl = body.geminiBaseUrl.trim();
      await engine.setModuleConfig("llm-gemini", geminiCfg);
      await engine.setModuleEnabled("llm-gemini", true);

      res.json({ ok: true });
    } catch (err) {
      const http = asHttpError(err);
      res.status(http.statusCode).json(http.body);
    }
  });

  router.post("/api/ai/dispatch", async (req: Request, res: Response) => {
    try {
      const channel = String(req.body?.channel ?? "").trim();
      const from = String(req.body?.from ?? "").trim();
      const text = String(req.body?.text ?? "").trim();
      const module = typeof req.body?.module === "string" ? req.body.module : undefined;
      const allowTools = !!req.body?.allowTools;
      if (!channel || !from || !text) {
        res.status(400).json({ ok: false, error: "channel/from/text sao obrigatorios" });
        return;
      }
      const out = await runDispatch({ engine, channel, from, text, module, allowTools });
      res.json(out);
    } catch (err) {
      sendRouteError(res, err, 400);
    }
  });

  router.post("/api/system/start-whatsapp", async (_req: Request, res: Response) => {
    try {
      await ensureWhatsAppMaster(engine);
      const result = await engine.callTool("whatsapp-master.start", {}, { id: "wa-start", type: "http" });
      res.json({ status: result?.status?.status ?? "starting" });
    } catch (err) {
      sendRouteError(res, err, 400);
    }
  });

  router.post("/api/system/stop-whatsapp", async (_req: Request, res: Response) => {
    try {
      await ensureWhatsAppMaster(engine);
      const result = await engine.callTool("whatsapp-master.stop", {}, { id: "wa-stop", type: "http" });
      res.json({ status: result?.status?.status ?? "stopped" });
    } catch (err) {
      sendRouteError(res, err, 400);
    }
  });

  router.post("/api/system/restart-whatsapp", async (_req: Request, res: Response) => {
    try {
      await ensureWhatsAppMaster(engine);
      const result = await engine.callTool("whatsapp-master.restart", {}, { id: "wa-restart", type: "http" });
      res.json({ status: result?.status?.status ?? "restarting" });
    } catch (err) {
      sendRouteError(res, err, 400);
    }
  });

  router.post("/api/whatsapp/send", async (req: Request, res: Response) => {
    try {
      await ensureWhatsAppMaster(engine);
      const to = normalizePhone(String(req.body?.to ?? ""));
      const message = String(req.body?.message ?? "");
      if (!to || !message) {
        res.status(400).json({ ok: false, error: "to/message sao obrigatorios" });
        return;
      }
      await engine.callTool("whatsapp-master.sendText", { to, message }, { id: "wa-send", type: "http" });
      res.json({ status: "ok" });
    } catch (err) {
      sendRouteError(res, err, 400);
    }
  });

  return router;
}
