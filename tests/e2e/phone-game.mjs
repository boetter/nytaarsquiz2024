#!/usr/bin/env node
// ============================================================================
// E2E: et helt Kvik-spil over nettet med tre Playwright-mobiler (/spil).
//
//   node tests/e2e/phone-game.mjs                       normal forbindelse
//   node tests/e2e/phone-game.mjs --lag 400 --fail 0.15 langsom og ustabil server
//   (flag: --length kvik|klassisk · --headed · --verbose)
//
// Starter sin egen udviklingsserver (startDevServer, med lag/fejl) og en vært uden
// browser i samme proces (rigtig motor + createHostLink, som tools/bot-host.mjs).
// Værten skynder på faserne med "next" (intro, afstemning, runde, afsløring, stilling),
// så spillet tager ca. 3–5 minutter; spørgsmålene lukker af sig selv, når alle har svaret.
//
// Mobilerne (hasTouch, isMobile, 390×844) kommer ind via UI'et:
//   A  /spil?k=KODE&h=hostKey   → fjernbetjening: trykker "Start showet"
//   B  /spil                    → taster rumkoden i de fire felter
//   C  /spil?k=KODE             → koden er forudfyldt
// og spiller med rigtige tryk: stemmer, A sætter joker i runde 1, svarer på hver svarform
// (knap-/tastatur-alternativer, hvor gestus er svære; bogstavbomben løses), sætter
// "Halvdelen" i finalen og låser.
//
// Tjekker: hostKey fjernes fra adresselinjen; fjernbetjeningen starter showet; jokeren når
// værten; ingen låste svar går tabt (hvert låst svar står i værtens resultater); alle ser
// "Kig op!" og derefter deres eget resultat; B genindlæser midt i et spørgsmål og ser sit
// låste svar; C er offline i 10 s (banner vises og forsvinder, C kommer med igen); indsatsen
// låses; slutskærmen vises; point på mobilen = point hos værten; 0 konsolfejl/-advarsler
// (bortset fra browserens egne "Failed to load resource"-linjer, når testen selv afbryder
// nettet eller serveren simulerer fejl).
// Slutter med kode ≠ 0 ved fejl.
// ============================================================================

import { createRequire } from 'node:module';
import net from 'node:net';
import { startDevServer } from '../../tools/dev-server.mjs';
import { createApi, createClock, createHostLink } from '../../site/js/net/api.js';
import { createEngine } from '../../site/js/game/engine.js';
import { MECHANICS, revealMs } from '../../site/js/mechanics/index.js';
import { QUESTIONS, BANK_ID, questionById } from '../../site/js/game/bank.js';
import { CATEGORIES } from '../../site/data/categories.js';
import { normalizeLetters } from '../../site/js/game/judge.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

// --- argumenter -------------------------------------------------------------
const opt = { lag: 0, fail: 0, length: 'kvik', headed: false, verbose: false };
for (let i = 2; i < process.argv.length; i += 1) {
  const a = process.argv[i];
  if (a === '--lag') opt.lag = Number(process.argv[++i]);
  else if (a === '--fail') opt.fail = Number(process.argv[++i]);
  else if (a === '--length') opt.length = process.argv[++i];
  else if (a === '--headed') opt.headed = true;
  else if (a === '--verbose') opt.verbose = true;
}
const NETWORK_NOISE = opt.fail > 0; // serveren svarer med fejl → browseren logger "Failed to load resource"

let failures = 0;
const t0 = Date.now();
const stamp = () => `[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}]`;
const fail = (msg) => {
  failures += 1;
  console.log(`${stamp()} ✗ ${msg}`);
};
const ok = (msg) => console.log(`${stamp()} ✓ ${msg}`);
const log = (msg) => console.log(`${stamp()}   ${msg}`);
const vlog = (msg) => opt.verbose && log(msg);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

// --- server + vært ----------------------------------------------------------
const port = await freePort();
const server = await startDevServer({ port, host: '127.0.0.1', lag: opt.lag, fail: opt.fail, quiet: true });
const BASE = `http://127.0.0.1:${port}`;
log(`server ${BASE} · lag ${opt.lag} ms · fejl ${Math.round(opt.fail * 100)} %`);

