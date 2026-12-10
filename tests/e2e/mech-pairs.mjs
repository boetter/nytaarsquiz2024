// E2E for "Serpentinerne" (pairs): forbinder ALLE pairs-spørgsmål i harnessen med rigtige
// touch-hændelser (CDP Input.dispatchTouchEvent → Pointer Events): tryk-tryk, træk fra venstre,
// træk fra højre, flyt en serpentine og løsn en forbindelse. "Lås parrene" må først tændes, når
// alle fire er bundet. Låser, fanger [onLock]-loggen og tjekker value-formatet mod judge.js.
// Tjekker også musetræk, at et halvt svar sendes af sig selv, når tiden løber ud, at
// serpentinerne følger knuderne efter resize, og at alle visninger er uden konsolfejl.
//
// Kør:  node tools/dev-server.mjs --port 8112 --quiet &   og så   node tests/e2e/mech-pairs.mjs
// (BASE_URL=… for en anden server; SHOTS=/sti for at gemme et skærmbillede midt i et træk)
import { createRequire } from 'node:module';
import { judge } from '../../site/js/game/judge.js';
import { QUESTIONS } from '../../site/data/questions.js';
import { SAMPLES } from '../../site/data/samples.js';
import { findQuestion } from '../../site/js/dev/fake.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const BASE = (process.env.BASE_URL || 'http://localhost:8112').replace(/\/$/, '');
const SHOTS = process.env.SHOTS || '';

const ids = [...SAMPLES, ...QUESTIONS].filter((q) => q.type === 'pairs').map((q) => q.id);
ids.push('long');
const SMALL_IDS = ['kultur-15', 'skaevt-13', 'natur-15'];

let failures = 0;
const fail = (msg) => {
  failures += 1;
  console.log('  ✗ ' + msg);
};
const ok = (msg) => console.log('  ✓ ' + msg);

/** Lave skærme: de to lave layouts i telefonens spørgsmål (se .k-pa.is-short / .is-tiny). */
const SMALL = [
  { w: 375, h: 520, tiny: false, name: 'lav' },
  { w: 375, h: 440, tiny: true, name: 'meget lav' },
];

/** Skal .k-pa have præcis de forventede højde-klasser? */
async function checkFrameClasses(page, id, vp) {
  const c = await page.$eval('.k-pa', (el) => ({ short: el.classList.contains('is-short'), tiny: el.classList.contains('is-tiny') }));
  if (!c.short || c.tiny !== vp.tiny) fail(`${id}: .k-pa har is-short=${c.short} is-tiny=${c.tiny}, forventede is-short=true is-tiny=${vp.tiny}`);
  return c.short && c.tiny === vp.tiny;
}

/** Ligger elementet helt inde i viewporten og er det ikke dækket i trykpunktet?
 *  (elementFromPoint skal give elementet selv eller en efterkommer/forfader inde i `scope`) */
async function checkReachable(page, sel, label, id, scope) {
  const r = await page.evaluate(({ sel, scope }) => {
    const el = document.querySelector(sel);
    if (!el) return { err: 'findes ikke' };
    const b = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const out = [];
    if (b.left < 0 || b.top < 0 || b.right > vw || b.bottom > vh) out.push(`uden for viewporten (${b.left.toFixed(1)},${b.top.toFixed(1)} – ${b.right.toFixed(1)},${b.bottom.toFixed(1)} i ${vw}x${vh})`);
    const x = b.left + b.width / 2;
    const y = b.top + b.height / 2;
    const hit = document.elementFromPoint(x, y);
    const sc = document.querySelector(scope);
    const same = hit && (hit === el || el.contains(hit) || (hit.contains(el) && sc && sc.contains(hit)));
    if (!same) out.push(`dækket i (${x.toFixed(1)},${y.toFixed(1)}) af <${hit ? hit.tagName.toLowerCase() + '.' + hit.className : 'intet'}>`);
    return { out };
  }, { sel, scope });
  if (r.err) fail(`${id}: ${label} ${r.err}`);
  else if (r.out.length) fail(`${id}: ${label}: ${r.out.join('; ')}`);
}

/** Et punkt (fx slippunktet i et træk) skal ligge inde i viewporten. */
async function checkPointInside(page, p, label, id) {
  const v = page.viewportSize();
  if (p.x < 0 || p.y < 0 || p.x > v.width || p.y > v.height) fail(`${id}: ${label} (${p.x.toFixed(1)},${p.y.toFixed(1)}) ligger uden for viewporten ${v.width}x${v.height}`);
}

