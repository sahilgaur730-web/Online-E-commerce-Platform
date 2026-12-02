import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const BACKEND_DIR = path.join(REPO_ROOT, 'backend');
const TARGET_DIR = path.join(BACKEND_DIR, 'target');
const FRONTEND_DIST_DIR = path.join(REPO_ROOT, 'frontend', 'dist');

const E2E_JWT_SECRET =
  process.env.E2E_JWT_SECRET ||
  'ShopKartE2ETestSigningKeyWithHighEntropyHex9f8e7d6c5b4a3210fedcba';
const E2E_SANDBOX_SECRET =
  process.env.E2E_SANDBOX_SECRET ||
  'e2e_sandbox_secret_9a8b7c6d5e4f3a2b1c0d';
const E2E_WEBHOOK_SECRET =
  process.env.E2E_WEBHOOK_SECRET ||
  'e2e_webhook_secret_1f2e3d4c5b6a79887766';

const TIER_FILES = [
  path.join(__dirname, 'tier1-features.test.mjs'),
  path.join(__dirname, 'tier2-boundaries.test.mjs'),
  path.join(__dirname, 'tier3-pairwise.test.mjs'),
  path.join(__dirname, 'tier4-scenarios.test.mjs'),
];

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

function findBuiltBackendJar() {
  if (!fs.existsSync(TARGET_DIR)) {
    return null;
  }
  const jars = fs
    .readdirSync(TARGET_DIR)
    .filter(
      (f) =>
        f.endsWith('.jar') &&
        !f.endsWith('.jar.original') &&
        !f.endsWith('-sources.jar') &&
        !f.endsWith('-javadoc.jar')
    )
    .sort();
  if (jars.length === 0) {
    return null;
  }
  const preferred = jars.find((j) => j.startsWith('shopkart-backend')) || jars[0];
  return path.join(TARGET_DIR, preferred);
}

