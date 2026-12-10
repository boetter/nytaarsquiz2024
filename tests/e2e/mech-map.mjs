// E2E for "Danmarkskortet" (map): sætter nålen på facit for ALLE map-spørgsmål i harnessen med rigtige
// touch-hændelser (CDP Input.dispatchTouchEvent → Pointer Events: tryk + træk), låser, fanger [onLock]-loggen
// og tjekker value-formatet ({ lat, lon } med højst 4 decimaler) og bedømmelsen mod judge.js.
// Afprøver også: fat i nålen + relativ flytning, luppen under træk, piletasterne (tastatur), musen,
// kortets kanter (Skagen, Gedser, Blåvand, Rønne i Bornholm-rammen) og 0 konsolfejl i alle visninger.
// Små skærme: samme touch-flow på 375×520 (lav, is-short) og 375×440 (meget lav, is-short + is-tiny) for natur-03, kultur-02 og skaevt-04 –
// med krav om klasserne, samme facit-resultat, at kort/knap/trykpunkter ligger inde i skærmen og ikke er dækket, og 0 konsolfejl.
// Bred skærm: på tablet og computer står mobilens visning (og solo) som en kolonne – kortet og luppen skal blive inden for den
// og fylde den ud, også når telefonens sikre zone (efterlignet som polstring) gør rammen smallere. På en liggende mobil
// bruger både mobiludgaven og solo hele skærmen, og «Sæt nålen» skal kunne ses uden at rulle.
//
// Kør:  node tools/dev-server.mjs --port 8113 --quiet &   og så   node tests/e2e/mech-map.mjs
// (BASE_URL=… for en anden server; SHOTS=/sti for at gemme skærmbilleder midt i trækket;
//  SECTIONS=bred,kanter kører kun de nævnte afsnit: facit, smaa, kanter, tastatur, bred, afsloering, visninger)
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

/** Små skærme: elementet (sel) skal ligge helt inde i viewporten, og dets midte må ikke være dækket af noget uden for samme mekanik/knap. */
async function checkEl(page, sel, label) {
  const r = await page.$eval(sel, (e) => {
    const b = e.getBoundingClientRect();
    const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    return { l: b.left, t: b.top, r: b.right, b: b.bottom, vw: innerWidth, vh: innerHeight, same: !!hit && (hit === e || e.contains(hit) || hit.contains(e)), hit: hit ? String(hit.className.baseVal ?? hit.className) : null };
  });
  const bad = [];
  if (r.l < 0 || r.t < 0 || r.r > r.vw + 0.5 || r.b > r.vh + 0.5) bad.push(`${label} ligger uden for skærmen (${Math.round(r.l)},${Math.round(r.t)} til ${Math.round(r.r)},${Math.round(r.b)} i ${r.vw}×${r.vh})`);
  if (!r.same) bad.push(`${label} er dækket i midten af ${r.hit}`);
  return bad;
}
/** Små skærme: et trykpunkt (fingeren) skal ligge inde i viewporten og ramme kortet (eller noget i det), ikke noget der dækker det. */
async function checkPoint(page, pt, label) {
  const r = await page.evaluate(({ x, y }) => {
    const hit = document.elementFromPoint(x, y);
    return { vw: innerWidth, vh: innerHeight, in: !!hit && !!hit.closest('.m-map-in'), hit: hit ? String(hit.className.baseVal ?? hit.className) : null };
  }, pt);
  const bad = [];
  if (pt.x < 0 || pt.y < 0 || pt.x > r.vw || pt.y > r.vh) bad.push(`${label} (${Math.round(pt.x)},${Math.round(pt.y)}) ligger uden for skærmen ${r.vw}×${r.vh}`);
  if (!r.in) bad.push(`${label} (${Math.round(pt.x)},${Math.round(pt.y)}) rammer ikke kortet men ${r.hit}`);
  return bad;
}

async function lockAndRead(page, bag, small) {
  if (small) for (const m of await checkEl(page, '.k-pa-foot .k-btn', '"Sæt nålen"-knappen')) fail(`${small.tag}: ${m}`);
  await page.click('.k-pa-foot .k-btn');
  await page.waitForTimeout(250);
  return bag.locks.length ? parseLock(bag.locks[bag.locks.length - 1]) : null;
}

