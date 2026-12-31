#!/usr/bin/env node
// ============================================================================
// E2E: et helt solospil (/solo) i længden Kvik med rigtige tryk på en mobil (390×844, touch).
//
//   node tools/dev-server.mjs --port 8116 --quiet &   og så   node tests/e2e/solo-game.mjs
//   (BASE_URL=… for en anden server · --headed · --verbose)
//
// Forløb: startskærmen (navn, avatar, længde) → "Kom i gang" → vælg kategori → joker i
// runde 1 → svar på hver svarform (samme tryk som tests/e2e/phone-game.mjs; flervalg og
// bogstavbomben svares rigtigt, resten tilfældigt) → "Videre" → … → indsatsen "Halvdelen"
// → finalen → slutskærmen → "Spil igen" → et nyt spil, der afbrydes og genoptages.
//
// Tjekker: navn, avatar og længde kommer med; jokeren sættes i runde 1 og er brugt i runde 2;
// hvert svar når motoren (intet går tabt); "I alt N point" på resultatkortet = motorens point;
// siden genindlæses midt i et spørgsmål (samme spørgsmål, tiden er ikke nulstillet) og midt i
// en afsløring (samme kort, samme point); piletasten virker som "Videre"; indsatsen er halvdelen
// og lægges til eller trækkes fra; slutskærmen viser point, rigtige og rekord; rekord, brugte
// spørgsmål og profil gemmes; næste spil genbruger ingen spørgsmål og kan genoptages;
// ingen vandret scroll; 0 konsolfejl/-advarsler. Slutter med kode ≠ 0 ved fejl.
// ============================================================================

import { createRequire } from 'node:module';
import { questionById } from '../../site/js/game/bank.js';
import { normalizeLetters } from '../../site/js/game/judge.js';
import { LENGTHS } from '../../site/js/game/protocol.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const BASE = (process.env.BASE_URL || 'http://localhost:8116').replace(/\/$/, '');
const HEADED = process.argv.includes('--headed');
const VERBOSE = process.argv.includes('--verbose');

const NAME = 'Solveig';
const AVATAR_INDEX = 5;
const LENGTH = 'kvik';
const TOTAL = LENGTHS[LENGTH].rounds * LENGTHS[LENGTH].perRound + 1;

let failures = 0;
const t0 = Date.now();
const stamp = () => `[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}]`;
const fail = (msg) => {
  failures += 1;
  console.log(`${stamp()} ✗ ${msg}`);
};
const ok = (msg) => console.log(`${stamp()} ✓ ${msg}`);
const log = (msg) => console.log(`${stamp()}   ${msg}`);
const vlog = (msg) => VERBOSE && log(msg);
const check = (cond, msg) => (cond ? ok(msg) : fail(msg));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rnd = (n) => Math.floor(Math.random() * n);
const digits = (txt) => (txt === null || txt === undefined ? null : Number(String(txt).replace(/[^\d-]/g, '')));
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const browser = await chromium.launch({ headless: !HEADED });
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 1,
  hasTouch: true,
  isMobile: true,
  locale: 'da-DK',
});
const page = await ctx.newPage();
const consoleErrors = [];
page.on('console', (msg) => {
  const t = msg.type();
  if (t === 'error' || t === 'warning') consoleErrors.push(`${t}: ${msg.text()}`);
});
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));