function watch(page, bag) {
  page.on('console', (m) => {
    const t = m.text();
    if (m.type() === 'error' || m.type() === 'warning') bag.errors.push(t);
    if (t.startsWith('[onLock]')) bag.locks.push(t);
  });
  page.on('pageerror', (e) => bag.errors.push('pageerror: ' + e.message));
}

/** Højre kolonne: pos → indeks i q.right (læst via teksten). */
async function rightMap(page, q) {
  const texts = await page.$$eval('.m-pairs-in [data-side="R"]', (els) =>
    els.map((el) => [Number(el.getAttribute('data-pos')), el.querySelector('.m-pairs-text').textContent]));
  const map = [];
  for (const [pos, t] of texts) map[pos] = q.right.indexOf(t);
  return map;
}

async function centerOf(page, side, pos) {
  return page.$eval(`.m-pairs-in [data-side="${side}"][data-pos="${pos}"]`, (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
}

const center = centerOf;

async function touchTap(cdp, page, p) {
  const pt = [{ x: p.x, y: p.y, id: 1, radiusX: 5, radiusY: 5, force: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt });
  await page.waitForTimeout(40);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(160);
}

async function touchDrag(cdp, page, from, to, { steps = 16, shot = '' } = {}) {
  const pt = (x, y) => [{ x, y, id: 1, radiusX: 5, radiusY: 5, force: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(from.x, from.y) });
  for (let i = 1; i <= steps; i += 1) {
    const k = i / steps;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k) });
    await page.waitForTimeout(16);
    if (shot && i === Math.round(steps * 0.7)) {
      await page.waitForTimeout(120);
      await page.screenshot({ path: shot });
    }
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(380);
}

/** Forbindelserne, som DOM'en viser dem: venstre pos → højre pos (via farvestriber). */
async function ribbonCount(page) {
  // (spøgelset af en netop løsnet serpentine, .is-unsnap, tæller ikke)
  return page.$$eval('.m-pairs-in .m-pairs-svg .m-pairs-ribbon:not(.is-unsnap)', (els) => els.length);
}

