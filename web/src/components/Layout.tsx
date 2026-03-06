import type { CSSProperties } from "react";
import { Link, NavLink, Outlet } from "react-router-dom";

const styles: Record<string, CSSProperties> = {
  shell: {
    fontFamily:
      "ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, 'Apple Color Emoji','Segoe UI Emoji'",
    color: "#0f172a",
    background: "#f8fafc",
    minHeight: "100vh",
  },
  topbar: {
    background: "#0f172a",
    color: "white",
    padding: "12px 16px",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
  },
  brand: { fontWeight: 700, textDecoration: "none", color: "white" },
  nav: { display: "flex", gap: 12, alignItems: "center" },
  navLink: {
    color: "#cbd5e1",
    textDecoration: "none",
    padding: "6px 10px",
    borderRadius: 8,
  },
  navLinkActive: { color: "white", background: "rgba(255,255,255,0.10)" },
  content: { maxWidth: 1100, margin: "0 auto", padding: 16 },
};

export default function Layout() {
  return (
    <div style={styles.shell}>
      <div style={styles.topbar}>
        <Link to="/modules" style={styles.brand}>
          AgentOS Panel
        </Link>
        <div style={styles.nav}>
          <NavLink
            to="/modules"
            style={({ isActive }) =>
              isActive
                ? { ...styles.navLink, ...styles.navLinkActive }
                : styles.navLink
            }
          >
            Modules
          </NavLink>
          <NavLink
            to="/tools"
            style={({ isActive }) =>
              isActive
                ? { ...styles.navLink, ...styles.navLinkActive }
                : styles.navLink
            }
          >
            Tool Console
          </NavLink>
        </div>
      </div>
      <div style={styles.content}>
        <Outlet />
      </div>
    </div>
  );
}
