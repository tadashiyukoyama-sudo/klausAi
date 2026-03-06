import fs from "node:fs";
import path from "node:path";
import type { JsonObject, McpModule } from "../../server/src/core/types";

type KlausDb = {
  clients: any[];
  transactions: any[];
  budgets: any[];
  agenda: any[];
  templates: any[];
  activeProfile: string;
  companies: Record<string, string>;
  config: Record<string, any>;
};

function loadJson<T>(fileName: string): T {
  return JSON.parse(fs.readFileSync(path.join(__dirname, fileName), "utf8")) as T;
}

const manifest = loadJson<any>("manifest.json");
const configSchema = loadJson<any>("config.schema.json");

function nowId(): string {
  return Date.now().toString();
}

function todayIso(): string {
  return new Date().toISOString().split("T")[0];
}

function defaultDb(): KlausDb {
  return {
    clients: [],
    transactions: [],
    budgets: [],
    agenda: [],
    templates: [],
    activeProfile: "PROSPECTING_ALFA",
    companies: {
      bellarte: "Bellarte Pinturas",
      alfa: "Alfa DDT",
      personal: "Vida Pessoal",
    },
    config: {},
  };
}

function normalizeDb(raw: any): KlausDb {
  const db = raw && typeof raw === "object" ? raw : {};
  return {
    clients: Array.isArray(db.clients) ? db.clients : [],
    transactions: Array.isArray(db.transactions) ? db.transactions : [],
    budgets: Array.isArray(db.budgets) ? db.budgets : [],
    agenda: Array.isArray(db.agenda) ? db.agenda : [],
    templates: Array.isArray(db.templates) ? db.templates : [],
    activeProfile: typeof db.activeProfile === "string" ? db.activeProfile : "PROSPECTING_ALFA",
    companies:
      db.companies && typeof db.companies === "object"
        ? db.companies
        : {
            bellarte: "Bellarte Pinturas",
            alfa: "Alfa DDT",
            personal: "Vida Pessoal",
          },
    config: db.config && typeof db.config === "object" ? db.config : {},
  };
}

async function readDb(ctx: any, config: JsonObject): Promise<KlausDb> {
  const dbFile = String((config as any).dbFile || "klaus/db.json");
  const raw = await ctx.services.storage.read(dbFile);
  if (!raw) return defaultDb();
  try {
    return normalizeDb(JSON.parse(raw.toString("utf8")));
  } catch {
    return defaultDb();
  }
}

async function writeDb(ctx: any, config: JsonObject, db: KlausDb): Promise<void> {
  const dbFile = String((config as any).dbFile || "klaus/db.json");
  await ctx.services.storage.write(dbFile, JSON.stringify(db, null, 2));
}

function inferCompany(activeProfile: string): string {
  const profile = String(activeProfile || "").toUpperCase();
  if (profile.includes("ALFA")) return "alfa";
  return "bellarte";
}