/** Det, siden viser, og det, motoren har gemt (nq26.solo → current.snap). */
async function look() {
  try {
    return await page.evaluate(() => {
      const root = document.querySelector('.ph');
      const m = root ? /\bph--([a-z]+)/.exec(root.className) : null;
      let solo = {};
      try {
        solo = JSON.parse(localStorage.getItem('nq26.solo') || '{}') || {};
      } catch (e) {
        solo = {};
      }
      const snap = solo.current && solo.current.snap;
      const me = snap && snap.players && snap.players.solo;
      const hist = (snap && snap.history) || [];
      const mine = hist.map((h) => ({ id: h.id, type: h.type, final: !!h.final, r: h.results && h.results.solo })).filter((x) => x.r);
      const last = mine[mine.length - 1] || null;
      return {
        dom: m ? m[1] : null,
        start: !!document.querySelector('.so-start'),
        end: !!document.querySelector('.so-end'),
        wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        phase: snap ? snap.phase : null,
        step: snap ? snap.step : null,
        askId: snap && snap.ask ? snap.ask.id : null,
        endsAt: snap && snap.ask ? snap.ask.endsAt : null,
        round: snap ? snap.roundNo : null,
        final: snap ? !!snap.final : false,
        score: me ? me.score : null,
        wagerMax: snap && snap.wager && snap.wager.max ? snap.wager.max.solo : null,
        wagered: snap && snap.wagers ? snap.wagers.solo : null,
        asked: mine.map((x) => x.id),
        right: mine.filter((x) => x.r.correct).length,
        last: last ? { id: last.id, type: last.type, final: last.final, value: last.r.value, correct: last.r.correct, pts: last.r.pts, joker: last.r.joker } : null,
      };
    });
  } catch (e) {
    return null; // under genindlæsning
  }
}

/** Vent, til siden viser noget andet end `prev` (fase eller step). */
async function waitChange(prev, ms = 4000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const s = await look();
    if (s && (s.end || s.dom !== prev.dom || s.step !== prev.step)) return s;
    await sleep(100);
  }
  return null;
}

/** Tryk på solo-knappen i bunden ("Kom i gang", "Første spørgsmål", "Videre", "Se resultatet"). */
async function tapNext(want, prev) {
  const btn = page.locator('.ph-next button');
  try {
    await btn.waitFor({ timeout: 3000 });
  } catch (e) {
    return null;
  }
  const label = ((await btn.textContent().catch(() => '')) || '').trim();
  if (want && !label.includes(want)) fail(`knappen i bunden hedder "${label}" i ${prev.dom} (ventede "${want}")`);
  await sleep(450); // lige efter et skærmskift ignorerer solo "Videre" (dobbelttryk-værn)
  await btn.tap().catch(() => {});
  return waitChange(prev);
}

async function tapRandom(sel) {
  const els = await page.$$(sel);
  const live = [];
  for (const el of els) {
    if ((await el.isVisible()) && (await el.isEnabled())) live.push(el);
  }
  if (!live.length) return false;
  await live[rnd(live.length)].tap();
  return true;
}

const stillAsking = async (step) => {
  const s = await look();
  return !!s && s.dom === 'ask' && s.step === step;
};

