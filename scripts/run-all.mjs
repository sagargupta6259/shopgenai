#!/usr/bin/env node
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const mode = process.argv[2] === 'start' ? 'start' : 'dev';
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function isPortBusy(port) {
  return new Promise((resolve) => {
    const tester = net
      .createServer()
      .once('error', (err) => resolve(err.code === 'EADDRINUSE'))
      .once('listening', () => tester.close(() => resolve(false)))
      .listen(port);
  });
}

async function waitForHttpHealth(url, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (res.ok) {
        return await res.json();
      }
    } catch {
      // retry until timeout
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  return null;
}

function readSelectedEnvKeys(filePath, allowedKeys) {
  const out = {};
  if (!fs.existsSync(filePath)) return out;
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = line.slice(0, eqIdx).trim();
      if (!allowedKeys.has(key)) continue;
      let val = line.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (val) out[key] = val;
    }
  } catch {
    // ignore unreadable env file
  }
  return out;
}

async function main() {
  const aiPython = path.join(rootDir, 'apps', 'ai-service', '.venv', 'bin', 'python');
  if (!fs.existsSync(aiPython)) {
    console.error(
      `[ShopGen AI] Missing Python AI virtualenv at "${aiPython}". Create it and install apps/ai-service/requirements.txt first.`,
    );
    process.exit(1);
  }

  const [apiBusy, webBusy, aiBusy] = await Promise.all([
    isPortBusy(4000),
    isPortBusy(3000),
    isPortBusy(8000),
  ]);
  if (apiBusy || webBusy || aiBusy) {
    if (apiBusy) {
      console.error('[ShopGen AI] Port 4000 is already in use. Stop existing API process first (e.g., lsof -ti :4000 | xargs kill).');
    }
    if (webBusy) {
      console.error('[ShopGen AI] Port 3000 is already in use. Stop existing Web process first (e.g., lsof -ti :3000 | xargs kill).');
    }
    if (aiBusy) {
      console.error('[ShopGen AI] Port 8000 is already in use. Stop existing Python AI process first (e.g., lsof -ti :8000 | xargs kill).');
    }
    process.exit(1);
  }

  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const apiScript = mode === 'start' ? 'start' : 'start:dev';
  const webScript = mode === 'start' ? 'start' : 'dev';

  const children = [];
  let shuttingDown = false;

  function launch(label, colorCode, cmd, args, cwd = rootDir, extraEnv = {}) {
    const child = spawn(cmd, args, {
      cwd,
      stdio: ['inherit', 'pipe', 'pipe'],
      env: { ...process.env, ...extraEnv },
    });

    const prefix = `\x1b[${colorCode}m[${label}]\x1b[0m `;
    const forward = (stream, dest) => {
      let buf = '';
      stream.on('data', (chunk) => {
        buf += chunk.toString();
        const lines = buf.split(/\r?\n/);
        buf = lines.pop() ?? '';
        for (const line of lines) {
          dest.write(`${prefix}${line}\n`);
        }
      });
      stream.on('end', () => {
        if (buf) dest.write(`${prefix}${buf}\n`);
      });
    };

    forward(child.stdout, process.stdout);
    forward(child.stderr, process.stderr);

    child.on('error', (err) => {
      console.error(`[ShopGen AI] Failed to start ${label}: ${err.message}`);
    });

    child.on('exit', (code, signal) => {
      if (!shuttingDown) {
        console.error(
          `[ShopGen AI] ${label} exited unexpectedly (code=${code ?? 'null'}, signal=${signal ?? 'none'}). Stopping sibling services...`,
        );
        shuttingDown = true;
        for (const other of children) {
          if (other !== child && !other.killed) {
            other.kill('SIGTERM');
          }
        }
        process.exit(code ?? (signal ? 1 : 0));
      }
    });

    children.push(child);
    return child;
  }

  console.log(`\nStarting ShopGen AI (${mode}) from "${rootDir}"...`);
  console.log('  AI  -> http://localhost:8000/health');
  console.log('  API -> http://localhost:4000/api');
  console.log('  Web -> http://localhost:3000\n');

  const aiEnvKeys = new Set([
    'AI_API_KEY',
    'AI_MODEL',
    'AI_PROVIDER',
    'AI_API_BASE_URL',
    'AI_LLM_TIMEOUT_MS',
  ]);
  const rootEnv = readSelectedEnvKeys(path.join(rootDir, '.env'), aiEnvKeys);
  const apiEnv = readSelectedEnvKeys(path.join(rootDir, 'apps', 'api', '.env'), aiEnvKeys);
  const aiEnv = readSelectedEnvKeys(path.join(rootDir, 'apps', 'ai-service', '.env'), aiEnvKeys);
  const syncedAiEnv = { ...rootEnv, ...apiEnv, ...aiEnv };
  for (const key of aiEnvKeys) {
    if (process.env[key]?.trim()) {
      syncedAiEnv[key] = process.env[key].trim();
    }
  }

  launch(
    'AI',
    '35',
    aiPython,
    ['-m', 'uvicorn', 'main:app', '--host', '127.0.0.1', '--port', '8000'],
    path.join(rootDir, 'apps', 'ai-service'),
    { PYTHONUNBUFFERED: '1', ...syncedAiEnv },
  );
  launch('API', '32', npmCmd, ['--workspace=apps/api', 'run', apiScript]);
  launch('WEB', '36', npmCmd, ['--workspace=apps/web', 'run', webScript]);

  waitForHttpHealth('http://127.0.0.1:8000/health', 20000).then((health) => {
    if (health?.status === 'ok') {
      console.log(
        `[ShopGen AI] Python AI Service healthy (${health.ocrEngine || 'ocr'} ready=${Boolean(health.ocrReady)})`,
      );
    } else if (!shuttingDown) {
      console.warn(
        '[ShopGen AI] Warning: Python AI Service did not pass /health within 20s; check [AI] logs above.',
      );
    }
  });

  const shutdown = (sig) => {
    if (shuttingDown) return;
    shuttingDown = true;
    for (const child of children) {
      if (!child.killed) child.kill(sig);
    }
    setTimeout(() => process.exit(0), 600);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[ShopGen AI] Launcher error:', err);
  process.exit(1);
});
