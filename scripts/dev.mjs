import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const backendDir = path.join(rootDir, "backend");
const frontendDir = path.join(rootDir, "frontend");
const isWindows = process.platform === "win32";

function prefixStream(stream, label) {
  let buffer = "";
  stream.on("data", (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (line.length > 0) {
        console.log(`[${label}] ${line}`);
      }
    }
  });
  stream.on("end", () => {
    if (buffer.length > 0) {
      console.log(`[${label}] ${buffer}`);
    }
  });
}

function killTree(child) {
  if (!child || child.killed || child.exitCode !== null) return;
  if (isWindows && child.pid) {
    spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
      stdio: "ignore",
      windowsHide: true,
    });
  } else {
    child.kill("SIGTERM");
  }
}

async function waitForBackend(url, signal) {
  while (!signal.aborted) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        console.log("\n[dev] Backend API is ready on http://localhost:8080");
        console.log("[dev] Open ShopKart Frontend at http://localhost:5173\n");
        return;
      }
    } catch {
      // Backend still starting up
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
}

function ensureFrontendDeps() {
  if (!fs.existsSync(path.join(frontendDir, "node_modules"))) {
    console.log("[dev] Installing frontend dependencies...");
    const npmCmd = isWindows ? "npm.cmd" : "npm";
    const install = spawn(npmCmd, ["install"], {
      cwd: frontendDir,
      stdio: "inherit",
      shell: isWindows,
    });
    return new Promise((resolve, reject) => {
      install.on("exit", (code) => {
        if (code === 0) resolve();
        else reject(new Error(`frontend npm install failed with code ${code}`));
      });
    });
  }
  return Promise.resolve();
}

async function main() {
  await ensureFrontendDeps();

  const abortController = new AbortController();
  const mavenCmd = isWindows ? "mvnw.cmd" : "./mvnw";
  const npmCmd = isWindows ? "npm.cmd" : "npm";

  console.log("[dev] Starting Spring Boot backend (dev profile) on http://localhost:8080 ...");
  const backend = spawn(
    mavenCmd,
    ["spring-boot:run", "-Dspring-boot.run.profiles=dev"],
    {
      cwd: backendDir,
      env: { ...process.env, SPRING_PROFILES_ACTIVE: "dev" },
      stdio: ["ignore", "pipe", "pipe"],
      shell: isWindows,
    },
  );
  prefixStream(backend.stdout, "backend");
  prefixStream(backend.stderr, "backend");

  console.log("[dev] Starting Vite frontend on http://localhost:5173 (proxying /api -> http://localhost:8080) ...");
  const frontend = spawn(npmCmd, ["run", "dev"], {
    cwd: frontendDir,
    stdio: ["ignore", "pipe", "pipe"],
    shell: isWindows,
  });
  prefixStream(frontend.stdout, "frontend");
  prefixStream(frontend.stderr, "frontend");

  waitForBackend("http://localhost:8080/api/categories", abortController.signal);

  let shuttingDown = false;
  const shutdown = (code = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    abortController.abort();
    killTree(frontend);
    killTree(backend);
    setTimeout(() => process.exit(code), 300);
  };

  process.on("SIGINT", () => shutdown(0));
  process.on("SIGTERM", () => shutdown(0));

  backend.on("exit", (code) => {
    if (!shuttingDown) {
      console.error(`[dev] Backend exited unexpectedly with code ${code ?? 1}`);
      shutdown(code ?? 1);
    }
  });

  frontend.on("exit", (code) => {
    if (!shuttingDown) {
      console.error(`[dev] Frontend exited unexpectedly with code ${code ?? 1}`);
      shutdown(code ?? 1);
    }
  });
}

main().catch((err) => {
  console.error("[dev] Failed to start:", err);
  process.exit(1);
});
