#!/usr/bin/env node
// ============================================================================
// E2E: storskærmen (/tv) spiller et helt Kvik-spil over nettet med bot-mobiler.
//
//   node tests/e2e/tv-game.mjs                        normal forbindelse
//   node tests/e2e/tv-game.mjs --lag 300 --fail 0.1   langsom og ustabil server
//   (flag: --n 6 · --headed · --verbose · --shots <mappe>)
//
// Starter sin egen udviklingsserver (startDevServer, tilfældig port) og tools/bot-players.mjs.
// Storskærmen åbnes i Chromium 1920×1080; værten trykker Mellemrum for at springe ventetider
// over (intro, rundeintro, afsløring efter facit, stilling, priser) — spørgsmål, afstemning og
// indsats får lov at køre, så botterne kan svare (de svarer hurtigt: --quick, så et spørgsmål
// lukker, når alle er inde, og hele spillet tager omkring fem minutter).
//
// Tjekker: rummet oprettes og QR/kode vises; botterne popper ind i lobbyen; alle ti faser nås;
// podiet vises med "Godt nytår!"; snapshot gemmes i localStorage (nq26.host) og brugte
// spørgsmål (nq26.used); genindlæsning midt i et spørgsmål genoptager samme rum og samme
// spørgsmål uden kort/dialog; taster (A, M, Esc) og værtsbjælken virker; 0 konsolfejl/-advarsler
// (browserens egne "Failed to load resource"-linjer tæller ikke, når serveren simulerer fejl).
// Exit-kode ≠ 0 ved fejl.
// ============================================================================
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { startDevServer } from '../../tools/dev-server.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const args = process.argv.slice(2);
const opt = (name, d) => {
  const i = args.indexOf(name);
  return i === -1 ? d : args[i + 1];
};
const LAG = Number(opt('--lag', 0));
const FAIL = Number(opt('--fail', 0));
const N = Number(opt('--n', 6));
const VERBOSE = args.includes('--verbose');
const HEADED = args.includes('--headed');
const SHOTS = opt('--shots', '');
const PHASES = ['lobby', 'intro', 'vote', 'round', 'ask', 'reveal', 'scores', 'wager', 'awards', 'podium'];
const SKIP = { intro: 1500, round: 1500, reveal: 9000, scores: 2500, awards: 2500 };
const LIMIT_MS = 12 * 60 * 1000;

const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)} s]`, ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = [];
const fail = (msg) => {
  problems.push(msg);
  log('FEJL: ' + msg);
};

const server = await startDevServer({ port: 0, host: '127.0.0.1', lag: LAG, fail: FAIL, quiet: true });
const BASE = `http://127.0.0.1:${server.port}`;
log(`server ${BASE} · lag ${LAG} ms · fejl ${Math.round(FAIL * 100)} %`);

const browser = await chromium.launch({ headless: !HEADED });
const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const consoleBad = [];
page.on('console', (m) => {
  const type = m.type();
  if (type !== 'error' && type !== 'warning') return;
  const text = m.text();
  if (/Failed to load resource/.test(text) && (FAIL > 0 || LAG > 0)) return;
  consoleBad.push(`${type}: ${text}`);
  log(`konsol ${type}: ${text}`);
});
page.on('pageerror', (e) => {
  consoleBad.push('pageerror: ' + e.message);
  log('pageerror: ' + e.message);
});

let bots = null;
let exitCode = 0;
const shot = async (name) => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `game-${name}.png`) });
};
const scene = () => page.evaluate(() => {
  const el = document.querySelector('.tv-scene.is-current');
  return el ? el.getAttribute('data-scene') : null;
});
const saved = () => page.evaluate(() => {
  try {
    return { host: JSON.parse(localStorage.getItem('nq26.host') || 'null'), used: JSON.parse(localStorage.getItem('nq26.used') || 'null') };
  } catch (e) {
    return { host: null, used: null };
  }
});
async function waitFor(fn, ms, what) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('Timeout: ' + what);
    await sleep(200);
  }
}

