// E2E for "Kransekagen" (order): løser ALLE order-spørgsmål i harnessen med rigtige
// touch-træk (CDP Input.dispatchTouchEvent → Pointer Events) og ▲▼-knapperne, låser,
// fanger [onLock]-loggen og tjekker value-formatet mod judge.js. Tjekker også, at
// "første berøring" melder startrækkefølgen som kladde, og at alle visninger er uden konsolfejl.
//
// Kør:  node tools/dev-server.mjs --port 8112 --quiet &   og så   node tests/e2e/mech-order.mjs
// (BASE_URL=… for en anden server; SHOTS=/sti for at gemme skærmbilleder midt i trækket)
import { createRequire } from 'node:module';
import { judge } from '../../site/js/game/judge.js';
import { QUESTIONS } from '../../site/data/questions.js';
import { SAMPLES } from '../../site/data/samples.js';
import { findQuestion } from '../../site/js/dev/fake.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const BASE = (process.env.BASE_URL || 'http://localhost:8112').replace(/\/$/, '');
const SHOTS = process.env.SHOTS || '';

const ids = [...SAMPLES, ...QUESTIONS].filter((q) => q.type === 'order').map((q) => q.id);
ids.push('long');
const SMALL_IDS = ['royal-10', 'politik-12', 'verden-13'];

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

/** Ringenes nuværende rækkefølge (top → bund) læst fra DOM'en. */
async function readOrder(page) {
  return page.$$eval('.m-order-in .m-order-slot', (els) => {
    const pairs = els.map((el) => [Number(el.style.getPropertyValue('--slot')), Number(el.getAttribute('data-item'))]);
    pairs.sort((a, b) => a[0] - b[0]);
    return pairs.map((p) => p[1]);
  });
}