/** Ligger serpentinernes nåle oven på knuderne? (efter resize) */
async function pinsOnKnots(page) {
  return page.evaluate(() => {
    const pins = Array.from(document.querySelectorAll('.m-pairs-in .m-pairs-pin')).map((c) => {
      const r = c.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    const knots = Array.from(document.querySelectorAll('.m-pairs-in .m-pairs-tile')).map((t) => {
      const r = t.getBoundingClientRect();
      return t.classList.contains('is-left') ? { x: r.right, y: r.top + r.height / 2 } : { x: r.left, y: r.top + r.height / 2 };
    });
    let worst = 0;
    for (const p of pins) {
      let best = Infinity;
      for (const k of knots) best = Math.min(best, Math.hypot(p.x - k.x, p.y - k.y));
      worst = Math.max(worst, best);
    }
    return { pins: pins.length, worst };
  });
}

async function solveOne(browser, qid, vp = null) {
  const id = vp ? `${qid} @${vp.w}x${vp.h}` : qid;
  const q = findQuestion('pairs', qid);
  const home = { width: vp ? vp.w : 390, height: vp ? vp.h : 844 };
  const ctx = await browser.newContext({ viewport: home, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const bag = { errors: [], locks: [] };
  watch(page, bag);
  await page.goto(`${BASE}/dev.html?view=phone&m=pairs&q=${qid}&t=4&freeze=1`);
  await page.waitForSelector('.m-pairs-in [data-side="R"]');
  await page.waitForTimeout(700);
  if (vp) await checkFrameClasses(page, id, vp);
  // brikkerne, der trykkes/trækkes i, skal ligge helt i viewporten og være utildækkede
  const center = async (page, side, pos) => {
    if (vp) await checkReachable(page, `.m-pairs-in [data-side="${side}"][data-pos="${pos}"]`, `brik ${side}${pos}`, id, '.m-pairs-in');
    return centerOf(page, side, pos);
  };
  const cdp = await ctx.newCDPSession(page);
  const map = await rightMap(page, q);
  const posOf = (ri) => map.indexOf(ri);
  if (map.some((v) => v < 0)) fail(`${id}: kunne ikke læse højre kolonne`);
  if (map.every((v, i) => v === i)) fail(`${id}: højre kolonne står i dataens rækkefølge`);

  const lockBtn = page.locator('.k-pa-foot button');
  if (!(await lockBtn.isDisabled())) fail(`${id}: låseknappen er tændt før første forbindelse`);

  // 1) tryk-tryk: L0 → R(0)
  await touchTap(cdp, page, await center(page, 'L', 0));
  await touchTap(cdp, page, await center(page, 'R', posOf(0)));
  // 2) træk fra venstre: L1 → R(1)
  await touchDrag(cdp, page, await center(page, 'L', 1), await center(page, 'R', posOf(1)),
    { shot: SHOTS && qid === ids[0] ? `${SHOTS}/pairs-phone-drag.png` : '' });
  // 3) forkert først: L3 → R(2) (tryk-tryk) …
  await touchTap(cdp, page, await center(page, 'L', 3));
  await touchTap(cdp, page, await center(page, 'R', posOf(2)));
  // … så flyttes serpentinen: L2 → R(2) (træk fra højre mod venstre)
  await touchDrag(cdp, page, await center(page, 'R', posOf(2)), await center(page, 'L', 2));
  // 4) løsn L0 med et tryk, og bind den igen
  {
    const p0 = await center(page, 'L', 0);
    const pt = [{ x: p0.x, y: p0.y, id: 1, radiusX: 5, radiusY: 5, force: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt });
    await page.waitForTimeout(40);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(110);
    if (SHOTS && qid === ids[0]) await page.screenshot({ path: `${SHOTS}/pairs-phone-loosen.png` });
    await page.waitForTimeout(60);
  }
  const afterLoosen = await ribbonCount(page);
  const ghost = await page.$$eval('.m-pairs-in .m-pairs-ribbon.is-unsnap', (els) => els.length);
  if (ghost < 1) fail(`${id}: ingen løsne-animation (spøgelsesserpentine) efter tryk på bundet brik`);
  await touchTap(cdp, page, await center(page, 'R', posOf(0)));
  if (!(await lockBtn.isDisabled())) fail(`${id}: låseknappen er tændt med kun tre forbindelser`);
  // 5) L3 → R(3) ved at trække fra højre
  await touchDrag(cdp, page, await center(page, 'R', posOf(3)), await center(page, 'L', 3));
  if (await lockBtn.isDisabled()) fail(`${id}: låseknappen er slukket, selv om alle fire er bundet`);

  const n = await ribbonCount(page);
  if (afterLoosen !== 2) fail(`${id}: efter løsning forventede 2 serpentiner, fandt ${afterLoosen}`);
  if (n !== 4) fail(`${id}: forventede 4 serpentiner, fandt ${n}`);

  // Serpentinerne følger brikkerne, når skærmen ændrer størrelse
  await page.setViewportSize({ width: 360, height: 640 });
  await page.waitForTimeout(400);
  const pk = await pinsOnKnots(page);
  if (pk.pins !== 8 || pk.worst > 3) fail(`${id}: nålene sidder ikke på knuderne efter resize (${pk.pins} nåle, værst ${pk.worst.toFixed(1)} px)`);
  await page.setViewportSize(home);
  await page.waitForTimeout(300);
  if (vp) {
    await checkFrameClasses(page, id, vp);
    await checkReachable(page, '.k-pa-foot button', 'låseknappen', id, '.k-pa-foot');
  }

  await lockBtn.tap();
  await page.waitForTimeout(250);
  const lock = bag.locks[bag.locks.length - 1];
  if (!lock) fail(`${id}: ingen [onLock]`);
  else {
    const value = JSON.parse(lock.split(' ')[1]);
    const j = judge(q, value);
    if (!Array.isArray(value) || value.length !== 4 || value.join() !== '0,1,2,3') fail(`${id}: value ${JSON.stringify(value)} ≠ [0,1,2,3]`);
    else if (!j.correct) fail(`${id}: judge siger ikke rigtigt: ${JSON.stringify(j)}`);
    else ok(`${id}: [${value}] → ${j.label} (tryk-tryk, træk begge veje, flyt, løsn; nåle følger resize: ${pk.worst.toFixed(1)} px)`);
  }
  if (bag.errors.length) fail(`${id}: konsolfejl: ${bag.errors.join(' | ')}`);
  await ctx.close();
}

/** Mus (solo på computer); ét par er ikke nok til at låse, men det halve svar sendes af sig
 *  selv, når tiden løber ud. */
async function mouseAndPartial(browser) {
  const id = ids[0];
  const q = findQuestion('pairs', id);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const bag = { errors: [], locks: [] };
  watch(page, bag);
  // ure kører (ingen freeze): der er ca. 6 s tilbage
  const T = q.secs || 35; // Serpentinernes svartid (som askMs)
  await page.goto(`${BASE}/dev.html?view=phone&m=pairs&q=${id}&t=${T - 6.5}`);
  await page.waitForSelector('.m-pairs-in [data-side="R"]');
  await page.waitForTimeout(500);
  const map = await rightMap(page, q);
  const lockBtn = page.locator('.k-pa-foot button');
  // musetræk L2 → R(1) (forkert par)
  const a = await center(page, 'L', 2);
  const b = await center(page, 'R', map.indexOf(1));
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const one = await ribbonCount(page);
  // løsn den igen med et klik, og fravælg
  await page.mouse.click(b.x, b.y);
  await page.waitForTimeout(150);
  await page.mouse.click(b.x, b.y);
  await page.waitForTimeout(600);
  const none = await ribbonCount(page);
  // klik-klik: L0 → R(0) — ét par tænder ikke låseknappen
  const l0 = await center(page, 'L', 0);
  await page.mouse.click(l0.x, l0.y);
  const r0 = await center(page, 'R', map.indexOf(0));
  await page.mouse.click(r0.x, r0.y);
  await page.waitForTimeout(200);
  const hint = await page.$eval('.m-pairs-hint', (el) => el.textContent).catch(() => '');
  if (one !== 1 || none !== 0) fail(`mus: forventede 1 og så 0 serpentiner, fik ${one} og ${none}`);
  if (!(await lockBtn.isDisabled())) fail('mus: låseknappen er tændt med kun ét par');
  if (!/3/.test(hint)) fail(`mus: hinten siger ikke, at der mangler 3 ("${hint}")`);
  // vent til tiden er gået: det halve svar skal låses af sig selv
  await page.waitForTimeout(6500);
  const lock = bag.locks[bag.locks.length - 1];
  const value = lock ? JSON.parse(lock.split(' ')[1]) : null;
  if (!value || JSON.stringify(value) !== '[0,null,null,null]') fail(`mus/delvist: forventede [0,null,null,null] ved tidsudløb, fik ${lock}`);
  else ok(`mus: træk, løsn og klik-klik virker; lås slukket ved 1 par ("${hint}"); ved tidsudløb sendes ${JSON.stringify(value)} → ${judge(q, value).label}`);
  if (bag.errors.length) fail('konsolfejl: ' + bag.errors.join(' | '));
  await ctx.close();
}

/** Alle visninger skal være uden konsolfejl. */
async function viewsClean(browser) {
  const views = [];
  for (const id of ids) {
    views.push([`view=phone&m=pairs&q=${id}&t=4`, 'phone']);
    views.push([`view=phone&m=pairs&q=${id}&t=6&locked=1`, 'phone']);
    views.push([`view=mine&m=pairs&q=${id}&ans=right`, 'phone']);
    views.push([`view=mine&m=pairs&q=${id}&ans=wrong`, 'phone']);
    views.push([`view=tv-ask&m=pairs&q=${id}&t=4`, 'tv']);
    for (const p of [0, 1, 8, 30]) views.push([`view=tv-reveal&m=pairs&q=${id}&players=${p}&fact=auto`, 'tv']);
  }
  const phone = await browser.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const tv = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  let bad = 0;
  for (const [qs, kind] of views) {
    const page = await (kind === 'tv' ? tv : phone).newPage();
    const bag = { errors: [], locks: [] };
    watch(page, bag);
    await page.goto(`${BASE}/dev.html?${qs}`);
    await page.waitForTimeout(qs.includes('tv-reveal') ? 1200 : 500);
    if (bag.errors.length) {
      bad += 1;
      fail(`${qs}: ${bag.errors.join(' | ')}`);
    }
    await page.close();
  }
  if (!bad) ok(`${views.length} visninger uden konsolfejl`);
  await phone.close();
  await tv.close();
}

const browser = await chromium.launch();
try {
  console.log(`Serpentinerne (pairs) — ${ids.length} spørgsmål mod ${BASE}`);
  for (const id of ids) await solveOne(browser, id);
  // Små skærme: samme gennemspilning i de to lave layouts
  for (const vp of SMALL) for (const id of SMALL_IDS) await solveOne(browser, id, vp);
  await mouseAndPartial(browser);
  await viewsClean(browser);
} finally {
  await browser.close();
}
if (failures) {
  console.log(`\n${failures} fejl`);
  process.exit(1);
}
console.log('\nAlt i orden.');