const clock = createClock();
const api = createApi({ base: BASE, clock });
try {
  await clock.sync(api, 5);
} catch (e) {
  /* createRoom fejler så tydeligt */
}
let room = null;
for (let i = 0; i < 20 && !room; i += 1) {
  try {
    room = await api.createRoom();
  } catch (e) {
    await sleep(300);
  }
}
if (!room) {
  console.error('Kunne ikke oprette et rum.');
  await server.close();
  process.exit(1);
}
const { code, hostKey } = room;
log(`rum ${code}`);

const engine = createEngine({
  mechanics: MECHANICS,
  questions: QUESTIONS,
  categories: CATEGORIES,
  bankId: BANK_ID,
  now: () => clock.now(),
  mode: 'fest',
  code,
  hostKey,
  used: [],
});
engine.command('length', opt.length);

const link = createHostLink({
  code,
  hostKey,
  api,
  clock,
  onPlayers(changed, gone, meta) {
    engine.sync(changed, { gone, polledAt: meta.sentAt });
  },
  interval: () => {
    const p = engine.public();
    return p.phase === 'lobby' ? 800 : 400;
  },
});
engine.subscribe(() => link.publish(engine.public()));
link.publish(engine.public());

// Værtens styring: skynd på faserne, men hold igen, mens testen gør noget særligt.
const hold = { scores: false, ask: null };
const votesTapped = {}; // step → antal mobiler, der har trykket en stemme
const reveals = []; // { step, type, results }
const jokerSeen = new Set();
let phaseKey = '';
let phaseSince = Date.now();
let lastStep = -1;
const kicked = {};
const pidByName = () => {
  const m = {};
  engine.public().players.forEach((p) => {
    m[p.name] = p.pid;
  });
  return m;
};

const hostTicker = setInterval(() => {
  engine.tick();
  engine.drain();
  const p = engine.public();
  const v = engine.view();
  if (v.pollAfter && clock.now() >= v.pollAfter && !kicked[p.step]) {
    kicked[p.step] = true;
    link.kick();
  }
  const key = `${p.phase}|${p.step}|${p.vote && p.vote.winner}|${p.awardNo}`;
  if (key !== phaseKey) {
    phaseKey = key;
    phaseSince = Date.now();
    vlog(`vært: ${key}`);
    if (p.phase === 'reveal' && p.step !== lastStep) {
      lastStep = p.step;
      const q = questionById(p.reveal.id || (p.ask && p.ask.id));
      reveals.push({ step: p.reveal.step, type: q ? q.type : '?', results: JSON.parse(JSON.stringify(p.reveal.results)), q });
    }
  }
  if (p.phase === 'ask' && p.round && p.round.jokers) p.round.jokers.forEach((pid) => jokerSeen.add(pid));
  const age = Date.now() - phaseSince;
  const nPlayers = p.players.length;
  switch (p.phase) {
    case 'intro':
      if (age > 2500) engine.command('next');
      break;
    case 'vote': {
      if (p.vote.winner) {
        if (age > 2500) engine.command('next');
      } else {
        // stemmerne er hemmelige, til afstemningen er afgjort: tæl mobilernes tryk
        const n = votesTapped[p.step] || 0;
        if (n >= nPlayers && age > 2500) engine.command('next');
      }
      break;
    }
    case 'round':
      if (age > (p.round.no === 1 ? 6000 : 3500)) engine.command('next');
      break;
    case 'reveal': {
      const q = reveals.length ? reveals[reveals.length - 1].q : null;
      if (q && age > revealMs(q) + 3000) engine.command('next');
      break;
    }
    case 'scores':
      if (!hold.scores && age > 3500) engine.command('next');
      break;
    case 'awards':
      if (age > 1800) engine.command('next');
      break;
    default:
      break;
  }
}, 200);

// --- mobilerne ---------------------------------------------------------------
const browser = await chromium.launch({ headless: !opt.headed });
const consoleErrors = [];

async function makePhone(id, name, avatarIndex) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    hasTouch: true,
    isMobile: true,
    locale: 'da-DK',
  });
  const page = await ctx.newPage();
  const ph = { id, name, avatarIndex, ctx, page, pid: null, offline: false, locks: [], looks: 0, mines: 0, seen: new Set(), done: false };
  page.on('console', (msg) => {
    const t = msg.type();
    if (t !== 'error' && t !== 'warning') return;
    const text = msg.text();
    if (/Failed to load resource/.test(text) && (NETWORK_NOISE || ph.offline || ph.offlineGrace)) return;
    consoleErrors.push(`${id}: ${t}: ${text}`);
  });
  page.on('pageerror', (e) => consoleErrors.push(`${id}: pageerror: ${e.message}`));
  return ph;
}