function startStaticFrontendServer(distDir, port) {
  const mimeMap = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.woff2': 'font/woff2',
  };

  const server = http.createServer((req, res) => {
    const reqUrl = (req.url || '/').split('?')[0];
    const safeRel = path.normalize(reqUrl === '/' ? '/index.html' : reqUrl).replace(/^(\.\.[/\\])+/, '');
    let filePath = path.join(distDir, safeRel);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(distDir, 'index.html');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': mimeMap[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  });

  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

async function waitForBackendReady(baseUrl, childProc, getStderrTail, timeoutMs = 90000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (childProc.exitCode !== null) {
      throw new Error(
        `Backend process exited prematurely with code ${childProc.exitCode}.\nStderr tail:\n${getStderrTail()}`
      );
    }
    try {
      const res = await fetch(`${baseUrl}/api/products`, { method: 'GET' });
      if (res.status === 200) {
        const json = await res.json().catch(() => null);
        if (json && json.success === true) {
          return;
        }
      }
    } catch {
      // Server still booting
    }
    await new Promise((r) => setTimeout(r, 750));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for backend readiness at ${baseUrl}.\nStderr tail:\n${getStderrTail()}`);
}

function terminateChildProcess(proc) {
  if (!proc || proc.exitCode !== null) {
    return;
  }
  if (process.platform === 'win32') {
    try {
      spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } catch {
      try {
        proc.kill('SIGKILL');
      } catch {
        // ignore
      }
    }
  } else {
    try {
      proc.kill('SIGTERM');
    } catch {
      // ignore
    }
  }
}

function runNodeTestFile(filePath, env) {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      ['--test', '--test-concurrency=1', '--test-reporter=spec', filePath],
      {
        cwd: REPO_ROOT,
        env,
        stdio: 'inherit',
      }
    );
    child.on('exit', (code) => resolve(code ?? 1));
    child.on('error', () => resolve(1));
  });
}

async function main() {
  const externalUrl = (process.env.E2E_BASE_URL || '').trim();
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shopkart-e2e-'));
  const uploadDir = path.join(tempDir, 'uploads');
  const tokenCachePath = path.join(tempDir, 'tokens.json');
  fs.mkdirSync(uploadDir, { recursive: true });

  let backendProc = null;
  let frontendServer = null;
  let baseUrl = externalUrl;
  let frontendUrl = (process.env.E2E_FRONTEND_URL || '').trim();

  const cleanup = () => {
    terminateChildProcess(backendProc);
    if (frontendServer) {
      try {
        frontendServer.close();
      } catch {
        // ignore
      }
      frontendServer = null;
    }
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  };

  process.on('SIGINT', () => {
    cleanup();
    process.exit(130);
  });
  process.on('SIGTERM', () => {
    cleanup();
    process.exit(143);
  });

  try {
    if (!baseUrl) {
      const port = await getFreePort();
      baseUrl = `http://127.0.0.1:${port}`;
      const jarPath = findBuiltBackendJar();

      const backendEnv = {
        ...process.env,
        SPRING_PROFILES_ACTIVE: 'dev',
        PORT: String(port),
        SERVER_PORT: String(port),
        DB_URL: `jdbc:h2:mem:shopkarte2e_${Date.now()};DB_CLOSE_DELAY=-1;DB_CLOSE_ON_EXIT=FALSE;MODE=PostgreSQL`,
        DB_USERNAME: 'sa',
        DB_PASSWORD: '',
        JWT_SECRET: E2E_JWT_SECRET,
        PAYMENT_MOCK_ENABLED: 'true',
        PAYMENT_SANDBOX_KEY: 'rzp_test_e2e_key_9876543210',
        PAYMENT_SANDBOX_SECRET: E2E_SANDBOX_SECRET,
        PAYMENT_WEBHOOK_SECRET: E2E_WEBHOOK_SECRET,
        UPLOAD_DIR: uploadDir,
        CORS_ALLOWED_ORIGINS: 'http://localhost:5173,http://127.0.0.1:5173',
        ORDER_CLEANUP_INTERVAL_MS: '600000',
      };

      const logChunks = [];
      const appendLog = (chunk) => {
        logChunks.push(chunk.toString('utf8'));
        if (logChunks.length > 80) {
          logChunks.shift();
        }
      };

      if (jarPath) {
        console.log(`[E2E] Launching built backend jar on ${baseUrl}: ${path.basename(jarPath)}`);
        backendProc = spawn(
          'java',
          [
            '-jar',
            jarPath,
            `--server.port=${port}`,
            '--spring.profiles.active=dev',
            `--upload.dir=${uploadDir}`,
          ],
          {
            cwd: BACKEND_DIR,
            env: backendEnv,
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
          }
        );
      } else {
        const mvnw = process.platform === 'win32' ? 'mvnw.cmd' : './mvnw';
        console.log(`[E2E] No built jar found in backend/target; launching via ${mvnw} spring-boot:run on ${baseUrl}`);
        backendProc = spawn(
          mvnw,
          [
            '-B',
            'spring-boot:run',
            `-Dspring-boot.run.arguments=--server.port=${port} --spring.profiles.active=dev`,
          ],
          {
            cwd: BACKEND_DIR,
            env: backendEnv,
            shell: process.platform === 'win32',
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
          }
        );
      }

      backendProc.stdout.on('data', appendLog);
      backendProc.stderr.on('data', appendLog);

      await waitForBackendReady(baseUrl, backendProc, () => logChunks.join(''));
      console.log(`[E2E] Backend ready at ${baseUrl}`);
    } else {
      console.log(`[E2E] Targeting external backend at ${baseUrl}`);
    }

    if (!frontendUrl && fs.existsSync(path.join(FRONTEND_DIST_DIR, 'index.html'))) {
      const fePort = await getFreePort();
      frontendServer = await startStaticFrontendServer(FRONTEND_DIST_DIR, fePort);
      frontendUrl = `http://127.0.0.1:${fePort}`;
      console.log(`[E2E] Serving frontend/dist at ${frontendUrl}`);
    }

    const testEnv = {
      ...process.env,
      E2E_BASE_URL: baseUrl,
      E2E_FRONTEND_URL: frontendUrl,
      E2E_JWT_SECRET,
      E2E_SANDBOX_SECRET,
      E2E_WEBHOOK_SECRET,
      SHOPKART_E2E_TOKEN_CACHE: tokenCachePath,
    };

    let overallExit = 0;
    for (const tierFile of TIER_FILES) {
      const name = path.basename(tierFile);
      console.log(`\n======================================================================`);
      console.log(`[E2E] Running ${name}`);
      console.log(`======================================================================`);
      const code = await runNodeTestFile(tierFile, testEnv);
      if (code !== 0) {
        overallExit = code;
        console.error(`[E2E] ${name} exited with code ${code}`);
      }
    }

    if (overallExit === 0) {
      console.log('\n[E2E] ALL TIERS (1–4) PASSED SUCCESSFULLY.');
    } else {
      console.error('\n[E2E] ONE OR MORE TIER SUITES FAILED.');
    }
    cleanup();
    process.exit(overallExit);
  } catch (err) {
    console.error(`[E2E] Fatal runner error: ${err?.stack || err}`);
    cleanup();
    process.exit(1);
  }
}

main();