try {
  await page.goto(BASE + '/tv', { waitUntil: 'domcontentloaded' });
  // 1) Lobbyen: rum oprettet, kode på skærmen
  await waitFor(async () => {
    const s = await scene();
    return s && s.indexOf(':lobby:') !== -1;
  }, 30000, 'lobbyen vises');
  const code = await waitFor(() => page.evaluate(() => {
    const t = Array.from(document.querySelectorAll('.tv-tile')).map((e) => e.textContent.trim().charAt(0)).join('');
    return t.length === 4 ? t : null;
  }), 10000, 'rumkoden vises');
  log('rum ' + code);
  if (!(await page.$('.tv-ticket svg, .tv-qr svg'))) fail('QR-koden mangler i lobbyen');
  if (await page.evaluate(() => document.body.textContent.indexOf('&h=') !== -1 || /[?&]h=/.test(document.body.innerHTML))) {
    fail('hostKey står fremme i lobbyen');
  }

  // 2) Botterne kommer ind
  bots = spawn(process.execPath, [path.join(ROOT, 'tools/bot-players.mjs'), '--code', code, '--base', BASE, '--n', String(N), '--fx', '--quick', '--quiet', '--seed', '7'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let botsOut = '';
  bots.stdout.on('data', (d) => { botsOut += d; if (VERBOSE) process.stdout.write('[bot] ' + d); });
  bots.stderr.on('data', (d) => { botsOut += d; process.stdout.write('[bot!] ' + d); });
  const botsDone = new Promise((r) => bots.on('exit', (c) => r(c)));
  await waitFor(() => page.evaluate((n) => document.querySelectorAll('.tv-place').length >= n, N), 40000, `${N} bordkort i lobbyen`);
  log(`${N} spillere i lobbyen`);
  await shot('lobby');

  // 3) Taster og værtsbjælke
  await page.mouse.move(400, 400);
  await page.mouse.move(600, 500);
  await waitFor(() => page.evaluate(() => !!document.querySelector('.tv-hostbar.is-on')), 3000, 'værtsbjælken vises ved musebevægelse');
  await sleep(3600);
  if (await page.evaluate(() => !!document.querySelector('.tv-hostbar.is-on'))) fail('værtsbjælken skjules ikke efter 3 s');
  const mutedBefore = await page.evaluate(() => document.querySelector('.tv-ghost') && document.querySelector('.tv-ghost').textContent);
  await page.keyboard.press('m');
  await sleep(150);
  const mutedAfter = await page.evaluate(() => document.querySelector('.tv-ghost') && document.querySelector('.tv-ghost').textContent);
  if (mutedBefore === mutedAfter) fail('M skifter ikke lyden');
  await page.keyboard.press('m');
  await page.click('.tv-catsbtn');
  await waitFor(() => page.$('.tv-dlg'), 2000, 'kategori-dialog åbner');
  await page.keyboard.press('Escape');
  await waitFor(async () => !(await page.$('.tv-dlg')), 2000, 'Esc lukker dialogen');

  // 4) Start showet og spil igennem
  await page.keyboard.press('Space');
  const seen = new Set(['lobby']);
  let lastKey = null;
  let since = Date.now();
  let lastSkip = 0;
  let asks = 0;
  let reloaded = false;
  let autoTested = false;
  while (Date.now() - t0 < LIMIT_MS) {
    const k = await scene();
    if (!k) {
      await sleep(200);
      continue;
    }
    const phase = k.split(':')[1];
    if (k !== lastKey) {
      lastKey = k;
      since = Date.now();
      if (!seen.has(phase)) {
        seen.add(phase);
        log('fase: ' + phase);
        await shot(phase);
      }
      if (phase === 'ask') asks += 1;
    }
    if (phase === 'podium') break;
    const el = Date.now() - since;

    // Genindlæs midt i det andet spørgsmål
    if (phase === 'ask' && asks === 2 && !reloaded && el > 5500) {
      reloaded = true;
      const before = await saved();
      if (!before.host || before.host.code !== code || !before.host.snap) fail('snapshot ikke gemt før genindlæsning');
      const qBefore = before.host && before.host.snap && before.host.snap.step;
      log('genindlæser midt i spørgsmålet …');
      await page.reload({ waitUntil: 'domcontentloaded' });
      const k2 = await waitFor(scene, 20000, 'scenen efter genindlæsning');
      const phase2 = k2.split(':')[1];
      if (await page.$('.tv-boot-card')) fail('genindlæsning viste startkort i stedet for at fortsætte');
      if (phase2 !== 'ask' && phase2 !== 'reveal') fail(`efter genindlæsning: forventede spørgsmål/afsløring, fik ${phase2}`);
      const after = await saved();
      if (!after.host || after.host.code !== code) fail('genindlæsning skiftede rum');
      if (Number(k2.split(':')[2]) !== Number(qBefore)) fail(`genindlæsning sprang fra step ${qBefore} til ${k2.split(':')[2]}`);
      log(`genoptaget: ${k2}`);
      lastKey = k2;
      since = Date.now();
      continue;
    }

    // A (auto) slås fra og til én gang under en stilling
    if (phase === 'scores' && !autoTested && el > 600) {
      autoTested = true;
      await page.keyboard.press('a');
      await waitFor(() => page.evaluate(() => /Tryk Mellemrum/.test(document.body.textContent)), 4000, 'Auto fra viser "Tryk Mellemrum"');
      await page.keyboard.press('a');
      log('auto fra/til ok');
    }

    if (SKIP[phase] !== undefined && el > SKIP[phase] && Date.now() - lastSkip > 1500) {
      lastSkip = Date.now();
      await page.keyboard.press('Space');
    }
    // Stilhed i en fase, der burde være slut (fx tabt kald) → hjælp den videre
    if (el > 60000 && Date.now() - lastSkip > 5000) {
      lastSkip = Date.now();
      log(`hænger i ${k} — trykker Mellemrum`);
      await page.keyboard.press('Space');
    }
    await sleep(250);
  }

  // 5) Podiet
  if (!seen.has('podium')) fail('podiet blev aldrig nået');
  else {
    await waitFor(() => page.evaluate(() => /Godt nytår/.test(document.body.textContent)), 30000, '"Godt nytår!" på podiet');
    await shot('podium-end');
    log('podiet: Godt nytår!');
  }
  for (const p of PHASES) if (!seen.has(p)) fail('fasen blev ikke vist: ' + p);
  const fin = await saved();
  if (!fin.host || !fin.host.snap || fin.host.snap.phase !== 'podium') fail('snapshot ved podiet ikke gemt');
  if (!Array.isArray(fin.used) || !fin.used.length) fail('brugte spørgsmål (nq26.used) ikke gemt');
  else log(`gemt: snapshot (${fin.host && fin.host.snap && fin.host.snap.phase}) + ${fin.used.length} brugte spørgsmål`);

  // 6) Botterne slutter selv efter podiet; tabte svar = kode 1
  const botCode = await Promise.race([botsDone, sleep(25000).then(() => 'timeout')]);
  if (botCode === 'timeout') log('botterne kører stadig — stoppes');
  else if (botCode !== 0) fail(`bot-players sluttede med kode ${botCode}: ${botsOut.split('\n').filter((l) => /TABT|fejl/i.test(l)).slice(0, 3).join(' | ')}`);
} catch (e) {
  fail(e && e.message ? e.message : String(e));
  await shot('fejl').catch(() => {});
} finally {
  if (bots && bots.exitCode === null) bots.kill();
  await browser.close();
  await server.close();
}

if (consoleBad.length) fail(`${consoleBad.length} konsolfejl/-advarsler`);
if (problems.length) {
  console.log(`\nFEJLEDE (${problems.length}):\n - ` + problems.join('\n - '));
  exitCode = 1;
} else {
  console.log(`\nOK: helt spil på ${((Date.now() - t0) / 1000).toFixed(0)} s · ${N} botter · lag ${LAG} ms · fejl ${Math.round(FAIL * 100)} %`);
}
process.exit(exitCode);
