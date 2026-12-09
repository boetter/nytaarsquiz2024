#!/usr/bin/env node
// ============================================================================
// Lokal udviklingsserver — kun Node-indbyggede moduler.
//
//   node tools/dev-server.mjs [--port 8888] [--lag <ms>] [--fail <0..1>] [--quiet]
//
// • Serverer site/ statisk med samme omskrivninger som Netlify
//   (/tv → tv.html, mapper → index.html).
// • /api/* → server/room-logic.mjs med et hukommelseslager (forsvinder ved genstart).
// • --lag 150: hvert API-kald forsinkes 75–225 ms (delt før/efter behandling,
//   så svar kan nå frem i en anden rækkefølge end kaldene blev behandlet).
// • --fail 0.25: en fjerdedel af API-kaldene svarer 503 — halvdelen FØR
//   behandling, halvdelen EFTER (skrivningen er gemt, men svaret "tabes").
// • Lytter på 0.0.0.0, så mobiler på samme wifi kan være med.
// ============================================================================

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { handleApi, createMemoryStore } from '../server/room-logic.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'site');
const API_BODY_MAX = 256 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function statSafe(p) {
  try {
    return fs.statSync(p);
  } catch {
    return null;
  }
}

/** Find filen til en URL-sti, med Netlify-agtige omskrivninger. null = 404. */
function resolveStatic(urlPath) {
  let rel;
  try {
    rel = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (rel.includes('\0')) return null;
  const abs = path.resolve(ROOT, '.' + path.posix.normalize('/' + rel));
  if (abs !== ROOT && !abs.startsWith(ROOT + path.sep)) return null; // path traversal
  const st = statSafe(abs);
  if (st && st.isFile()) return { file: abs, dir: false };
  if (st && st.isDirectory()) {
    const idx = path.join(abs, 'index.html');
    if (statSafe(idx)?.isFile()) return { file: idx, dir: true };
    return null;
  }
  if (!path.extname(abs)) {
    const html = abs.replace(/[\\/]+$/, '') + '.html';
    if (statSafe(html)?.isFile()) return { file: html, dir: false };
  }
  return null;
}

function sendText(res, status, text, headers = {}) {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-cache', ...headers });
  res.end(text);
}

function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendText(res, 405, 'Metoden er ikke tilladt.', { allow: 'GET, HEAD' });
  }
  const found = resolveStatic(url.pathname);
  if (!found) {
    const notFound = path.join(ROOT, '404.html');
    if (statSafe(notFound)?.isFile()) {
      res.writeHead(404, { 'content-type': MIME['.html'], 'cache-control': 'no-cache' });
      return res.end(req.method === 'HEAD' ? undefined : fs.readFileSync(notFound));
    }
    return sendText(res, 404, 'Ikke fundet.');
  }
  // Mappe uden afsluttende skråstreg → omdiriger, så relative stier i index.html virker.
  const file = found.file;
  if (found.dir && !url.pathname.endsWith('/')) {
    res.writeHead(301, { location: url.pathname + '/' + url.search, 'cache-control': 'no-cache' });
    return res.end();
  }
  const st = fs.statSync(file);
  res.writeHead(200, {
    'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'content-length': st.size,
    'cache-control': 'no-cache',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('too large'), { tooLarge: true }));
        req.resume();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function writeWebResponse(res, response) {
  const headers = {};
  response.headers.forEach((v, k) => {
    headers[k] = v;
  });
  const body = Buffer.from(await response.arrayBuffer());
  res.writeHead(response.status, headers);
  res.end(body);
}

function apiError(res, status, error, message) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify({ error, message, now: Date.now() }));
}

/**
 * Start serveren programmatisk. port 0 = tilfældig ledig port. `now` (valgfri) = serverens ur (tests).
 * @returns {Promise<{ url: string, port: number, store: object, close: () => Promise<void> }>}
 */
