import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import Form from "@rjsf/core";
import validator from "@rjsf/validator-ajv8";
import { listModules, saveModuleConfig, toggleModule, type ModuleApiItem } from "../api";

export default function ModuleConfigPage() {
  const { name } = useParams();
  const moduleName = decodeURIComponent(name ?? "");

  const [modules, setModules] = useState<ModuleApiItem[] | null>(null);
  const [error, setError] = useState<{ message: string; details?: any } | null>(null);
  const [saving, setSaving] = useState(false);
  const [enabling, setEnabling] = useState(false);

  async function refresh() {
    const items = await listModules();
    setModules(items);
  }

  useEffect(() => {
    refresh().catch((e) => setError({ message: e.message, details: (e as any).details }));
  }, [moduleName]);

  const mod = useMemo(
    () => (modules ?? []).find((m) => m.name === moduleName) ?? null,
    [modules, moduleName]
  );

  if (!moduleName) return <div>Missing module name.</div>;
  if (!mod) return <div>Loading…</div>;

  const schema = mod.configSchema ?? {
    type: "object",
    properties: {},
  };

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <h1 style={{ margin: "8px 0 12px" }}>{mod.name}</h1>
        <span style={{ color: "#475569" }}>
          Status: <b>{mod.status}</b>
        </span>
      </div>
      <div style={{ marginBottom: 12 }}>
        <Link to="/modules">← Back to Modules</Link>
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

      {mod.status === "Error" && mod.error && (
        <div style={{ padding: 12, background: "#fff7ed", border: "1px solid #fed7aa", borderRadius: 8, color: "#9a3412" }}>
          Module load error: {mod.error}
        </div>
      )}

      <div style={{ display: "flex", gap: 12, alignItems: "center", margin: "12px 0" }}>
        <button
          disabled={mod.status === "Error" || enabling}
          onClick={async () => {
            setEnabling(true);
            setError(null);
            try {
              await toggleModule(mod.name, !mod.enabled);
              await refresh();
            } catch (err: any) {
              setError({ message: err.message, details: (err as any).details });
            } finally {
              setEnabling(false);
            }
          }}
          style={{ padding: "8px 12px" }}
        >
          {mod.enabled ? "Disable" : "Enable"}
        </button>
        <span style={{ color: "#475569" }}>
          Enabled: <b>{mod.enabled ? "Yes" : "No"}</b>
        </span>
      </div>

      <div style={{ background: "white", borderRadius: 12, border: "1px solid #e2e8f0", padding: 12 }}>
        <h2 style={{ marginTop: 0 }}>Configuration</h2>
        <Form
          schema={schema}
          formData={mod.config ?? {}}
          validator={validator}
          onSubmit={async ({ formData }) => {
            setSaving(true);
            setError(null);
            try {
              await saveModuleConfig(mod.name, formData);
              await refresh();
            } catch (err: any) {
              setError({ message: err.message, details: (err as any).details });
            } finally {
              setSaving(false);
            }
          }}
        >
          <button disabled={saving} style={{ padding: "8px 12px" }} type="submit">
            Save Config
          </button>
        </Form>
      </div>
    </div>
  );
}