async function ringBox(page, item) {
  return page.$eval(`.m-order-in .m-order-slot[data-item="${item}"] .m-order-text`, (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
}

/** Rigtigt touch-træk i små skridt. */
async function touchDrag(cdp, page, from, to, { steps = 14, shotAt = -1, shotPath = '' } = {}) {
  const pt = (x, y) => [{ x, y, id: 1, radiusX: 6, radiusY: 6, force: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(from.x, from.y) });
  for (let i = 1; i <= steps; i += 1) {
    const x = from.x + ((to.x - from.x) * i) / steps;
    const y = from.y + ((to.y - from.y) * i) / steps;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(x, y) });
    await page.waitForTimeout(16);
    if (i === shotAt && shotPath) {
      await page.waitForTimeout(250);
      await page.screenshot({ path: shotPath });
    }
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(520);
}

async function solveOne(browser, qid, vp = null) {
  const id = vp ? `${qid} @${vp.w}x${vp.h}` : qid;
  const q = findQuestion('order', qid);
  const n = q.items.length;
  const ctx = await browser.newContext({ viewport: { width: vp ? vp.w : 390, height: vp ? vp.h : 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const bag = { errors: [], locks: [] };
  watch(page, bag);
  await page.goto(`${BASE}/dev.html?view=phone&m=order&q=${qid}&t=4&freeze=1`);
  await page.waitForSelector('.m-order-in .m-order-slot');
  await page.waitForTimeout(400);
  if (vp) await checkFrameClasses(page, id, vp);
  const cdp = await ctx.newCDPSession(page);

  const start = await readOrder(page);
  if (start.every((v, i) => v === i)) fail(`${id}: startrækkefølgen er den rigtige`);
  const lockBtn = page.locator('.k-pa-foot button');
  const slotSel = (k) => `.m-order-in .m-order-slot[data-item="${k}"]`;
  if (!(await lockBtn.isDisabled())) fail(`${id}: låseknappen er tændt før første berøring`);

  // Løs: de første ringe med træk, resten med ▲-knappen
  let usedDrag = 0;
  let usedBtn = 0;
  for (let k = 0; k < n; k += 1) {
    let cur = await readOrder(page);
    let j = cur.indexOf(k);
    if (j === k) continue;
    if (k < Math.ceil(n / 2)) {
      const a = await ringBox(page, k);
      const b = await ringBox(page, cur[k]);
      if (vp) {
        await checkReachable(page, `${slotSel(k)} .m-order-text`, `ring ${k} (trækkes)`, id, '.m-order-in');
        await checkPointInside(page, { x: a.x + 6, y: b.y }, `slippunkt for ring ${k}`, id);
      }
      const shot = SHOTS && usedDrag === 0 ? `${SHOTS}/order-phone-drag-${qid}.png` : '';
      await touchDrag(cdp, page, a, { x: a.x + 6, y: b.y }, { shotAt: 10, shotPath: shot });
      usedDrag += 1;
    } else {
      while (j > k) {
        if (vp) await checkReachable(page, `${slotSel(k)} button[aria-label="Flyt op"]`, `▲-knap på ring ${k}`, id, '.m-order-in');
        await page.locator(`.m-order-in .m-order-slot[data-item="${k}"] button[aria-label="Flyt op"]`).tap();
        await page.waitForTimeout(80);
        usedBtn += 1;
        cur = await readOrder(page);
        j = cur.indexOf(k);
      }
    }
    cur = await readOrder(page);
    if (cur.indexOf(k) !== k) fail(`${id}: ring ${k} kom ikke på plads (rækkefølge ${cur.join(',')})`);
  }
  const final = await readOrder(page);
  if (await lockBtn.isDisabled()) fail(`${id}: låseknappen er slukket efter flytning`);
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
    const okFormat = Array.isArray(value) && value.length === n && value.every((v, i) => v === final[i]);
    if (!okFormat) fail(`${id}: value ${JSON.stringify(value)} matcher ikke tårnet ${final.join(',')}`);
    else if (!j.correct) fail(`${id}: judge siger ikke rigtigt: ${JSON.stringify(j)}`);
    else ok(`${id}: [${value}] → ${j.label} (træk ${usedDrag}, knaptryk ${usedBtn})`);
  }
  if (bag.errors.length) fail(`${id}: konsolfejl: ${bag.errors.join(' | ')}`);
  await ctx.close();
}

/** Et tryk uden flytning melder startrækkefølgen som kladde. */
async function tapLocksStart(browser) {
  const id = ids[0];
  const q = findQuestion('order', id);
  const ctx = await browser.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const bag = { errors: [], locks: [] };
  watch(page, bag);
  await page.goto(`${BASE}/dev.html?view=phone&m=order&q=${id}&t=4&freeze=1`);
  await page.waitForSelector('.m-order-in .m-order-slot');
  await page.waitForTimeout(300);
  const start = await readOrder(page);
  const a = await ringBox(page, start[1]);
  await page.touchscreen.tap(a.x, a.y);
  await page.waitForTimeout(200);
  const lockBtn = page.locator('.k-pa-foot button');
  if (await lockBtn.isDisabled()) fail('tryk uden flytning tændte ikke låseknappen');
  await lockBtn.tap();
  await page.waitForTimeout(200);
  const lock = bag.locks[bag.locks.length - 1];
  const value = lock ? JSON.parse(lock.split(' ')[1]) : null;
  if (!value || value.join() !== start.join()) fail(`tryk uden flytning: forventede [${start}], fik ${lock}`);
  else ok(`tryk uden flytning → kladde = startrækkefølgen [${value}] (${judge(q, value).label})`);
  if (bag.errors.length) fail('konsolfejl: ' + bag.errors.join(' | '));
  await ctx.close();
}

/** Alle visninger skal være uden konsolfejl. */
async function viewsClean(browser) {
  const views = [];
  for (const id of ids) {
    views.push([`view=phone&m=order&q=${id}&t=4`, 'phone']);
    views.push([`view=phone&m=order&q=${id}&t=6&locked=1`, 'phone']);
    views.push([`view=mine&m=order&q=${id}&ans=right`, 'phone']);
    views.push([`view=mine&m=order&q=${id}&ans=wrong`, 'phone']);
    views.push([`view=tv-ask&m=order&q=${id}&t=4`, 'tv']);
    for (const p of [0, 1, 8, 30]) views.push([`view=tv-reveal&m=order&q=${id}&players=${p}&fact=auto`, 'tv']);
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
  console.log(`Kransekagen (order) — ${ids.length} spørgsmål mod ${BASE}`);
  for (const id of ids) await solveOne(browser, id);
  // Små skærme: samme gennemspilning i de to lave layouts
  for (const vp of SMALL) for (const id of SMALL_IDS) await solveOne(browser, id, vp);
  await tapLocksStart(browser);
  await viewsClean(browser);
} finally {
  await browser.close();
}
if (failures) {
  console.log(`\n${failures} fejl`);
  process.exit(1);
}
console.log('\nAlt i orden.');
