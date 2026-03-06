import express from "express";
import morgan from "morgan";
import { createServer } from "node:http";
import path from "node:path";
import fs from "node:fs/promises";
import { loadModules } from "./core/loader";
import { StateStore } from "./core/store";
import { Engine } from "./core/engine";
import { createModulesRouter } from "./http/modules.routes";
import { createToolsRouter } from "./http/tools.routes";
import { createKlausCompatRouter } from "./http/klaus.routes";

async function writeRuntime(agentosRoot: string, port: number) {
  const p = path.join(agentosRoot, ".data", "runtime.json");
  await fs.mkdir(path.dirname(p), { recursive: true });
  const payload = {
    port,
    pid: process.pid,
    startedAt: new Date().toISOString(),
  };
  await fs.writeFile(p, JSON.stringify(payload, null, 2), "utf8");
}

async function listenWithFallback(app: express.Express, startPort: number, maxTries: number) {
  let port = startPort;
  let lastErr: any = null;
  for (let i = 0; i < maxTries; i++, port++) {
    const server = createServer(app);
    try {
      await new Promise<void>((resolve, reject) => {
        const onError = (err: any) => reject(err);
        server.once("error", onError);
        server.listen(port, () => {
          server.off("error", onError);
          resolve();
        });
      });
      return { server, port };
    } catch (err: any) {
      lastErr = err;
      try {
        await new Promise<void>((resolve) => {
          // best-effort cleanup for failed bind attempt
          let finished = false;
          const finish = () => {
            if (finished) return;
            finished = true;
            resolve();
          };
          const closeFn = (server as any)?.close;
          if (typeof closeFn === "function") closeFn.call(server, () => finish());
          else finish();
        });
      } catch {
        // ignore
      }
      if (err?.code !== "EADDRINUSE") throw err;
    }
  }
  throw lastErr ?? new Error("Failed to bind port");
}

async function main() {
  const agentosRoot = path.resolve(__dirname, "../..");
  const startPort = Number(process.env.PORT ?? 8787);

  const store = new StateStore(agentosRoot);
  await store.init();

  const loadedModules = await loadModules(agentosRoot);
  const engine = new Engine(agentosRoot, store, loadedModules);

  const app = express();
  app.use(express.json({ limit: "2mb" }));
  app.use(morgan("dev"));

  app.get("/api/health", (_req, res) => res.json({ ok: true }));
  app.use("/api", createModulesRouter(engine));
  app.use("/api", createToolsRouter(engine));
  app.use("/", createKlausCompatRouter(engine));

  if (process.env.NODE_ENV === "production") {
    const webDist = path.join(agentosRoot, "web", "dist");
    app.use(express.static(webDist));
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api") || req.path === "/health" || req.path === "/status") {
        next();
        return;
      }
      res.sendFile(path.join(webDist, "index.html"), (err) => {
        if (err) next();
      });
    });
  }

  app.use((err: any, _req: any, res: any, _next: any) => {
    console.error("Unhandled error:", err);
    res.status(500).json({ ok: false, error: "Internal error" });
  });

  const { port } = await listenWithFallback(app, startPort, 20);
  await writeRuntime(agentosRoot, port);

  console.log(`AgentOS server listening on http://localhost:${port}`);
  if (port !== startPort) {
    console.log(`(Port ${startPort} was busy; using ${port} instead.)`);
  }
  console.log(`Loaded modules: ${loadedModules.length}`);
}

main().catch((err) => {
  console.error("Fatal server error:", err);
  process.exit(1);
});
