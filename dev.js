const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

const agentosRoot = __dirname;
const runtimePath = path.join(agentosRoot, ".data", "runtime.json");

function prefixStream(child, name) {
  child.stdout?.on("data", (d) => process.stdout.write(`[${name}] ${d}`));
  child.stderr?.on("data", (d) => process.stderr.write(`[${name}] ${d}`));
}

function readRuntimePort() {
  try {
    const raw = fs.readFileSync(runtimePath, "utf8");
    const json = JSON.parse(raw);
    const port = Number(json?.port);
    return Number.isFinite(port) ? port : null;
  } catch {
    return null;
  }
}

function killProcessTree(child) {
  if (!child || child.killed) return;
  try {
    // Windows: taskkill handles child trees; non-Windows best-effort kill.
    if (process.platform === "win32") {
      spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { shell: true });
    } else {
      child.kill("SIGTERM");
    }
  } catch {
    // ignore
  }
}

async function main() {
  console.log("Starting AgentOS dev (server + web) with adaptive port…");

  const server = spawn("npm", ["-w", "@agentos/server", "run", "dev"], {
    cwd: agentosRoot,
    env: { ...process.env, PORT: process.env.PORT || "8787" },
    shell: true,
  });
  prefixStream(server, "server");

  let web = null;
  let startedWeb = false;

  const startWebIfReady = () => {
    if (startedWeb) return;
    const port = readRuntimePort();
    if (!port) return;
    startedWeb = true;
    console.log(`Detected server port: ${port}. Starting web panel…`);
    web = spawn("npm", ["-w", "@agentos/web", "run", "dev"], {
      cwd: agentosRoot,
      env: { ...process.env, AGENTOS_SERVER_PORT: String(port) },
      shell: true,
    });
    prefixStream(web, "web");

    web.on("exit", (code) => {
      if (code && code !== 0) process.exitCode = code;
      killProcessTree(server);
      process.exit(process.exitCode || 0);
    });
  };

  const timer = setInterval(startWebIfReady, 250);

  server.on("exit", (code) => {
    clearInterval(timer);
    if (code && code !== 0) process.exitCode = code;
    if (web) killProcessTree(web);
    process.exit(process.exitCode || 0);
  });

  process.on("SIGINT", () => {
    clearInterval(timer);
    killProcessTree(server);
    if (web) killProcessTree(web);
    process.exit(0);
  });
}

main().catch((err) => {
  console.error("dev.js failed:", err);
  process.exit(1);
});

