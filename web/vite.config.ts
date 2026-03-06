import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function detectServerUrl(): string {
  if (process.env.AGENTOS_SERVER_URL) return process.env.AGENTOS_SERVER_URL;
  if (process.env.AGENTOS_SERVER_PORT) return `http://localhost:${process.env.AGENTOS_SERVER_PORT}`;
  try {
    const runtimePath = path.resolve(__dirname, "../.data/runtime.json");
    const raw = fs.readFileSync(runtimePath, "utf8");
    const json = JSON.parse(raw);
    const port = Number(json?.port);
    if (Number.isFinite(port)) return `http://localhost:${port}`;
  } catch {
    // ignore
  }
  return "http://localhost:8787";
}

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": {
        target: detectServerUrl(),
        changeOrigin: true,
      },
    },
  },
});