export const module: McpModule = {
  manifest,
  configSchema,
  async runTool(ctx, toolName, args, config) {
    const db = await readDb(ctx, config);

    switch (toolName) {
      case "add_client": {
        const item = {
          id: nowId(),
          nome: String(args?.nome ?? ""),
          telefone: String(args?.telefone ?? ""),
          empresa: String(args?.empresa ?? ""),
          status: String(args?.status ?? "Lead"),
          observacoes: String(args?.observacoes ?? ""),
        };
        db.clients.push(item);
        await writeDb(ctx, config, db);
        return { ok: true, message: "Cliente adicionado.", client: item };
      }

      case "add_budget": {
        const created = {
          id: nowId(),
          cliente: String(args?.cliente ?? ""),
          servico: String(args?.servico ?? ""),
          valor: Number(args?.valor ?? 0),
          data: todayIso(),
          status: "Pendente",
          contato: String(args?.contato ?? args?.from ?? ctx.caller?.id ?? ""),
          canal: String(args?.canal ?? ctx.caller?.type ?? "mcp"),
          company: String(args?.company ?? inferCompany(db.activeProfile)),
        };
        db.budgets.push(created);
        await writeDb(ctx, config, db);
        return {
          ok: true,
          message: "Orcamento criado como Pendente (aguardando aprovacao do Master).",
          budget: created,
        };
      }

      case "add_transaction": {
        const item = {
          id: nowId(),
          tipo: String(args?.tipo ?? ""),
          valor: Number(args?.valor ?? 0),
          descricao: String(args?.descricao ?? ""),
          empresa: String(args?.empresa ?? ""),
          status: "Concluido",
        };
        db.transactions.unshift(item);
        await writeDb(ctx, config, db);
        return { ok: true, message: "Transacao registrada.", transaction: item };
      }

      case "add_event": {
        const item = {
          id: nowId(),
          title: String(args?.title ?? ""),
          date: String(args?.date ?? ""),
          time: String(args?.time ?? ""),
          company: String(args?.company ?? ""),
          reminderSent: false,
        };
        db.agenda.push(item);
        await writeDb(ctx, config, db);
        return { ok: true, message: "Agendamento criado.", event: item };
      }

      case "get_finance_summary": {
        const empresa = String(args?.empresa ?? "Todas");
        const txs = db.transactions.filter((t: any) => empresa === "Todas" || String(t.empresa) === empresa);
        const saldo = txs.reduce((acc: number, t: any) => {
          const tipo = String(t.tipo ?? "");
          const valor = Number(t.valor ?? 0);
          if (tipo === "Entrada" || tipo === "Receber") return acc + valor;
          return acc - valor;
        }, 0);
        return { ok: true, empresa, saldo, message: `Saldo atual para ${empresa}: R$ ${saldo.toFixed(2)}` };
      }

      case "list_recent_clients": {
        const limit = Math.max(1, Math.min(50, Number(args?.limit ?? 5)));
        const clients = db.clients.slice(-limit).map((c: any) => ({
          nome: c.nome,
          status: c.status,
          telefone: c.telefone,
        }));
        return { ok: true, limit, clients };
      }

      case "list_templates": {
        const company = String(args?.company ?? "").trim();
        const docType = String(args?.docType ?? "").trim();
        let list = db.templates;
        if (company) list = list.filter((t: any) => String(t.company) === company);
        if (docType) list = list.filter((t: any) => String(t.docType) === docType);
        return {
          ok: true,
          count: list.length,
          templates: list.map((t: any) => ({
            id: t.id,
            name: t.originalName || t.name,
            company: t.company,
            docType: t.docType,
          })),
        };
      }

      case "send_template": {
        return {
          ok: false,
          message: "send_template depende de modulo de entrega WhatsApp e nao esta ativo no runtime MCP atual.",
        };
      }

      case "decide_budget": {
        const id = String(args?.id ?? "");
        const action = String(args?.action ?? "");
        const budget = db.budgets.find((b: any) => String(b.id) === id);
        if (!budget) {
          return { ok: false, reply: `Nao achei orcamento com ID ${id}.` };
        }
        budget.status = action;
        await writeDb(ctx, config, db);
        if (action === "Aprovado") {
          return {
            ok: true,
            reply: `Aprovado. Orcamento ${id} marcado como aprovado.`,
          };
        }
        return { ok: true, reply: `Recusado. Orcamento ${id} marcado como recusado.` };
      }

      case "get_data":
        return db;

      case "set_data": {
        const data = normalizeDb(args?.data);
        await writeDb(ctx, config, data);
        return { ok: true };
      }

      case "selfTest": {
        const pendingBudgets = db.budgets.filter((b: any) => String(b.status) === "Pendente").length;
        return {
          ok: true,
          dbFile: String((config as any).dbFile || "klaus/db.json"),
          counts: {
            clients: db.clients.length,
            transactions: db.transactions.length,
            budgets: db.budgets.length,
            agenda: db.agenda.length,
            templates: db.templates.length,
            pendingBudgets,
          },
        };
      }

      default:
        throw new Error(`Unknown tool: klaus-core.${toolName}`);
    }
  },
};