/** Sæt nålen på facit med touch og lås. */
async function solveOne(browser, id, viewport = { width: 390, height: 844 }, small = null) {
  const q = findQuestion('map', id);
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const bag = { errors: [], locks: [] };
  watch(page, bag);
  if (small) small.tag = `${id} @${viewport.width}×${viewport.height}`;
  await page.goto(`${BASE}/dev.html?view=phone&m=map&q=${id}&t=4&freeze=1`);
  await page.waitForSelector('.m-map-in .m-map-box');
  await page.waitForTimeout(400);
  const cdp = await ctx.newCDPSession(page);
  if (small) {
    const cls = await page.$eval('.k-pa', (e) => ({ short: e.classList.contains('is-short'), tiny: e.classList.contains('is-tiny') }));
    if (!cls.short || cls.tiny !== small.tiny) fail(`${small.tag}: .k-pa har is-short=${cls.short}, is-tiny=${cls.tiny} (ventede is-short og is-tiny=${small.tiny})`);
    else ok(`${small.tag}: .k-pa har is-short${small.tiny ? ' og is-tiny' : ' uden is-tiny'}`);
    for (const m of await checkEl(page, '.m-map-in .m-map-box', 'kortet')) fail(`${small.tag}: ${m}`);
  }
  const box = await mapBox(page);
  const target = toScreen(box, q.lat, q.lon);
  // 1) tryk et stykke fra facit, træk derhen (nålen sættes under fingeren og følger relativt)
  // (startpunktet ligger altid inde på kortet: mod midten fra facit)
  const sx = target.x < box.x + box.w / 2 ? 26 : -26;
  const sy = target.y < box.y + box.h / 2 ? 34 : -34;
  const start = { x: target.x + sx, y: target.y + sy };
  const shot = SHOTS && id === ids[0] ? `${SHOTS}/e2e-midt-i-traek.png` : '';
  const pointCheck = async (pt, label) => { if (small) for (const m of await checkPoint(page, pt, label)) fail(`${small.tag}: ${m}`); };
  await pointCheck(start, 'startpunktet (første tryk)');
  const loupe = await touchDrag(cdp, page, start, target, { shot });
  if (!loupe) fail(`${id}: luppen viste sig ikke under trækket`);
  // 2) fat i nålen og træk den lidt væk og tilbage igen (relativ flytning)
  await pointCheck(target, 'nålen (fat i nålen)');
  const grabbed = await touchDrag(cdp, page, target, { x: target.x + 20, y: target.y - 15 }, { steps: 6 });
  if (!grabbed) fail(`${id}: luppen viste sig ikke ved fat i nålen`);
  await pointCheck({ x: target.x + 20, y: target.y - 15 }, 'nålen (anden flytning)');
  await touchDrag(cdp, page, { x: target.x + 20, y: target.y - 15 }, target, { steps: 6 });
  const v = await lockAndRead(page, bag, small);
  if (!v || !decimalsOk(v)) fail(`${id}: forkert value ${JSON.stringify(v)}`);
  else {
    const km = distanceKm(v.lat, v.lon, q.lat, q.lon);
    const j = judge(q, v);
    if (km > 2) fail(`${id}: nålen landede ${km.toFixed(2)} km fra facit`);
    else if (!j.correct || j.acc !== 1) fail(`${id}: judge ${JSON.stringify(j)}`);
    else ok(`${small ? small.tag : id} (${q.place}): ${km.toFixed(2)} km fra facit → ${j.label}, acc ${j.acc}`);
  }
  const locked = await page.$eval('.m-map-in', (el) => el.classList.contains('is-locked'));
  if (!locked) fail(`${id}: kortet er ikke låst efter "Sæt nålen"`);
  if (bag.errors.length) fail(`${small ? small.tag : id}: konsolfejl ${bag.errors.join(' | ')}`);
  if (small && SHOTS) await page.screenshot({ path: `${SHOTS}/map-e2e-${id}-${viewport.width}x${viewport.height}.png` });
  await ctx.close();
}

/** Kanterne: Skagen, Gedser, Blåvand, Rønne (Bornholm-rammen) – på den mindste mobil. */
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

/**
 * Bred skærm: på tablet og computer står mobilens visning som en kolonne (.k-phone-root), der klipper sit indhold.
 * Kortet må brede sig ud til kolonnens kant, men ikke længere, og luppen skal blive inden for den under træk.
 */
