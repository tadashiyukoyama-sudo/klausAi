import fs from "node:fs";
import path from "node:path";
import type { McpModule } from "../../server/src/core/types";

function loadJson<T>(fileName: string): T {
  return JSON.parse(fs.readFileSync(path.join(__dirname, fileName), "utf8")) as T;
}

const manifest = loadJson<any>("manifest.json");
const configSchema = loadJson<any>("config.schema.json");

export const module: McpModule = {
  manifest,
  configSchema,
  async runTool(_ctx, toolName, args, config) {
    const prefix = String((config as any).prefix ?? "Echo:");
    const uppercase = !!(config as any).uppercase;

    switch (toolName) {
      case "echo": {
        const text = String(args?.text ?? "");
        const out = `${prefix} ${text}`;
        return {
          echoed: uppercase ? out.toUpperCase() : out,
          prefixUsed: prefix,
        };
      }
      case "selfTest":
        return { ok: true, configured: true, sample: { prefix, uppercase } };
      default:
        throw new Error(`Unknown tool: template-echo.${toolName}`);
    }
  },
};

