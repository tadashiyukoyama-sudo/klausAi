import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { listModules, toggleModule, type ModuleApiItem } from "../api";

function badge(status: ModuleApiItem["status"]) {
  const base: CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    padding: "2px 8px",
    borderRadius: 999,
    fontSize: 12,
    fontWeight: 600,
  };
  if (status === "Enabled") return { ...base, background: "#dcfce7", color: "#166534" };
  if (status === "Disabled") return { ...base, background: "#e2e8f0", color: "#334155" };
  return { ...base, background: "#fee2e2", color: "#991b1b" };
}

export default function ModulesPage() {
  const [modules, setModules] = useState<ModuleApiItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function refresh() {
    setError(null);
    const items = await listModules();
    setModules(items);
  }

  useEffect(() => {
    refresh().catch((e) => setError(e.message));
  }, []);

  const rows = useMemo(() => modules ?? [], [modules]);

  return (
    <div>
      <h1 style={{ margin: "8px 0 12px" }}>Modules</h1>
      <div style={{ color: "#475569", marginBottom: 12 }}>
        Add a folder under <code>agentos/modules</code>, restart the server, and it will appear here as Disabled.
      </div>

      {error && (
        <div style={{ padding: 12, background: "#fee2e2", borderRadius: 8, color: "#991b1b" }}>
          {error}
        </div>
      )}

      <div style={{ margin: "12px 0" }}>
        <button onClick={() => refresh()} style={{ padding: "8px 12px" }}>
          Refresh
        </button>
      </div>

      <div style={{ overflowX: "auto", background: "white", borderRadius: 12, border: "1px solid #e2e8f0" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr style={{ textAlign: "left", borderBottom: "1px solid #e2e8f0" }}>
              <th style={{ padding: 12 }}>Name</th>
              <th style={{ padding: 12 }}>Status</th>
              <th style={{ padding: 12 }}>Enabled</th>
              <th style={{ padding: 12 }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.name} style={{ borderBottom: "1px solid #f1f5f9" }}>
                <td style={{ padding: 12, fontWeight: 600 }}>{m.name}</td>
                <td style={{ padding: 12 }}>
                  <span style={badge(m.status)}>{m.status}</span>
                  {m.status === "Error" && m.error && (
                    <div style={{ marginTop: 6, color: "#991b1b", fontSize: 12 }}>
                      {m.error}
                    </div>
                  )}
                </td>
                <td style={{ padding: 12 }}>
                  <input
                    type="checkbox"
                    checked={m.enabled}
                    disabled={m.status === "Error" || busy === m.name}
                    onChange={async (e) => {
                      setBusy(m.name);
                      setError(null);
                      try {
                        await toggleModule(m.name, e.target.checked);
                        await refresh();
                      } catch (err: any) {
                        setError(err.message);
                      } finally {
                        setBusy(null);
                      }
                    }}
                  />
                </td>
                <td style={{ padding: 12 }}>
                  <Link to={`/modules/${encodeURIComponent(m.name)}`}>Configure</Link>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td style={{ padding: 12 }} colSpan={4}>
                  No modules found under <code>agentos/modules</code>.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