const A = await makePhone('A', 'Anna', 3);
const B = await makePhone('B', 'Bo', 7);
const C = await makePhone('C', 'Cille', 12);
const phones = [A, B, C];

async function joinVia(ph, url, typeCode) {
  const { page } = ph;
  await page.goto(BASE + url);
  await page.waitForSelector('.ph-join-go', { timeout: 15000 });
  if (typeCode) {
    await page.locator('.ph-code-input').tap();
    await page.keyboard.type(code.toLowerCase(), { delay: 60 }); // små bogstaver → auto-versaler
  }
  const codeVal = await page.locator('.ph-code-input').inputValue();
  if (codeVal !== code) fail(`${ph.id}: rumkoden står som "${codeVal}" (ventede ${code})`);
  await page.locator('.ph-input').tap();
  await page.locator('.ph-input').fill('');
  await page.keyboard.type(ph.name, { delay: 30 });
  await page.locator('.ph-avatars .ph-av').nth(ph.avatarIndex).tap();
  await page.locator('.ph-join-go').tap();
  await page.waitForSelector('.ph--lobby', { timeout: 20000 });
}

await joinVia(A, `/spil?k=${code}&h=${hostKey}`, false);
const aUrl = A.page.url();
if (/[?&]h=/.test(aUrl)) fail(`hostKey står stadig i adresselinjen: ${aUrl}`);
else ok(`A kom ind med fjernbetjening; hostKey fjernet fra adressen (${aUrl.replace(BASE, '')})`);
await joinVia(B, '/spil', true);
ok('B kom ind ved at taste rumkoden');
await joinVia(C, `/spil?k=${code}`, false);
ok('C kom ind med forudfyldt kode');

// vent til værten kender alle tre
for (let i = 0; i < 100 && engine.public().players.length < 3; i += 1) await sleep(200);
const pids = pidByName();
phones.forEach((ph) => {
  ph.pid = pids[ph.name];
});
if (phones.some((ph) => !ph.pid)) fail(`værten kender ikke alle tre: ${JSON.stringify(pids)}`);
else ok(`værten kender alle tre (${phones.map((ph) => ph.pid).join(', ')})`);

// B og C skal ikke have fjernbetjening; A skal
if (await B.page.$('.ph-host-btn')) fail('B har fjernbetjening uden hostKey');
// legetøj i lobbyen: tryk på raketten og skål
{
  const before = engine.public();
  await B.page.locator('.ph-toy-pad').tap().catch(() => {});
  await C.page.locator('.ph-lobby-cheer').tap().catch(() => {});
  await sleep(2500);
  vlog(`lobby-fx sendt (${before.phase})`);
}

// --- fjernbetjeningen starter showet --------------------------------------------
await A.page.waitForSelector('.ph-host-btn', { timeout: 10000 });
await A.page.locator('.ph-host-btn', { hasText: 'Start showet' }).tap();
{
  let started = false;
  for (let i = 0; i < 60 && !started; i += 1) {
    started = engine.public().phase !== 'lobby';
    if (!started) await sleep(200);
  }
  if (started) ok('fjernbetjeningen ("Start showet" på A) startede showet');
  else fail('"Start showet" på A startede ikke showet');
}

// --- svar-abe ----------------------------------------------------------------
const rnd = (n) => Math.floor(Math.random() * n);
async function tapRandom(page, sel) {
  const els = await page.$$(sel);
  const live = [];
  for (const el of els) {
    if ((await el.isVisible()) && (await el.isEnabled())) live.push(el);
  }
  if (!live.length) return false;
  await live[rnd(live.length)].tap();
  return true;
}

async function isLocked(page) {
  return !!(await page.$('.k-pa.is-locked'));
}

