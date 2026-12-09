// E2E for "Danmarkskortet" (map): sætter nålen på facit for ALLE map-spørgsmål i harnessen med rigtige
// touch-hændelser (CDP Input.dispatchTouchEvent → Pointer Events: tryk + træk), låser, fanger [onLock]-loggen
// og tjekker value-formatet ({ lat, lon } med højst 4 decimaler) og bedømmelsen mod judge.js.
// Afprøver også: fat i nålen + relativ flytning, luppen under træk, piletasterne (tastatur), musen,
// kortets kanter (Skagen, Gedser, Blåvand, Rønne i Bornholm-rammen) og 0 konsolfejl i alle visninger.
//
// Kør:  node tools/dev-server.mjs --port 8113 --quiet &   og så   node tests/e2e/mech-map.mjs
// (BASE_URL=… for en anden server; SHOTS=/sti for at gemme skærmbilleder midt i trækket)
import { createRequire } from 'node:module';
import { judge, distanceKm } from '../../site/js/game/judge.js';
import { QUESTIONS } from '../../site/data/questions.js';
import { SAMPLES } from '../../site/data/samples.js';
import { findQuestion } from '../../site/js/dev/fake.js';
import { VIEW, project } from '../../site/data/dkmap.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const BASE = (process.env.BASE_URL || 'http://localhost:8113').replace(/\/$/, '');
const SHOTS = process.env.SHOTS || '';

const ids = [...SAMPLES, ...QUESTIONS].filter((q) => q.type === 'map').map((q) => q.id);
ids.push('long');

let failures = 0;
const fail = (msg) => {
  failures += 1;
  console.log('  ✗ ' + msg);
};
const ok = (msg) => console.log('  ✓ ' + msg);

function watch(page, bag) {
  page.on('console', (m) => {
    const t = m.text();
    if (m.type() === 'error' || m.type() === 'warning') bag.errors.push(t);
    if (t.startsWith('[onLock]')) bag.locks.push(t);
  });
  page.on('pageerror', (e) => bag.errors.push('pageerror: ' + e.message));
}

const parseLock = (line) => JSON.parse(line.replace(/^\[onLock\]\s*/, '').replace(/\s+-?\d+$/, '').replace(/\s+null$/, ''));
const decimalsOk = (v) => [v.lat, v.lon].every((n) => typeof n === 'number' && Number.isFinite(n) && Math.round(n * 1e4) / 1e4 === n);

async function mapBox(page) {
  return page.$eval('.m-map-in .m-map-box', (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  });
}
const toScreen = (box, lat, lon) => {
  const p = project(lat, lon);
  return { x: box.x + (p.x / VIEW.w) * box.w, y: box.y + (p.y / VIEW.h) * box.h };
};

async function touchDrag(cdp, page, from, to, { steps = 12, shot = '' } = {}) {
  const pt = (x, y) => [{ x, y, id: 1, radiusX: 6, radiusY: 6, force: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(from.x, from.y) });
  let loupe = false;
  for (let i = 1; i <= steps; i += 1) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps) });
    await page.waitForTimeout(16);
    if (i === Math.ceil(steps / 2)) {
      await page.waitForTimeout(120);
      loupe = await page.$eval('.m-map-loupe', (el) => el.classList.contains('is-on') && getComputedStyle(el).opacity > 0.5);
      if (shot) await page.screenshot({ path: shot });
    }
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(500);
  return loupe;
}

async function lockAndRead(page, bag) {
  await page.click('.k-pa-foot .k-btn');
  await page.waitForTimeout(250);
  return bag.locks.length ? parseLock(bag.locks[bag.locks.length - 1]) : null;
}