/** Svarer med rigtige tryk. Færdig, når svaret er låst (i solo lukker spørgsmålet straks efter). */
async function answer(q, step) {
  for (let k = 0; k < 60; k += 1) {
    if (!(await stillAsking(step))) return true;
    if (await page.$('.k-pa.is-locked')) return true;
    if (!(await page.$('.k-pa-input'))) return true;
    const foot = await page.$('.k-pa-foot button:not([disabled])');
    if (foot && k > 0) {
      await foot.tap().catch(() => {});
      await sleep(250);
      continue;
    }
    try {
      switch (q.type) {
        case 'mc': {
          const right = page.locator('.m-mc-strip', { has: page.locator('.m-mc-text', { hasText: new RegExp('^\\s*' + escapeRe(q.options[q.answer]) + '\\s*$') }) });
          if (await right.count()) await right.first().tap();
          else await tapRandom('.k-pa-input button');
          break;
        }
        case 'swipe':
          await tapRandom('.m-swipe-btn');
          await sleep(350);
          break;
        case 'slider':
          await tapRandom('.m-slider-btn');
          break;
        case 'order':
          await tapRandom('.m-order-btn');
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
            // force: brikkerne i den anden side pulserer, så de bliver aldrig "stabile"
            await page.locator(`.m-pairs-tile.is-left[data-pos="${i}"]`).tap({ force: true });
            await sleep(80);
            await page.locator(`.m-pairs-tile.is-right[data-pos="${perm[i]}"]`).tap({ force: true });
            await sleep(120);
          }
          break;
        }
        case 'letters': {
          for (const ch of normalizeLetters(q.answer)) {
            const brick = page.locator(`.m-letters-brick:not(.is-placed)[aria-label="Bogstavet ${ch}"]:not([disabled])`).first();
            await brick.waitFor({ timeout: 5000 });
            await brick.tap();
            await sleep(60);
          }
          break;
        }
        case 'pop': {
          const box = await page.locator('.m-pop-in').boundingBox();
          for (let i = 0; i < 40 && !(await page.$('.m-pop-in.is-popped')); i += 1) {
            await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height * 0.4);
            await sleep(90);
          }
          await page.waitForSelector('.m-pop-in .m-pop-strip', { timeout: 4000 });
          await sleep(400);
          await tapRandom('.m-pop-in .m-pop-strip');
          break;
        }
        default:
          await tapRandom('.k-pa-input button');
          break;
      }
    } catch (e) {
      vlog(`${q.type}: ${e.message.split('\n')[0]}`);
    }
    await sleep(200);
  }
  return !(await stillAsking(step));
}

/** "I alt N point" på resultatkortet. */
const shownTotal = async () => digits(await page.textContent('.ph-place.is-solo b').catch(() => null));

// --- startskærmen --------------------------------------------------------------
await page.goto(BASE + '/solo');
await page.waitForSelector('.so-start', { timeout: 15000 });
{
  const lens = await page.$$eval('.so-len', (els) => els.map((el) => ({ on: el.classList.contains('is-on'), text: el.textContent.replace(/\s+/g, ' ').trim() })));
  check(lens.length === Object.values(LENGTHS).filter((l) => !l.all).length, `startskærmen viser ${lens.length} længder`);
  const on = lens.filter((l) => l.on);
  check(on.length === 1 && on[0].text.startsWith('Kvik') && on[0].text.includes(`${TOTAL} spørgsmål`), `Kvik er valgt fra start og lover ${TOTAL} spørgsmål ("${on.map((l) => l.text).join(' | ')}")`);
  // skift længde frem og tilbage
  await page.locator('.so-len', { hasText: 'Klassisk' }).tap();
  check(await page.locator('.so-len.is-on', { hasText: 'Klassisk' }).count(), 'et tryk på "Klassisk" vælger den');
  await page.locator('.so-len', { hasText: 'Kvik' }).tap();
  await page.locator('.ph-input').tap();
  await page.keyboard.type(NAME, { delay: 30 });
  await page.locator('.so-avs .ph-av').nth(AVATAR_INDEX).tap();
  const s = await look();
  if (s.wide > 1) fail(`startskærmen kan rulles ${s.wide} px vandret`);
}
const avatar = ((await page.locator('.so-avs .ph-av').nth(AVATAR_INDEX).textContent()) || '').trim();
await page.locator('.so-go button[type="submit"]').tap();
await page.waitForSelector('.ph.is-solo', { timeout: 10000 });
ok(`spillet er i gang som ${NAME} ${avatar}`);

// --- spillet -------------------------------------------------------------------
const seen = new Set();
const types = [];
let answeredStep = -1;
let revealedStep = -1;
let votedStep = -1;
let jokerSet = false;
let jokerChecked = false;
let jokerOnCard = false;
let wagerAmount = null;
let scoreBeforeFinal = null;
let finalScore = null;
let finalRight = null;
let askReload = false;
let revealReload = false;
let keyNext = false;
let asked = [];
let lost = 0;
let wideSeen = 0;