/** Svarer med rigtige tryk på det aktuelle spørgsmål. Returnerer true, når svaret er låst. */
async function answer(ph, type, q) {
  const { page } = ph;
  for (let k = 0; k < 60; k += 1) {
    if (await isLocked(page)) return true;
    if (!(await page.$('.k-pa-input'))) return false;
    const foot = await page.$('.k-pa-foot button:not([disabled])');
    if (foot && k > 0) {
      await foot.tap();
      await page.waitForTimeout(250);
      continue;
    }
    switch (type) {
      case 'mc':
        await tapRandom(page, '.k-pa-input button');
        break;
      case 'swipe':
        await tapRandom(page, '.m-swipe-btn');
        await page.waitForTimeout(350);
        break;
      case 'slider':
        await tapRandom(page, '.m-slider-btn');
        break;
      case 'order':
        await tapRandom(page, '.m-order-btn');
        break;
      case 'wheel':
        await page.focus('.m-wheel-touch');
        for (let i = 0; i <= rnd(5); i += 1) await page.keyboard.press('ArrowRight');
        break;
      case 'map':
        await page.focus('.m-map-in [tabindex="0"]');
        for (let i = 0; i <= rnd(4); i += 1) await page.keyboard.press(i % 2 ? 'ArrowDown' : 'ArrowRight');
        break;
      case 'pairs': {
        const perm = [0, 1, 2, 3].sort(() => Math.random() - 0.5);
        for (let i = 0; i < 4; i += 1) {
          // force: brikkerne i den anden side pulserer ("is-goal"), så de bliver aldrig "stabile"
          await page.locator(`.m-pairs-tile.is-left[data-pos="${i}"]`).tap({ force: true });
          await page.waitForTimeout(80);
          await page.locator(`.m-pairs-tile.is-right[data-pos="${perm[i]}"]`).tap({ force: true });
          await page.waitForTimeout(120);
        }
        break;
      }
      case 'letters': {
        const word = normalizeLetters(q.answer);
        for (const ch of word) {
          const brick = page.locator(`.m-letters-brick:not(.is-placed)[aria-label="Bogstavet ${ch}"]:not([disabled])`).first();
          await brick.waitFor({ timeout: 5000 });
          await brick.tap();
          await page.waitForTimeout(60);
        }
        break;
      }
      case 'pop': {
        const box = await page.locator('.m-pop-in').boundingBox();
        for (let i = 0; i < 40 && !(await page.$('.m-pop-in.is-popped')); i += 1) {
          await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height * 0.4);
          await page.waitForTimeout(90);
        }
        await page.waitForSelector('.m-pop-in .m-pop-strip', { timeout: 4000 });
        await page.waitForTimeout(400);
        await tapRandom(page, '.m-pop-in .m-pop-strip');
        break;
      }
      default:
        await tapRandom(page, '.k-pa-input button');
        break;
    }
    await page.waitForTimeout(200);
  }
  return isLocked(page);
}

// --- særlige prøver ----------------------------------------------------------
let reloadStep = null; // step, hvor B genindlæser
let reloadDone = false;
let offlineDone = false;

async function reloadTest(ph, step) {
  log(`B genindlæser midt i spørgsmål (step ${step}) …`);
  await ph.page.reload();
  try {
    await ph.page.waitForSelector('.k-pa.is-locked, .ph--reveal', { timeout: 10000 });
    const p = engine.public();
    if (await ph.page.$('.k-pa.is-locked')) ok(`B: efter genindlæsning står svaret stadig som låst (step ${step})`);
    else if (p.phase !== 'ask' || p.step !== step) log(`B: spørgsmålet nåede at lukke under genindlæsningen (fase ${p.phase})`);
    else fail('B: efter genindlæsning er svaret ikke låst');
  } catch (e) {
    fail(`B: genindlæsning – ${e.message.split('\n')[0]}`);
  }
  reloadDone = true;
}

async function offlineTest(ph) {
  log('C går offline i 10 s (stillingen holdes) …');
  hold.scores = true;
  ph.offline = true;
  await ph.ctx.setOffline(true);
  const off0 = Date.now();
  let banner = false;
  while (Date.now() - off0 < 10000) {
    await sleep(200);
    if (!banner && (await ph.page.$('.ph-banner'))) {
      banner = true;
      log(`C: banner efter ${((Date.now() - off0) / 1000).toFixed(1)} s offline`);
    }
  }
  if (banner) ok('C: banneret "Forbindelsen driller" vises, mens nettet er væk');
  else fail('C: intet banner efter 10 s offline');
  await ph.ctx.setOffline(false);
  ph.offline = false;
  ph.offlineGrace = true;
  let gone = false;
  for (let i = 0; i < 60; i += 1) {
    await sleep(250);
    if (!(await ph.page.$('.ph-banner'))) {
      gone = true;
      break;
    }
  }
  if (gone) ok('C: banneret forsvinder igen, når nettet er tilbage');
  else fail('C: banneret står stadig 15 s efter, at nettet er tilbage');
  setTimeout(() => {
    ph.offlineGrace = false;
  }, 4000);
  hold.scores = false;
  offlineDone = true;
}