/** Sæt nålen på facit med touch og lås. */
async function solveOne(browser, id, viewport = { width: 390, height: 844 }) {
  const q = findQuestion('map', id);
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const bag = { errors: [], locks: [] };
  watch(page, bag);
  await page.goto(`${BASE}/dev.html?view=phone&m=map&q=${id}&t=4&freeze=1`);
  await page.waitForSelector('.m-map-in .m-map-box');
  await page.waitForTimeout(400);
  const cdp = await ctx.newCDPSession(page);
  const box = await mapBox(page);
  const target = toScreen(box, q.lat, q.lon);
  // 1) tryk et stykke fra facit, træk derhen (nålen sættes under fingeren og følger relativt)
  // (startpunktet ligger altid inde på kortet: mod midten fra facit)
  const sx = target.x < box.x + box.w / 2 ? 26 : -26;
  const sy = target.y < box.y + box.h / 2 ? 34 : -34;
  const start = { x: target.x + sx, y: target.y + sy };
  const shot = SHOTS && id === ids[0] ? `${SHOTS}/e2e-midt-i-traek.png` : '';
  const loupe = await touchDrag(cdp, page, start, target, { shot });
  if (!loupe) fail(`${id}: luppen viste sig ikke under trækket`);
  // 2) fat i nålen og træk den lidt væk og tilbage igen (relativ flytning)
  const grabbed = await touchDrag(cdp, page, target, { x: target.x + 20, y: target.y - 15 }, { steps: 6 });
  if (!grabbed) fail(`${id}: luppen viste sig ikke ved fat i nålen`);
  await touchDrag(cdp, page, { x: target.x + 20, y: target.y - 15 }, target, { steps: 6 });
  const v = await lockAndRead(page, bag);
  if (!v || !decimalsOk(v)) fail(`${id}: forkert value ${JSON.stringify(v)}`);
  else {
    const km = distanceKm(v.lat, v.lon, q.lat, q.lon);
    const j = judge(q, v);
    if (km > 2) fail(`${id}: nålen landede ${km.toFixed(2)} km fra facit`);
    else if (!j.correct || j.acc !== 1) fail(`${id}: judge ${JSON.stringify(j)}`);
    else ok(`${id} (${q.place}): ${km.toFixed(2)} km fra facit → ${j.label}, acc ${j.acc}`);
  }
  const locked = await page.$eval('.m-map-in', (el) => el.classList.contains('is-locked'));
  if (!locked) fail(`${id}: kortet er ikke låst efter "Sæt nålen"`);
  if (bag.errors.length) fail(`${id}: konsolfejl ${bag.errors.join(' | ')}`);
  await ctx.close();
}

/** Kanterne: Skagen, Gedser, Blåvand, Rønne (Bornholm-rammen) — på den mindste mobil. */
async function edges(browser) {
  const pts = [['Skagen', 57.744, 10.633], ['Gedser', 54.575, 11.926], ['Blåvandshuk', 55.558, 8.083], ['Rønne', 55.101, 14.706], ['Christiansø', 55.32, 15.187]];
  const ctx = await browser.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const bag = { errors: [], locks: [] };
  watch(page, bag);
  const cdp = await ctx.newCDPSession(page);
  for (const [name, lat, lon] of pts) {
    bag.locks.length = 0;
    await page.goto(`${BASE}/dev.html?view=phone&m=map&q=long&t=4&freeze=1`);
    await page.waitForSelector('.m-map-in .m-map-box');
    await page.waitForTimeout(300);
    const box = await mapBox(page);
    const t = toScreen(box, lat, lon);
    await touchDrag(cdp, page, t, t, { steps: 2 });
    const v = await lockAndRead(page, bag);
    const km = v ? distanceKm(v.lat, v.lon, lat, lon) : Infinity;
    if (km > 3) fail(`kant ${name}: ${km.toFixed(2)} km væk (${JSON.stringify(v)})`);
    else ok(`kant ${name} (360×640, kort ${Math.round(box.w)}×${Math.round(box.h)} px): ét tryk → ${km.toFixed(2)} km`);
  }
  // Bornholm-rammens trykflade
  await page.goto(`${BASE}/dev.html?view=phone&m=map&q=long&t=4&freeze=1`);
  await page.waitForSelector('.m-map-in .m-map-box');
  const inset = await page.$eval('.m-map-in .m-map-inset', (el) => {
    const r = el.getBoundingClientRect();
    return { w: r.width, h: r.height };
  });
  if (inset.w < 50 || inset.h < 56) fail(`Bornholm-rammen er kun ${inset.w.toFixed(0)}×${inset.h.toFixed(0)} px`);
  else ok(`Bornholm-rammen er ${inset.w.toFixed(0)}×${inset.h.toFixed(0)} px på 360×640 med langt spørgsmål`);
  if (bag.errors.length) fail(`kanter: konsolfejl ${bag.errors.join(' | ')}`);
  await ctx.close();
}

