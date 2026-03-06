import { useEffect, useMemo, useState } from "react";
import Form from "@rjsf/core";
import validator from "@rjsf/validator-ajv8";
import { callTool, listModules, type ModuleApiItem } from "../api";

type ToolOption = {
  fullName: string; // "module.tool"
  inputSchema: any;
  perm: string;
};

export default function ToolConsolePage() {
  const [modules, setModules] = useState<ModuleApiItem[] | null>(null);
  const [selectedTool, setSelectedTool] = useState<string>("");
  const [args, setArgs] = useState<any>({});
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<{ message: string; details?: any } | null>(null);
  const [busy, setBusy] = useState(false);

  async function refresh() {
    const items = await listModules();
    setModules(items);
  }

  useEffect(() => {
    refresh().catch((e) => setError({ message: e.message, details: (e as any).details }));
  }, []);

  const toolOptions = useMemo<ToolOption[]>(() => {
    const opts: ToolOption[] = [];
    for (const m of modules ?? []) {
      for (const t of m.manifest?.tools ?? []) {
        opts.push({
          fullName: `${m.name}.${t.name}`,
          inputSchema: t.inputSchema ?? { type: "object", properties: {} },
          perm: t.perm ?? "local",
        });
      }
    }
    opts.sort((a, b) => a.fullName.localeCompare(b.fullName));
    return opts;
  }, [modules]);

  const currentTool = toolOptions.find((t) => t.fullName === selectedTool) ?? null;
  const schema = currentTool?.inputSchema ?? { type: "object", properties: {} };

  return (
    <div>
      <h1 style={{ margin: "8px 0 12px" }}>Tool Console</h1>
      <div style={{ color: "#475569", marginBottom: 12 }}>
        Pick a tool and run it. Tools are named <code>{"<module>.<tool>"}</code>.
      </div>

      {error && (
        <div style={{ padding: 12, background: "#fee2e2", borderRadius: 8, color: "#991b1b" }}>
          {error.message}
          {error.details && (
            <pre style={{ marginTop: 8, whiteSpace: "pre-wrap" }}>
              {JSON.stringify(error.details, null, 2)}
            </pre>
          )}
        </div>
      )}

      <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 12 }}>
        <select
          value={selectedTool}
          onChange={(e) => {
            setSelectedTool(e.target.value);
            setArgs({});
            setResult(null);
            setError(null);
          }}
          style={{ padding: 8, minWidth: 320 }}
        >
          <option value="">Select a tool…</option>
          {toolOptions.map((t) => (
            <option key={t.fullName} value={t.fullName}>
              {t.fullName}
            </option>
          ))}
        </select>
        <button onClick={() => refresh()} style={{ padding: "8px 12px" }}>
          Refresh
        </button>
        {currentTool && (
          <span style={{ color: "#475569" }}>
            perm: <code>{currentTool.perm}</code>
          </span>
        )}
      </div>

      {currentTool && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: 12 }}>
            <h2 style={{ marginTop: 0 }}>Args</h2>
            <Form
              schema={schema}
              formData={args}
              validator={validator}
              onChange={(e) => setArgs(e.formData)}
              onSubmit={async ({ formData }) => {
                setBusy(true);
                setError(null);
                setResult(null);
                try {
                  const out = await callTool(currentTool.fullName, formData ?? {});
                  setResult(out);
                } catch (err: any) {
                  setError({ message: err.message, details: (err as any).details });
                  if ((err as any).details) setResult((err as any).details);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <button disabled={busy} style={{ padding: "8px 12px" }} type="submit">
                Run Tool
              </button>
            </Form>
          </div>
          <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: 12 }}>
            <h2 style={{ marginTop: 0 }}>Result</h2>
            <pre style={{ whiteSpace: "pre-wrap", margin: 0 }}>
              {result === null ? "—" : JSON.stringify(result, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