// --- hver mobils løkke -------------------------------------------------------
async function phaseOf(page) {
  try {
    return await page.evaluate(() => {
      const r = document.querySelector('.ph');
      if (!r) return null;
      const m = /\bph--([a-z]+)/.exec(r.className);
      return m ? m[1] : null;
    });
  } catch (e) {
    return null; // under genindlæsning
  }
}

async function play(ph) {
  const { page } = ph;
  let votedFor = -1;
  let answeredStep = -1;
  let wagered = false;
  let joker = false;
  let lastPhase = '';
  while (!ph.done) {
    if (ph.busy) {
      await sleep(200);
      continue;
    }
    const phase = await phaseOf(page);
    const p = engine.public();
    if (phase && phase !== lastPhase) {
      vlog(`${ph.id}: ${phase}`);
      lastPhase = phase;
    }
    if (phase) ph.seen.add(phase);
    try {
      if (phase === 'vote' && p.phase === 'vote' && !p.vote.winner && votedFor !== p.step) {
        if (await tapRandom(page, '.ph-vcard')) {
          votedFor = p.step;
          votesTapped[p.step] = (votesTapped[p.step] || 0) + 1;
        }
      } else if (phase === 'round' && ph.id === 'A' && !joker && p.round && p.round.no === 1) {
        const btn = await page.$('.ph-joker:not([disabled])');
        if (btn) {
          await btn.tap();
          joker = true;
          await page.waitForSelector('.ph-joker.is-on', { timeout: 3000 });
          ok('A satte sin joker i runde 1');
        }
      } else if (phase === 'ask' && p.phase === 'ask' && p.step !== answeredStep && (await page.$('.k-pa-input'))) {
        const step = p.step;
        const q = questionById(p.ask.id);
        // C venter med at svare, mens B genindlæser (så spørgsmålet ikke lukker for tidligt)
        if (ph.id === 'C' && reloadStep === step && !reloadDone) {
          await sleep(200);
          continue;
        }
        const locked = await answer(ph, q.type, q);
        answeredStep = step;
        if (locked) {
          ph.locks.push({ step, type: q.type });
          vlog(`${ph.id}: låste ${q.type} (step ${step})`);
          if (ph.id === 'B' && reloadStep === null && p.round && p.round.no === 2) {
            reloadStep = step;
            ph.busy = true;
            await reloadTest(ph, step);
            ph.busy = false;
          }
        } else if (engine.public().phase === 'ask' && engine.public().step === step) {
          fail(`${ph.id}: kunne ikke låse et svar på ${q.type} (${q.id})`);
        }
      } else if (phase === 'reveal') {
        if (await page.$('.ph-look-title')) {
          if (ph.lookStep !== p.step) {
            ph.lookStep = p.step;
            ph.looks += 1;
          }
        } else if (await page.$('.k-pm')) {
          if (ph.mineStep !== p.step) {
            ph.mineStep = p.step;
            ph.mines += 1;
          }
        }
      } else if (phase === 'scores' && ph.id === 'C' && !offlineDone && !ph.offline) {
        ph.busy = true;
        offlineTest(ph).then(() => {
          ph.busy = false;
        });
      } else if (phase === 'wager' && !wagered && (await page.$('.ph-chipbtn'))) {
        await page.locator('.ph-chipbtn', { hasText: 'Halvdelen' }).tap();
        await page.waitForTimeout(200);
        await page.locator('button', { hasText: 'Lås indsatsen' }).tap();
        await page.waitForSelector('.ph-wager-done', { timeout: 5000 });
        wagered = true;
        ok(`${ph.id}: indsatsen er låst`);
      } else if (phase === 'podium' && (await page.$('.ph-final'))) {
        ph.done = true;
        break;
      }
    } catch (e) {
      vlog(`${ph.id}: ${e.message.split('\n')[0]}`);
    }
    await sleep(150);
  }
}

const deadline = setTimeout(() => {
  fail('spillet blev ikke færdigt inden for 12 minutter');
  phones.forEach((ph) => {
    ph.done = true;
  });
}, 12 * 60 * 1000);

await Promise.all(phones.map(play));
clearTimeout(deadline);
// lad mobilerne nå at hente den endelige stilling
await sleep(3500);