async function wideColumn(browser) {
  // fill: kortet er bredde-begrænset og skal fylde kolonnen helt ud (ellers er "inden for" opfyldt af et for lille kort).
  // pad: efterligner telefonens sikre zone (hak, runde hjørner) som polstring på .k-phone-root – kortet skal blive inden for den.
  // column: false = liggende mobil, hvor visningen bruger hele skærmen (solo skal opføre sig som mobiludgaven).
  const cases = [
    { where: 'spil', w: 1024, h: 1366, fill: true },
    { where: 'solo', w: 1024, h: 1366, fill: true },
    { where: 'spil', w: 2560, h: 1440 },
    { where: 'spil', w: 768, h: 1024 },
    { where: 'spil', w: 1024, h: 1366, fill: true, pad: '24px 30px 20px 30px' },
    { where: 'spil', w: 844, h: 390, column: false, pad: '0px 47px 21px 47px' },
    // en overdrevent bred sikker zone: her er kortet bredde-begrænset, så det kun bliver inde, hvis polstringen er regnet med
    { where: 'spil', w: 844, h: 390, column: false, pad: '0px 120px' },
    { where: 'solo', w: 844, h: 390, column: false },
    { where: 'solo', w: 667, h: 375, column: false },
  ];
  for (const c of cases) {
    const { where, w, h } = c;
    const tag = `${where} ${w}×${h}${c.pad ? ` med sikker zone (${c.pad})` : ''}`;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const bag = { errors: [], locks: [] };
    watch(page, bag);
    if (c.pad) {
      await page.addInitScript((pad) => {
        const add = () => {
          const st = document.createElement('style');
          st.textContent = `.k-phone-root{padding:${pad} !important}`;
          document.head.appendChild(st);
        };
        if (document.head) add();
        else document.addEventListener('DOMContentLoaded', add);
      }, c.pad);
    }
    await page.goto(`${BASE}/${where}.html?demo=ask&type=map&freeze=1`);
    await page.waitForSelector('.m-map-in .m-map-box');
    await page.waitForTimeout(1200);
    const measure = () => page.evaluate(() => {
      const root = document.querySelector('.k-phone-root');
      const rr = root.getBoundingClientRect();
      const cs = getComputedStyle(root);
      const px = (v) => parseFloat(v) || 0;
      const L = rr.left + root.clientLeft;
      const T = rr.top + root.clientTop;
      // rammen er rodens indre: polstringen er den sikre zone
      const frame = { l: L + px(cs.paddingLeft), t: T + px(cs.paddingTop), r: L + root.clientWidth - px(cs.paddingRight), b: T + root.clientHeight - px(cs.paddingBottom) };
      const rect = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { l: r.left, t: r.top, r: r.right, b: r.bottom };
      };
      const main = document.querySelector('.ph-main');
      return {
        vw: innerWidth, vh: innerHeight, frame, rootW: rr.width,
        box: rect('.m-map-in .m-map-box'), hint: rect('.m-map-hint-in'), loupe: rect('.m-map-loupe.is-on'),
        lock: rect('.k-pa-foot .k-btn'), pa: rect('.k-pa'),
        scroll: main ? main.scrollHeight - main.clientHeight : 0,
      };
    });
    const inside = (a, f) => !!a && a.l >= f.l - 0.5 && a.r <= f.r + 0.5 && a.t >= f.t - 0.5 && a.b <= f.b + 0.5;
    const fmt = (a) => (a ? `${Math.round(a.l)}–${Math.round(a.r)} × ${Math.round(a.t)}–${Math.round(a.b)}` : 'mangler');
    const before = failures;
    const m = await measure();
    const fw = m.frame.r - m.frame.l;
    if (c.column === false) {
      // liggende mobil: hele skærmen, intet klippet og intet, der skal rulles frem
      if (m.rootW < m.vw - 1) fail(`${tag}: visningen bruger ikke hele skærmens bredde (${Math.round(m.rootW)} px af ${m.vw})`);
      if (!inside(m.pa, m.frame)) fail(`${tag}: spørgsmålsfladen (${fmt(m.pa)}) stikker ud over rammen (${fmt(m.frame)})`);
      if (!inside(m.lock, m.frame)) fail(`${tag}: knappen «Sæt nålen» (${fmt(m.lock)}) ligger ikke inde i rammen (${fmt(m.frame)})`);
      if (m.scroll > 1) fail(`${tag}: spørgsmålet skal rulles ${m.scroll} px for at blive set`);
    } else if (fw > m.vw - 40) fail(`${tag}: visningen står ikke som en kolonne (${Math.round(fw)} px bred i et ${m.vw} px bredt vindue)`);
    if (!inside(m.box, m.frame)) fail(`${tag}: kortet (${fmt(m.box)}) stikker ud over rammen (${fmt(m.frame)})`);
    if (!inside(m.hint, m.frame)) fail(`${tag}: hjælpeteksten (${fmt(m.hint)}) stikker ud over rammen (${fmt(m.frame)})`);
    if (c.fill && m.box && Math.abs(m.box.r - m.box.l - fw) > 1.5) fail(`${tag}: kortet (${Math.round(m.box.r - m.box.l)} px) fylder ikke kolonnen ud (${Math.round(fw)} px)`);
    // træk nålen ud til kortets sider og hjørner: luppen skal følge med uden at forlade rammen
    const b = m.box;
    await page.mouse.move((b.l + b.r) / 2, (b.t + b.b) / 2);
    await page.mouse.down();
    for (const [name, x, y] of [['venstre kant', b.l + 3, (b.t + b.b) / 2], ['øverste venstre hjørne', b.l + 3, b.t + 3], ['øverste højre hjørne', b.r - 3, b.t + 3], ['højre kant', b.r - 3, (b.t + b.b) / 2]]) {
      await page.mouse.move(x, y, { steps: 5 });
      await page.waitForTimeout(200);
      const d = await measure();
      if (!d.loupe) fail(`${tag}: luppen vises ikke under træk (${name})`);
      else if (!inside(d.loupe, d.frame)) fail(`${tag}: luppen (${fmt(d.loupe)}) forlader rammen (${fmt(d.frame)}) ved ${name}`);
    }
    await page.mouse.up();
    if (bag.errors.length) fail(`${tag}: konsolfejl ${bag.errors.join(' | ')}`);
    if (failures === before) ok(`${tag}: kortet (${Math.round(b.r - b.l)} px) og luppen holder sig inden for rammen (${Math.round(fw)} px)${c.fill ? ' og fylder den ud' : ''}`);
    await ctx.close();
  }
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

