import fs from "node:fs";
import path from "node:path";
import type { McpModule } from "../../server/src/core/types";

function loadJson<T>(fileName: string): T {
  return JSON.parse(fs.readFileSync(path.join(__dirname, fileName), "utf8")) as T;
}
const manifest = loadJson<any>("manifest.json");
const configSchema = loadJson<any>("config.schema.json");

type Job = {
  id: string;
  tool: string;
  args: any;
  runAt: number;
  createdAt: number;
  timeout: NodeJS.Timeout;
};

const jobs = new Map<string, Job>();

function makeId() {
  return `job_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

export const module: McpModule = {
  manifest,
  configSchema,
  async runTool(ctx, toolName, args, config) {
    const allowToolExecution = !!(config as any).allowToolExecution;
    const maxDelayMs = Number((config as any).maxDelayMs ?? 86400000);

    switch (toolName) {
      case "selfTest":
        return {
          ok: true,
          allowToolExecution,
          pendingJobs: jobs.size,
          note: allowToolExecution ? "Live execution enabled." : "Set allowToolExecution=true to run scheduled tools."
        };

      case "listJobs": {
        const list = Array.from(jobs.values()).map((j) => ({
          id: j.id,
          tool: j.tool,
          runAtIso: new Date(j.runAt).toISOString(),
          createdAtIso: new Date(j.createdAt).toISOString()
        }));
        list.sort((a, b) => a.runAtIso.localeCompare(b.runAtIso));
        return { ok: true, jobs: list };
      }

      case "cancelJob": {
        const id = String(args?.id ?? "").trim();
        const job = jobs.get(id);
        if (!job) return { ok: true, canceled: false };
        clearTimeout(job.timeout);
        jobs.delete(id);
        return { ok: true, canceled: true };
      }

      case "scheduleOnce": {
        if (!allowToolExecution) {
          return { ok: false, status: "not configured", message: "Set allowToolExecution=true to execute tools." };
        }
        const tool = String(args?.tool ?? "").trim();
        if (!tool) throw new Error("scheduler.scheduleOnce requires tool");
        const id = String(args?.id ?? "").trim() || makeId();
        const now = Date.now();

        let runAt = now;
        if (typeof args?.delayMs === "number") runAt = now + Math.max(0, Math.floor(args.delayMs));
        if (typeof args?.runAtIso === "string" && args.runAtIso.trim()) {
          const t = Date.parse(args.runAtIso);
          if (!Number.isNaN(t)) runAt = t;
        }

        const delay = Math.max(0, runAt - now);
        if (delay > maxDelayMs) throw new Error(`delay exceeds maxDelayMs (${maxDelayMs})`);
        if (jobs.has(id)) throw new Error(`job id already exists: ${id}`);

        const timeout = setTimeout(async () => {
          try {
            await ctx.tools.call(tool, args?.args ?? {});
          } catch (err: any) {
            ctx.log.error("Scheduled tool failed", { tool, err: err?.message ?? String(err) });
          } finally {
            jobs.delete(id);
          }
        }, delay);

        jobs.set(id, { id, tool, args: args?.args ?? {}, runAt, createdAt: now, timeout });
        return { ok: true, id, runAtIso: new Date(runAt).toISOString() };
      }

      default:
        throw new Error(`Unknown tool: scheduler.${toolName}`);
    }
  }
};