// --- tjek --------------------------------------------------------------------
const final = engine.public();
if (final.phase !== 'podium') fail(`værten er i fasen ${final.phase}, ikke podium`);
log(`spillet sluttede: ${final.players.map((x) => `${x.rank}. ${x.name} ${x.score}`).join(' · ')}`);
log(`spørgsmål: ${reveals.map((r) => r.type).join(', ')}`);

// låste svar står hos værten
let lost = 0;
let lockedTotal = 0;
for (const ph of phones) {
  for (const l of ph.locks) {
    lockedTotal += 1;
    const r = reveals.find((x) => x.step === l.step);
    if (!r) {
      lost += 1;
      fail(`${ph.id}: ingen afsløring for step ${l.step}`);
    } else if (!r.results[ph.pid] || r.results[ph.pid].value === null || r.results[ph.pid].value === undefined) {
      lost += 1;
      fail(`${ph.id}: låst svar på ${l.type} (step ${l.step}) nåede ikke værten`);
    }
  }
}
if (!lost) ok(`alle ${lockedTotal} låste svar nåede værten`);

// svarede alle på alle spørgsmål?
const types = new Set(reveals.map((r) => r.type));
for (const ph of phones) {
  const missing = reveals.filter((r) => !ph.locks.some((l) => l.step === r.step));
  if (missing.length) fail(`${ph.id}: låste ikke svar på ${missing.map((r) => r.type).join(', ')}`);
}
ok(`svarformer i spillet: ${[...types].join(', ')}`);

if (jokerSeen.has(A.pid)) ok('jokeren fra A stod hos værten i runde 1');
else fail('jokeren fra A nåede ikke værten');

for (const ph of phones) {
  if (ph.looks < reveals.length - 2) fail(`${ph.id}: så "Kig op!" ved ${ph.looks} af ${reveals.length} afsløringer`);
  if (ph.mines < reveals.length - 2) fail(`${ph.id}: så sit eget resultat ved ${ph.mines} af ${reveals.length} afsløringer`);
  const need = ['intro', 'vote', 'round', 'ask', 'reveal', 'scores', 'wager', 'podium'];
  const miss = need.filter((x) => !ph.seen.has(x));
  if (miss.length) fail(`${ph.id}: så aldrig ${miss.join(', ')}`);
}
ok(`"Kig op!"/eget resultat: ${phones.map((ph) => `${ph.id} ${ph.looks}/${ph.mines}`).join(' · ')} af ${reveals.length}`);

// point på mobilen = point hos værten
for (const ph of phones) {
  const host = final.players.find((x) => x.pid === ph.pid);
  let shown = null;
  for (let i = 0; i < 20; i += 1) {
    const txt = await ph.page.textContent('.ph-card-score b').catch(() => null);
    shown = txt === null ? null : Number(String(txt).replace(/[^\d-]/g, ''));
    if (host && shown === host.score) break;
    await sleep(300);
  }
  if (!host) fail(`${ph.id}: findes ikke hos værten`);
  else if (shown !== host.score) fail(`${ph.id}: mobilen viser ${shown} point, værten ${host.score}`);
  else ok(`${ph.id}: ${shown} point på mobilen = værten (nr. ${host.rank})`);
  const place = await ph.page.textContent('.ph-final-place').catch(() => '');
  // vinderen får "Du vandt!", alle andre "Du blev nr. N"
  const want = host && host.rank === 1 ? 'Du vandt' : `nr. ${host ? host.rank : '?'}`;
  if (!place || !place.includes(want)) fail(`${ph.id}: slutskærmen viser "${place}" (nr. ${host && host.rank})`);
  else ok(`${ph.id}: slutskærmen siger "${place.trim()}"`);
}

if (!reloadDone) fail('genindlæsningsprøven blev ikke kørt');
if (!offlineDone) fail('offline-prøven blev ikke kørt');

if (consoleErrors.length) {
  fail(`${consoleErrors.length} konsolfejl/-advarsler:`);
  consoleErrors.slice(0, 20).forEach((e) => console.log('     ' + e));
} else ok('0 konsolfejl og -advarsler');

if (opt.lag || opt.fail) log(`server: ${JSON.stringify(server.stats)}`);

// --- oprydning ---------------------------------------------------------------
clearInterval(hostTicker);
link.stop();
await browser.close();
await server.close();
console.log(failures ? `\n${failures} fejl` : '\nAlt i orden');
process.exit(failures ? 1 : 0);