/** Afsløringen er færdig inden revealMs (sidste element – byerne – er sat). */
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

const NAMES = ['facit', 'smaa', 'kanter', 'tastatur', 'bred', 'afsloering', 'visninger'];
const SECTIONS = (process.env.SECTIONS || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
const unknown = SECTIONS.filter((x) => !NAMES.includes(x));
if (unknown.length) {
  // et fejlstavet afsnit må ikke ende som en grøn kørsel, der intet har tjekket
  console.error(`Ukendt afsnit i SECTIONS: ${unknown.join(', ')} (vælg blandt ${NAMES.join(', ')})`);
  process.exit(2);
}
const want = (name) => !SECTIONS.length || SECTIONS.includes(name);
const browser = await chromium.launch();
try {
  if (want('facit')) {
    console.log('Danmarkskortet – sæt nålen på facit (touch, 390×844):');
    for (const id of ids) await solveOne(browser, id);
  }
  if (want('smaa')) {
    console.log('Små skærme – lav (375×520) og meget lav (375×440) ramme:');
    for (const id of ['natur-03', 'kultur-02', 'skaevt-04']) {
      if (!ids.includes(id)) { fail(`${id}: findes ikke som map-spørgsmål`); continue; }
      await solveOne(browser, id, { width: 375, height: 520 }, { tiny: false });
      await solveOne(browser, id, { width: 375, height: 440 }, { tiny: true });
    }
  }
  if (want('kanter')) {
    console.log('Kanter og Bornholm (360×640):');
    await edges(browser);
  }
  if (want('tastatur')) {
    console.log('Tastatur og mus:');
    await keyboardAndMouse(browser);
  }
  if (want('bred')) {
    console.log('Bred skærm – kolonnen på tablet og computer:');
    await wideColumn(browser);
  }
  if (want('afsloering')) {
    console.log('Afsløringen:');
    await revealTiming(browser);
  }
  if (want('visninger')) {
    console.log('Visninger:');
    await views(browser);
  }
} finally {
  await browser.close();
}
console.log(failures ? `\n${failures} fejl` : '\nAlt i orden.');
process.exit(failures ? 1 : 0);