/** Tastatur og mus (solo på computer). */
async function keyboardAndMouse(browser) {
  const q = findQuestion('map', 'politik-16');
  const ctx = await browser.newContext({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const bag = { errors: [], locks: [] };
  watch(page, bag);
  await page.goto(`${BASE}/dev.html?view=phone&m=map&q=politik-16&t=4&freeze=1`);
  await page.waitForSelector('.m-map-in .m-map-box');
  await page.waitForTimeout(300);
  await page.focus('.m-map-in .m-map-box');
  await page.keyboard.press('ArrowRight');
  for (let i = 0; i < 4; i += 1) await page.keyboard.press('ArrowUp');
  const hasPin = await page.$('.m-map-in .m-map-pin');
  if (!hasPin) fail('tastatur: piletasterne satte ingen nål');
  else ok('tastatur: piletasterne sætter og flytter nålen');
  // mus: klik på facit og lås
  const box = await mapBox(page);
  const t = toScreen(box, q.lat, q.lon);
  await page.mouse.move(t.x + 30, t.y + 30);
  await page.mouse.down();
  await page.mouse.move(t.x + 10, t.y + 10, { steps: 4 });
  await page.mouse.move(t.x, t.y, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  const v = await lockAndRead(page, bag);
  const km = v ? distanceKm(v.lat, v.lon, q.lat, q.lon) : Infinity;
  if (km > 2) fail(`mus: ${km.toFixed(2)} km fra facit`);
  else ok(`mus: træk med musen → ${km.toFixed(2)} km fra facit (${JSON.stringify(v)})`);
  if (bag.errors.length) fail(`tastatur/mus: konsolfejl ${bag.errors.join(' | ')}`);
  await ctx.close();
}

/** Alle visninger uden konsolfejl. */
async function views(browser) {
  const list = [];
  for (const id of ids) {
    list.push([`phone ${id}`, `view=phone&m=map&q=${id}&t=4`, 390, 844]);
    list.push([`phone låst ${id}`, `view=phone&m=map&q=${id}&t=6&locked=1`, 360, 640]);
    list.push([`mine ${id}`, `view=mine&m=map&q=${id}&ans=${id.length % 2 ? 'right' : 'wrong'}`, 375, 667]);
    list.push([`tv-ask ${id}`, `view=tv-ask&m=map&q=${id}&t=2`, 1280, 720]);
    for (const n of [0, 1, 8, 30]) list.push([`tv-reveal ${id} ${n}`, `view=tv-reveal&m=map&q=${id}&players=${n}&fact=auto`, 1920, 1080]);
  }
  list.push(['mine none', 'view=mine&m=map&q=politik-16&ans=none', 390, 844]);
  list.push(['phone liggende', 'view=phone&m=map&q=politik-16&t=4', 844, 390]);
  let bad = 0;
  for (const [name, qs, w, h] of list) {
    const mobile = !qs.startsWith('view=tv');
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile });
    const page = await ctx.newPage();
    const bag = { errors: [], locks: [] };
    watch(page, bag);
    await page.goto(`${BASE}/dev.html?${qs}`);
    await page.waitForTimeout(qs.includes('tv-reveal') ? 900 : 500);
    if (qs.includes('view=phone')) {
      const over = await page.evaluate(() => document.scrollingElement.scrollHeight > innerHeight + 1);
      if (over) bag.errors.push('siden kan scrolles');
    }
    if (bag.errors.length) {
      bad += 1;
      fail(`${name}: ${bag.errors.join(' | ')}`);
    }
    await ctx.close();
  }
  if (!bad) ok(`${list.length} visninger uden konsolfejl`);
}

/** Afsløringen er færdig inden revealMs (sidste element — byerne — er sat). */
async function revealTiming(browser) {
  const { MECHANICS } = await import('../../site/js/mechanics/index.js');
  const ms = MECHANICS.map.revealMs;
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/dev.html?view=tv-reveal&m=map&q=politik-16&players=8`);
  await page.waitForTimeout(ms - 500);
  const n = await page.$$eval('.m-map-city', (els) => els.length);
  const tags = await page.$$eval('.m-map-tag', (els) => els.length);
  if (!n || !tags) fail(`afsløringen er ikke færdig efter ${ms - 500} ms (byer ${n}, mærkater ${tags})`);
  else ok(`afsløringen er færdig før revealMs (${ms} ms)`);
  // mærkaterne holder sig inden for kortet
  const inside = await page.evaluate(() => {
    const box = document.querySelector('.m-map-box--tv').getBoundingClientRect();
    return Array.from(document.querySelectorAll('.m-map-tag-text')).every((el) => {
      const r = el.getBoundingClientRect();
      return r.left >= box.left - 1 && r.right <= box.right + 1;
    });
  });
  if (!inside) fail('en mærkat stikker ud over kortet');
  else ok('mærkaterne holder sig inden for kortet');
  await ctx.close();
}

const browser = await chromium.launch();
try {
  console.log('Danmarkskortet — sæt nålen på facit (touch, 390×844):');
  for (const id of ids) await solveOne(browser, id);
  console.log('Kanter og Bornholm (360×640):');
  await edges(browser);
  console.log('Tastatur og mus:');
  await keyboardAndMouse(browser);
  console.log('Afsløringen:');
  await revealTiming(browser);
  console.log('Visninger:');
  await views(browser);
} finally {
  await browser.close();
}
console.log(failures ? `\n${failures} fejl` : '\nAlt i orden.');
process.exit(failures ? 1 : 0);
