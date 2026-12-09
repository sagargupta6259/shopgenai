#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migrateEnvPath = path.join(rootDir, 'apps', 'api', '.env.migrate.local');

function loadEnvFile(filePath) {
  const parsed = {};
  if (!fs.existsSync(filePath)) return parsed;
  for (const rawLine of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    parsed[key] = val;
  }
  return parsed;
}

const args = process.argv.slice(2);
if (args.length === 0) {
  console.error('Usage: node scripts/with-migrate-env.mjs <command> [args...]');
  process.exit(1);
}

const migrateVars = loadEnvFile(migrateEnvPath);
const env = { ...process.env, ...migrateVars };
const res = spawnSync(args[0], args.slice(1), {
  stdio: 'inherit',
  env,
});
process.exit(res.status ?? 1);