const deadline = Date.now() + 7 * 60 * 1000;
let done = false;
while (!done) {
  if (Date.now() > deadline) {
    fail('spillet blev ikke færdigt inden for 7 minutter');
    break;
  }
  const s = await look();
  if (!s) {
    await sleep(150);
    continue;
  }
  if (s.end) break;
  if (s.dom && !seen.has(s.dom)) {
    seen.add(s.dom);
    vlog(`fase: ${s.dom}`);
  }
  if (s.wide > 1 && !wideSeen) {
    wideSeen = s.wide;
    fail(`siden kan rulles ${s.wide} px vandret i ${s.dom}`);
  }
  try {
    if (s.dom === 'intro') {
      await tapNext('Kom i gang', s);
    } else if (s.dom === 'vote' && s.phase === 'vote') {
      if (!(await page.$('.ph-vote.is-result')) && votedStep !== s.step) {
        if (await tapRandom('.ph-vcard')) votedStep = s.step;
      }
    } else if (s.dom === 'round' && s.phase === 'round') {
      if (s.round === 1 && !jokerSet) {
        await page.locator('.ph-joker:not([disabled])').tap();
        await page.waitForSelector('.ph-joker.is-on', { timeout: 3000 });
        jokerSet = true;
        ok('jokeren er sat i runde 1');
      } else if (s.round === 2 && !jokerChecked) {
        jokerChecked = true;
        check(!!(await page.$('.ph-joker.is-used[disabled]')), 'i runde 2 står jokeren som brugt');
      }
      await tapNext('Første spørgsmål', s);
    } else if (s.dom === 'ask' && s.phase === 'ask' && s.step !== answeredStep && (await page.$('.k-pa-input'))) {
      const q = questionById(s.askId);
      if (!q) {
        fail(`ukendt spørgsmål ${s.askId}`);
        break;
      }
      if (s.round === 1 && !s.final && !jokerOnCard) {
        jokerOnCard = true;
        check(!!(await page.$('.k-pa-joker')), 'spørgsmålene i runde 1 er mærket "Joker ×2"');
      }
      // genindlæs midt i tredje spørgsmål, før der er svaret
      if (!askReload && types.length === 2) {
        askReload = true;
        const before = ((await page.textContent('.k-pa-q').catch(() => '')) || '').trim();
        await page.reload();
        await page.waitForSelector('.k-pa-input', { timeout: 10000 });
        const after = ((await page.textContent('.k-pa-q').catch(() => '')) || '').trim();
        const s2 = await look();
        check(after === before && s2 && s2.step === s.step && s2.endsAt === s.endsAt, 'genindlæsning midt i et spørgsmål: samme spørgsmål, og tiden er ikke nulstillet');
      }
      await answer(q, s.step);
      answeredStep = s.step;
      types.push(q.type);
      vlog(`svarede på ${q.type} (${q.id})`);
    } else if (s.dom === 'reveal' && s.phase === 'reveal' && s.step !== revealedStep) {
      await page.waitForSelector('.k-pm', { timeout: 4000 });
      revealedStep = s.step;
      const total = await shownTotal();
      if (total !== s.score) fail(`resultatkortet viser ${total} point i alt, motoren har ${s.score} (${s.last && s.last.id})`);
      if (!s.last || s.last.value === null || s.last.value === undefined) {
        lost += 1;
        fail(`svaret på ${s.last ? s.last.type + ' (' + s.last.id + ')' : 'spørgsmålet'} nåede ikke motoren`);
      }
      asked = s.asked;
      if (s.last && s.last.final) {
        finalScore = s.score;
        finalRight = s.right;
        const want = s.last.correct ? scoreBeforeFinal + wagerAmount : Math.max(0, scoreBeforeFinal - wagerAmount);
        check(s.score === want, `finalen: ${s.last.correct ? 'rigtigt' : 'forkert'} svar, ${scoreBeforeFinal} ${s.last.correct ? '+' : '−'} ${wagerAmount} = ${s.score} point`);
        await tapNext('Se resultatet', s);
      } else {
        if (s.round === 1 && s.last && !s.last.joker) fail(`jokeren talte ikke med i runde 1 (${s.last.id})`);
        if (s.round > 1 && s.last && s.last.joker) fail(`jokeren talte med i runde ${s.round} (${s.last.id})`);
        if (!revealReload && types.length === 6) {
          // genindlæs midt i en afsløring
          revealReload = true;
          await page.reload();
          await page.waitForSelector('.k-pm', { timeout: 10000 });
          const s2 = await look();
          const total2 = await shownTotal();
          check(s2 && s2.dom === 'reveal' && s2.step === s.step && total2 === s.score, `genindlæsning midt i en afsløring: samme kort og stadig ${s.score} point`);
          await tapNext('Videre', s2 || s);
        } else if (!keyNext && types.length === 4) {
          // piletasten er "Videre"
          keyNext = true;
          await sleep(450);
          await page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());
          await page.keyboard.press('ArrowRight');
          const s2 = await waitChange(s, 3000);
          check(!!s2, 'piletasten virker som "Videre"');
        } else {
          await tapNext('Videre', s);
        }
      }
    } else if (s.dom === 'scores' && s.phase === 'scores') {
      if (!(await page.$('.ph-scores.is-solo'))) fail('stillingen efter runden er ikke solo-udgaven');
      await tapNext('Videre', s);
    } else if (s.dom === 'wager' && s.phase === 'wager' && wagerAmount === null && (await page.$('.ph-chipbtn'))) {
      scoreBeforeFinal = s.score;
      await page.locator('.ph-chipbtn', { hasText: 'Halvdelen' }).tap();
      await sleep(200);
      const shown = digits(await page.textContent('.ph-wager-num'));
      const half = Math.round((s.wagerMax || 0) / 2);
      check(shown === half, `"Halvdelen" sætter ${shown} point af højst ${s.wagerMax}`);
      wagerAmount = shown;
      await page.locator('button', { hasText: 'Lås indsatsen' }).tap();
      const s2 = await waitChange(s, 4000);
      check(!!s2 && s2.final && s2.wagered === wagerAmount, 'indsatsen er låst, og finalen går i gang');
    }
  } catch (e) {
    vlog(`${s.dom}: ${e.message.split('\n')[0]}`);
  }
  await sleep(120);
}