export function startDevServer({ port = 8888, host = '0.0.0.0', lag = 0, fail = 0, quiet = false, store, now } = {}) {
  const roomStore = store || createMemoryStore();
  const stats = { api: 0, failedBefore: 0, failedAfter: 0 };
  const log = quiet ? () => {} : (...a) => console.log(...a);

  const server = http.createServer(async (req, res) => {
    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      return sendText(res, 400, 'Ugyldig adresse.');
    }
    if (!url.pathname.startsWith('/api/')) {
      try {
        return serveStatic(req, res, url);
      } catch (err) {
        console.error(err);
        return sendText(res, 500, 'Serverfejl.');
      }
    }

    stats.api++;
    const t0 = Date.now();
    const total = lag > 0 ? lag * (0.5 + Math.random()) : 0;
    const before = total * Math.random();
    const failMode = fail > 0 && Math.random() < fail ? (Math.random() < 0.5 ? 'before' : 'after') : null;
    try {
      let raw;
      try {
        raw = await readRaw(req, API_BODY_MAX);
      } catch (err) {
        if (err.tooLarge) return apiError(res, 413, 'too_large', 'Forespørgslen er for stor.');
        throw err;
      }
      if (before) await sleep(before);
      if (failMode === 'before') {
        stats.failedBefore++;
        return apiError(res, 503, 'unavailable', 'Simuleret fejl (--fail).');
      }
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (Array.isArray(v)) v.forEach((x) => headers.append(k, x));
        else if (v !== undefined) headers.set(k, v);
      }
      const request = new Request(new URL(req.url, `http://${req.headers.host || 'localhost'}`), {
        method: req.method,
        headers,
        body: req.method === 'GET' || req.method === 'HEAD' ? undefined : raw,
      });
      const response = await handleApi(request, roomStore, { now, log: (...a) => console.error(...a) });
      if (total - before > 0) await sleep(total - before);
      if (failMode === 'after') {
        stats.failedAfter++;
        return apiError(res, 503, 'unavailable', 'Simuleret fejl efter behandling (--fail).');
      }
      await writeWebResponse(res, response);
      log(`${req.method} ${url.pathname}${url.search} → ${response.status} (${Date.now() - t0} ms)`);
    } catch (err) {
      console.error('dev-server: fejl', err);
      if (!res.headersSent) apiError(res, 500, 'server_error', 'Der skete en fejl på serveren.');
      else res.end();
    }
  });
  server.keepAliveTimeout = 30000;

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const actual = server.address().port;
      const url = `http://localhost:${actual}`;
      resolve({
        url,
        port: actual,
        store: roomStore,
        stats,
        close: () =>
          new Promise((r) => {
            server.close(() => r());
            server.closeAllConnections?.();
          }),
      });
    });
  });
}

function lanAddresses(port) {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) out.push(`http://${a.address}:${port}`);
    }
  }
  return out;
}

function parseArgs(argv) {
  const o = { port: 8888, lag: 0, fail: 0, quiet: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--port') o.port = Number(next());
    else if (a.startsWith('--port=')) o.port = Number(a.slice(7));
    else if (a === '--lag') o.lag = Number(next());
    else if (a.startsWith('--lag=')) o.lag = Number(a.slice(6));
    else if (a === '--fail') o.fail = Number(next());
    else if (a.startsWith('--fail=')) o.fail = Number(a.slice(7));
    else if (a === '--quiet') o.quiet = true;
    else if (a === '--help' || a === '-h') {
      console.log('node tools/dev-server.mjs [--port 8888] [--lag <ms>] [--fail <0..1>] [--quiet]');
      process.exit(0);
    } else {
      console.error(`Ukendt argument: ${a}`);
      process.exit(2);
    }
  }
  if (!Number.isInteger(o.port) || o.port < 0 || o.port > 65535) throw new Error('Ugyldig --port');
  if (!(o.lag >= 0)) throw new Error('Ugyldig --lag');
  if (!(o.fail >= 0 && o.fail <= 1)) throw new Error('--fail skal være mellem 0 og 1');
  return o;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const o = parseArgs(process.argv.slice(2));
  startDevServer(o).then(
    (srv) => {
      console.log(`Nytårsquiz 2026 – dev-server kører`);
      console.log(`  Lokalt:   ${srv.url}/   (TV: ${srv.url}/tv · mobil: ${srv.url}/spil · solo: ${srv.url}/solo)`);
      for (const a of lanAddresses(srv.port)) console.log(`  På wifi:  ${a}/`);
      if (o.lag || o.fail) console.log(`  Simulering: lag ${o.lag} ms, fejl ${Math.round(o.fail * 100)} %`);
      const stop = () => srv.close().then(() => process.exit(0));
      process.on('SIGINT', stop);
      process.on('SIGTERM', stop);
    },
    (err) => {
      console.error(err.code === 'EADDRINUSE' ? `Port ${o.port} er optaget. Prøv --port <andet nummer>.` : err);
      process.exit(1);
    },
  );
}
