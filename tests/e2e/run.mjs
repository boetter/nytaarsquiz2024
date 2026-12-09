#!/usr/bin/env node
// ============================================================================
// Kører alle gennemspilninger i tests/e2e/ mod én frisk udviklingsserver.
//
//   node tests/e2e/run.mjs              alle
//   node tests/e2e/run.mjs mech tv      kun filer, hvis navn indeholder "mech" eller "tv"
//   node tests/e2e/run.mjs --list       vis blot, hvad der ville blive kørt
//
// Hver gennemspilning er et selvstændigt script, der læser serverens adresse
// fra BASE_URL og slutter med kode ≠ 0 ved fejl. Kræver Playwright med Chromium.
// ============================================================================

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const TIMEOUT_MS = Number(process.env.E2E_TIMEOUT_MS) || 15 * 60 * 1000;

const args = process.argv.slice(2);
const listOnly = args.includes('--list');
const filters = args.filter((a) => !a.startsWith('--'));

const scripts = fs
  .readdirSync(HERE)
  .filter((f) => f.endsWith('.mjs') && f !== 'run.mjs' && !f.startsWith('_'))
  .filter((f) => filters.length === 0 || filters.some((x) => f.includes(x)))
  .sort();

if (scripts.length === 0) {
  console.error('Ingen gennemspilninger matcher: ' + filters.join(' '));
  process.exit(1);
}
if (listOnly) {
  console.log(scripts.join('\n'));
  process.exit(0);
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function waitForServer(base, ms = 10000) {
  const until = Date.now() + ms;
  for (;;) {
    try {
      const res = await fetch(base + '/', { signal: AbortSignal.timeout(1500) });
      if (res.ok) return;
    } catch {
      // ikke klar endnu
    }
    if (Date.now() > until) throw new Error('Udviklingsserveren svarede ikke på ' + base);
    await new Promise((r) => setTimeout(r, 150));
  }
}

function runScript(file, env) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(process.execPath, [path.join(HERE, file)], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const keep = (chunk) => {
      out += chunk;
      if (out.length > 200000) out = out.slice(-100000);
    };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    const timer = setTimeout(() => {
      out += `\n[run.mjs] stoppet efter ${Math.round(TIMEOUT_MS / 1000)} s`;
      child.kill('SIGKILL');
    }, TIMEOUT_MS);
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ file, code: code === null ? 1 : code, ms: Date.now() - started, out });
    });
  });
}

const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(ROOT, 'tools', 'dev-server.mjs'), '--port', String(port), '--quiet'], {
  cwd: ROOT,
  stdio: 'ignore',
});
const stopServer = () => {
  if (!server.killed) server.kill();
};
process.on('exit', stopServer);
process.on('SIGINT', () => process.exit(130));

let failed = 0;
try {
  await waitForServer(base);
  console.log(`Udviklingsserver på ${base} – ${scripts.length} gennemspilninger\n`);
  for (const file of scripts) {
    const res = await runScript(file, { ...process.env, BASE_URL: base });
    const secs = (res.ms / 1000).toFixed(1).replace('.', ',');
    if (res.code === 0) {
      console.log(`✓ ${file}  (${secs} s)`);
    } else {
      failed += 1;
      console.log(`✗ ${file}  (${secs} s, kode ${res.code})`);
      console.log(res.out.trimEnd().split('\n').slice(-40).map((l) => '    ' + l).join('\n'));
    }
  }
} catch (err) {
  failed += 1;
  console.error(String((err && err.message) || err));
} finally {
  stopServer();
}

console.log(failed ? `\n${failed} af ${scripts.length} fejlede` : `\nAlle ${scripts.length} gennemspilninger bestod`);
process.exit(failed ? 1 : 0);
