import fs from "node:fs";
import path from "node:path";
import qrcode from "qrcode";
import pkg from "whatsapp-web.js";
import type { Ctx, JsonObject, McpModule } from "../../server/src/core/types";
import {
  getWhatsAppClient,
  getWhatsAppRuntimeState,
  setWhatsAppClient,
  setWhatsAppRuntimeState,
} from "../../server/src/core/whatsapp.runtime";

const { Client: WhatsAppClient, LocalAuth } = pkg as any;

function loadJson<T>(fileName: string): T {
  return JSON.parse(fs.readFileSync(path.join(__dirname, fileName), "utf8")) as T;
}

const manifest = loadJson<any>("manifest.json");
const configSchema = loadJson<any>("config.schema.json");

const DEFAULT_MASTER_JID = "5511961240197@c.us";

function normalizeJid(raw: string): string {
  if (!raw) return "";
  if (raw.includes("@c.us")) return raw;
  const digits = raw.replace(/\D/g, "");
  return `${digits}@c.us`;
}

function readCfg(config: JsonObject) {
  const enabled = !!(config as any).enabled;
  const authPath = String((config as any).authPath || "/data/.wwebjs_auth");
  const masterJid = normalizeJid(String((config as any).masterJid || DEFAULT_MASTER_JID));
  const headless = !!(config as any).headless;
  const chromePath = String((config as any).chromePath || "").trim();
  return { enabled, authPath, masterJid, headless, chromePath };
}

function wireEvents(ctx: Ctx, client: any, masterJid: string) {
  client.on("qr", async (qrText: string) => {
    try {
      const qrData = await qrcode.toDataURL(qrText);
      setWhatsAppRuntimeState({ connected: false, qr: qrData, status: "qr_ready", error: undefined });
    } catch (err: any) {
      setWhatsAppRuntimeState({
        connected: false,
        qr: null,
        status: "error",
        error: err?.message ?? String(err),
      });
    }
  });

  client.on("ready", () => {
    setWhatsAppRuntimeState({ connected: true, qr: null, status: "connected", error: undefined });
  });

  client.on("disconnected", () => {
    setWhatsAppRuntimeState({ connected: false, status: "disconnected" });
  });

  client.on("auth_failure", (message: string) => {
    setWhatsAppRuntimeState({ connected: false, status: "error", error: `Auth failure: ${message}` });
  });

  client.on("message", async (message: any) => {
    const from = String(message?.from || "");
    if (from !== masterJid) return;
    const text = String(message?.body || "").trim();
    if (!text) return;

    const approve = /^aprovar\s+(\S+)/i.exec(text);
    const reject = /^recusar\s+(\S+)/i.exec(text);
    if (!approve && !reject) return;

    const id = String(approve?.[1] || reject?.[1] || "").trim();
    const action = approve ? "Aprovado" : "Recusado";
    try {
      const result = await ctx.tools.call("klaus-core.decide_budget", { id, action });
      const reply = String(result?.reply ?? "Acao executada.");
      await client.sendMessage(masterJid, reply);
    } catch (err: any) {
      const msg = err?.message ?? String(err);
      await client.sendMessage(masterJid, `Falha ao aplicar decisao: ${msg}`);
    }
  });
}

async function startClient(ctx: Ctx, config: JsonObject) {
  const cfg = readCfg(config);
  if (!cfg.enabled) {
    setWhatsAppRuntimeState({ connected: false, qr: null, status: "disabled", error: undefined });
    return { ok: true, status: getWhatsAppRuntimeState() };
  }

  const existing = getWhatsAppClient();
  if (existing) {
    return { ok: true, status: getWhatsAppRuntimeState(), alreadyRunning: true };
  }

  fs.mkdirSync(cfg.authPath, { recursive: true });
  setWhatsAppRuntimeState({ connected: false, qr: null, status: "starting", error: undefined });

  const client = new WhatsAppClient({
    authStrategy: new LocalAuth({ dataPath: cfg.authPath }),
    puppeteer: {
      headless: cfg.headless,
      executablePath: cfg.chromePath || undefined,
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    },
  });

  wireEvents(ctx, client, cfg.masterJid);
  setWhatsAppClient(client);

  try {
    await client.initialize();
    return { ok: true, status: getWhatsAppRuntimeState() };
  } catch (err: any) {
    setWhatsAppClient(null);
    setWhatsAppRuntimeState({
      connected: false,
      qr: null,
      status: "error",
      error: err?.message ?? String(err),
    });
    throw err;
  }
}

async function stopClient() {
  const client = getWhatsAppClient();
  if (!client) {
    setWhatsAppRuntimeState({ connected: false, status: "stopped", qr: null, error: undefined });
    return { ok: true, status: getWhatsAppRuntimeState(), alreadyStopped: true };
  }
  try {
    await client.destroy();
  } catch {
    // ignore destroy errors
  } finally {
    setWhatsAppClient(null);
    setWhatsAppRuntimeState({ connected: false, qr: null, status: "stopped", error: undefined });
  }
  return { ok: true, status: getWhatsAppRuntimeState() };
}

export const module: McpModule = {
  manifest,
  configSchema,
  async runTool(ctx, toolName, args, config) {
    switch (toolName) {
      case "start":
        return await startClient(ctx, config);
      case "stop":
        return await stopClient();
      case "restart":
        await stopClient();
        return await startClient(ctx, config);
      case "status":
        return { ok: true, ...getWhatsAppRuntimeState() };
      case "sendText": {
        const client = getWhatsAppClient();
        if (!client) throw new Error("WhatsApp nao inicializado");
        const to = normalizeJid(String(args?.to ?? ""));
        const message = String(args?.message ?? "");
        if (!to || !message) throw new Error("sendText requires to and message");
        await client.sendMessage(to, message);
        return { ok: true, to };
      }
      case "selfTest": {
        const cfg = readCfg(config);
        return {
          ok: true,
          configured: cfg.enabled,
          authPath: cfg.authPath,
          masterJid: cfg.masterJid,
          status: getWhatsAppRuntimeState(),
        };
      }
      default:
        throw new Error(`Unknown tool: whatsapp-master.${toolName}`);
    }
  },
};