// --- slutskærmen -----------------------------------------------------------------
try {
  await page.waitForSelector('.so-end', { timeout: 8000 });
} catch (e) {
  fail('slutskærmen kom aldrig frem');
}
log(`svarformer: ${types.join(', ')}`);
check(types.length === TOTAL, `${types.length} af ${TOTAL} spørgsmål besvaret`);
if (!lost) ok(`alle ${types.length} svar nåede motoren`);
{
  const need = ['intro', 'vote', 'round', 'ask', 'reveal', 'scores', 'wager'];
  const miss = need.filter((x) => !seen.has(x));
  check(!miss.length, miss.length ? `så aldrig ${miss.join(', ')}` : 'alle faser blev vist (intro, valg, runde, spørgsmål, afsløring, stilling, indsats)');
}
if (!askReload) fail('genindlæsning midt i et spørgsmål blev ikke prøvet');
if (!revealReload) fail('genindlæsning midt i en afsløring blev ikke prøvet');
if (!keyNext) fail('piletasten blev ikke prøvet');

if (await page.$('.so-end')) {
  const score = digits(await page.textContent('.so-score-num'));
  check(score === finalScore, `slutskærmen viser ${score} point (motoren: ${finalScore})`);
  const stat = ((await page.textContent('.so-stat b')) || '').replace(/\s+/g, '');
  check(stat === `${finalRight}/${TOTAL}`, `slutskærmen viser ${stat} rigtige`);
  const kicker = ((await page.textContent('.so-end .ph-kicker')) || '').trim();
  check(kicker.includes(NAME), `slutskærmen hilser på spilleren ("${kicker}")`);
  const record = !!(await page.$('.so-record'));
  check(record === finalScore > 0, finalScore > 0 ? 'første spil med point giver "Ny personlig rekord!"' : 'nul point giver ingen rekord');
  const store = await page.evaluate(() => ({
    solo: JSON.parse(localStorage.getItem('nq26.solo') || '{}'),
    used: JSON.parse(localStorage.getItem('nq26.used') || '[]'),
    profile: JSON.parse(localStorage.getItem('nq26.profile') || '{}'),
  }));
  const rec = store.solo.records && store.solo.records[LENGTH];
  if (finalScore > 0) check(!!rec && rec.score === finalScore && rec.right === finalRight && rec.of === TOTAL, `rekorden er gemt (${rec ? rec.score : 'ingen'} point)`);
  check(store.solo.current === null, 'det færdige spil ligger ikke længere som "i gang"');
  check(store.used.length === TOTAL && asked.every((id) => store.used.includes(id)), `${store.used.length} brugte spørgsmål er husket`);
  check(store.profile.name === NAME && store.profile.avatar === avatar, 'navn og avatar er gemt til næste gang');
  check((await page.locator('.so-end-actions button', { hasText: 'Del resultat' }).count()) === 1, 'slutskærmen har "Del resultat"');
  const s = await look();
  if (s && s.wide > 1) fail(`slutskærmen kan rulles ${s.wide} px vandret`);

  // --- spil igen: rekord på startskærmen, nye spørgsmål, genoptagelse --------------
  await page.locator('.so-end-actions button', { hasText: 'Spil igen' }).tap();
  await page.waitForSelector('.so-start', { timeout: 5000 });
  const again = await page.evaluate(() => ({
    name: document.querySelector('.so-start .ph-input').value,
    kvik: document.querySelector('.so-len.is-on').textContent.replace(/\s+/g, ' ').trim(),
  }));
  check(again.name === NAME, 'startskærmen husker navnet');
  if (finalScore > 0) check(/Rekord/.test(again.kvik) && digits(again.kvik.split('Rekord')[1]) === finalScore, `startskærmen viser rekorden ("${again.kvik}")`);
  await page.locator('.so-go button[type="submit"]').tap();
  await page.waitForSelector('.ph.is-solo', { timeout: 10000 });
  let first = null;
  const until = Date.now() + 40000;
  let voted2 = -1;
  while (Date.now() < until && !first) {
    const g = await look();
    if (g) {
      if (g.dom === 'intro') await tapNext('Kom i gang', g);
      else if (g.dom === 'vote' && !(await page.$('.ph-vote.is-result')) && voted2 !== g.step) {
        if (await tapRandom('.ph-vcard')) voted2 = g.step;
      } else if (g.dom === 'round') await tapNext('Første spørgsmål', g);
      else if (g.dom === 'ask' && g.askId && (await page.$('.k-pa-input'))) first = g;
    }
    await sleep(120);
  }
  if (!first) fail('det andet spil nåede aldrig frem til første spørgsmål');
  else {
    check(!asked.includes(first.askId), `næste spil begynder med et nyt spørgsmål (${first.askId})`);
    await page.reload();
    try {
      await page.waitForSelector('.ph.is-solo', { timeout: 10000 });
      const g = await look();
      check(!!g && g.askId === first.askId && g.step === first.step, 'et afbrudt spil fortsætter, hvor det slap, efter genindlæsning');
    } catch (e) {
      fail('efter genindlæsning er spillet væk');
    }
  }
}

if (consoleErrors.length) {
  fail(`${consoleErrors.length} konsolfejl/-advarsler:`);
  consoleErrors.slice(0, 20).forEach((e) => console.log('     ' + e));
} else ok('0 konsolfejl og -advarsler');

await browser.close();
console.log(failures ? `\n${failures} fejl` : '\nAlt i orden');
process.exit(failures ? 1 : 0);
