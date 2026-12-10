// E2E: "Champagneproppen" (pop) i harnessen.
// Kør: node tools/dev-server.mjs --port 8114 --quiet &  BASE_URL=http://localhost:8114 node tests/e2e/mech-pop.mjs
// Tjekker: hammerslag (rigtige touch-tryk) får proppen af efter ca. 15 tryk; simuleret rysten (devicemotion) virker;
// trykket siver ved pause; iOS-tilladelsen (knappen "Slå ryst til", nej → "Hamr løs på flasken!"); tastatur (mellemrum + A–D);
// value = { choice: indeks i q.options, popMs } og judge enig; ingen kladde, hvis tiden løber ud før proppen;
// strimlerne ≥ 56 px høje; og 0 konsolfejl i alle visninger (mobil, mine, TV-ask 0/8, TV-reveal 0/1/8/30).
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const BASE = (process.env.BASE_URL || 'http://localhost:8114').replace(/\/$/, '');

const { MECHANICS } = await import('../../site/js/mechanics/index.js');
const { mcOrder } = await import('../../site/js/mechanics/mc.js');
const { createPressure } = await import('../../site/js/mechanics/pop.js');
const { SAMPLES } = await import('../../site/data/samples.js');
const { QUESTIONS } = await import('../../site/data/questions.js');
const m = MECHANICS.pop;
const SEED = 'DEV#1';

let failures = 0;
const fail = (msg) => { failures += 1; console.log('  ✗ ' + msg); };
const ok = (msg) => console.log('  ✓ ' + msg);

// ---------------------------------------------------------------------------
console.log('Trykmodellen (Node)');
{
  const p = createPressure();
  let taps = 0;
  for (let t = 0; p.p < 1 && taps < 40; t += 150) { p.tick(t, 0.15); p.tap(t); taps += 1; }
  if (taps < 13 || taps > 17) fail(`hurtige tryk: ${taps} (ventede ca. 15)`);
  else ok(`${taps} hurtige tryk (150 ms imellem) får proppen af`);
  const s = createPressure();
  let ms = 0;
  // energisk rysten: |a| svinger 0..24 m/s² (sinus, 4 Hz), 60 Hz
  while (s.p < 1 && ms < 10000) { const a = Math.abs(Math.sin(ms / 1000 * Math.PI * 8)) * 24; s.shake(a, 1 / 60, ms); ms += 1000 / 60; }
  if (ms < 2000 || ms > 4500) fail(`energisk rysten: ${Math.round(ms)} ms (ventede ca. 3 s)`);
  else ok(`energisk rysten (|a| 0–24 m/s²) får proppen af på ${(ms / 1000).toFixed(1)} s`);
  const l = createPressure();
  for (let k = 0; k < 7; k += 1) l.tap(0);
  const before = l.p;
  for (let t = 0; t < 3000; t += 100) l.tick(t + 100, 0.1);
  if (!(l.p < before - 0.2)) fail(`udsivning: ${before.toFixed(2)} → ${l.p.toFixed(2)}`);
  else ok(`trykket siver ved pause: ${before.toFixed(2)} → ${l.p.toFixed(2)} på 3 s`);
}

const browser = await chromium.launch();
const errors = [];
function watch(page, label) {
  page.on('console', (msg) => { if (msg.type() === 'error' || msg.type() === 'warning') errors.push(`${label}: ${msg.text()}`); });
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
}
async function phone(w = 390, h = 844, init) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  if (init) await ctx.addInitScript(init);
  return { ctx, page: await ctx.newPage() };
}
function lockLog(page) {
  const locks = [];
  page.on('console', (msg) => {
    const t = msg.text();
    if (t.startsWith('[onLock]')) locks.push(JSON.parse(t.slice(9, t.lastIndexOf(' '))));
  });
  return locks;
}
async function checkStrips(page, label) {
  const hs = await page.$$eval('.m-pop-in .m-pop-strip', (els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
  if (hs.length !== 4) fail(`${label}: ${hs.length} strimler`);
  else if (Math.min(...hs) < 56) fail(`${label}: strimler kun ${Math.min(...hs)} px høje`);
  const scroll = await page.evaluate(() => document.documentElement.scrollHeight > innerHeight + 1);
  if (scroll) fail(`${label}: siden kan scrolle`);
  return Math.min(...hs);
}

const ids = [...SAMPLES.filter((q) => q.type === 'pop').map((q) => q.id), 'long', ...QUESTIONS.filter((q) => q.type === 'pop').map((q) => q.id)];
const qById = (id) => (id === 'long' ? SAMPLES.find((q) => q.type === 'pop') : SAMPLES.concat(QUESTIONS).find((q) => q.id === id));
const sizes = [[390, 844], [360, 640], [375, 667]];

// Tjek til de lave skærme: elementet ligger helt i viewporten, og intet andet dækker trykpunktet.
async function checkReach(page, loc, p, label, tag) {
  const bb = await loc.boundingBox();
  const vp = page.viewportSize();
  if (!bb || bb.x < -0.5 || bb.y < -0.5 || bb.x + bb.width > vp.width + 0.5 || bb.y + bb.height > vp.height + 0.5) {
    fail(`${tag}: ${label} ligger ikke helt i viewporten (${bb ? [bb.x, bb.y, bb.width, bb.height].map(Math.round).join(',') : 'ingen boks'} i ${vp.width}×${vp.height})`);
    return false;
  }
  const hit = await loc.evaluate((el, pt) => {
    const top = document.elementFromPoint(pt.x, pt.y);
    return !!top && (el === top || el.contains(top) || top.contains(el)) && !!top.closest('.m-pop-in');
  }, p);
  if (!hit) {
    const what = await page.evaluate((pt) => { const t = document.elementFromPoint(pt.x, pt.y); return t ? t.tagName + '.' + t.className : 'intet'; }, p);
    fail(`${tag}: ${label} er dækket af ${what} i trykpunktet (${Math.round(p.x)}, ${Math.round(p.y)})`);
    return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Ét forløb på telefonen: hammerslag → prop → tryk på strimmel nr. `pick`.
// `layout`: undefined = normal ramme; 'low' (is-short) eller 'tiny' (is-short + is-tiny) = små skærme.
async function popPhoneFlow(id, w, h, pick, layout) {
  const q = qById(id);
  const tag = `${id} @${w}×${h}`;
  const errBefore = errors.length;
  const { ctx, page } = await phone(w, h);
  watch(page, `phone ${id}`);
  const locks = lockLog(page);
  await page.goto(`${BASE}/dev.html?view=phone&m=pop&q=${id}&t=1`);
  await page.waitForSelector('.m-pop-in');
  await page.waitForTimeout(400);
  if (layout) {
    const cls = await page.$eval('.k-pa', (e) => ({ short: e.classList.contains('is-short'), tiny: e.classList.contains('is-tiny') }));
    const wantTiny = layout === 'tiny';
    if (!cls.short || cls.tiny !== wantTiny) fail(`${tag}: .k-pa har is-short=${cls.short} is-tiny=${cls.tiny} (ventede is-short og is-tiny=${wantTiny})`);
  }
  const area = page.locator('.m-pop-in');
  const box = await area.boundingBox();
  let taps = 0;
  while (!(await page.$('.m-pop-in.is-popped')) && taps < 40) {
    const p = { x: box.x + box.width / 2, y: box.y + box.height * 0.4 };
    if (layout && taps === 0 && !(await checkReach(page, area, p, 'hammerfladen (.m-pop-in)', tag))) break;
    await page.touchscreen.tap(p.x, p.y);
    taps += 1;
    await page.waitForTimeout(90);
  }
  if (taps < 12 || taps > 18) fail(`${id}: ${taps} tryk før proppen sprang`);
  if (locks.length) fail(`${id}: låste før der var valgt`);
  await page.waitForSelector('.m-pop-in .m-pop-strip');
  await page.waitForTimeout(1000);
  const minH = await checkStrips(page, tag);
  const strip = page.locator('.m-pop-in .m-pop-strip').nth(pick);
  if (layout) {
    const sb = await strip.boundingBox();
    if (sb) await checkReach(page, strip, { x: sb.x + sb.width / 2, y: sb.y + sb.height / 2 }, `strimmel ${pick + 1}`, tag);
  }
  await strip.tap();
  await page.waitForTimeout(300);
  const v = locks[0];
  const want = mcOrder(q, SEED)[pick];
  if (!v || v.choice !== want || typeof v.popMs !== 'number' || v.popMs < 1000 || v.popMs > 9000) fail(`${id}: onLock ${JSON.stringify(v)} (ventede choice ${want})`);
  else if (m.judge(q, v).correct !== (want === q.answer)) fail(`${id}: judge uenig`);
  else if (locks.length !== 1) fail(`${tag}: onLock kaldt ${locks.length} gange`);
  else ok(`${tag}: ${taps} tryk · ${JSON.stringify(v)} → ${m.judge(q, v).label} · strimler ≥ ${minH} px`);
  if (errors.length > errBefore) fail(`${tag}: konsolfejl under forløbet`);
  await ctx.close();
}

// ---------------------------------------------------------------------------
console.log('Hammerslag (touch) → proppen springer → vælg');
for (const [i, id] of ids.entries()) {
  const [w, h] = sizes[i % sizes.length];
  await popPhoneFlow(id, w, h, i % 4, undefined);
}

// ---------------------------------------------------------------------------
console.log('Små skærme: lav ramme (375×520) og meget lav ramme (375×440)');
for (const [i, id] of ['politik-01', 'royal-01', 'x-sport-04'].entries()) {
  for (const [h, layout] of [[520, 'low'], [440, 'tiny']]) await popPhoneFlow(id, 375, h, (i + (h === 440 ? 2 : 0)) % 4, layout);
}

// ---------------------------------------------------------------------------
console.log('Simuleret rysten (devicemotion)');
{
  const { ctx, page } = await phone(390, 844);
  watch(page, 'shake');
  const locks = lockLog(page);
  await page.goto(`${BASE}/dev.html?view=phone&m=pop&q=x-sport-04&t=1`);
  await page.waitForSelector('.m-pop-in');
  let n = 0;
  const t0 = Date.now();
  while (!(await page.$('.m-pop-in.is-popped')) && n < 600) {
    await page.evaluate((k) => {
      // svingende rysten (4 Hz), både med og uden tyngdekraft
      const a = Math.sin(k / 60 * Math.PI * 8) * 22;
      window.dispatchEvent(new DeviceMotionEvent('devicemotion', {
        acceleration: { x: a, y: a * 0.3, z: 0 },
        accelerationIncludingGravity: { x: a, y: 9.81 + a * 0.3, z: 0 },
        interval: 16,
      }));
    }, n);
    n += 1;
    await page.waitForTimeout(16);
    if (n === 40) {
      const cue = await page.textContent('.m-pop-cue-title');
      if (!/Ryst/.test(cue)) fail(`rysten: teksten er "${cue}"`);
      if (await page.$('.m-pop-allow')) fail('rysten: "Slå ryst til" står der stadig, selvom sensoren sender data');
    }
  }
  const dur = Date.now() - t0;
  if (!(await page.$('.m-pop-in.is-popped'))) fail('rysten fik ikke proppen af');
  else ok(`rysten: proppen sprang efter ${n} hændelser (${(dur / 1000).toFixed(1)} s i browseren)`);
  await page.waitForTimeout(1100);
  await (await page.$$('.m-pop-in .m-pop-strip'))[0].tap();
  await page.waitForTimeout(300);
  if (!locks[0] || !Number.isInteger(locks[0].choice)) fail(`rysten: onLock ${JSON.stringify(locks[0])}`);
  else ok(`rysten: ${JSON.stringify(locks[0])}`);
  await ctx.close();
}

// ---------------------------------------------------------------------------
console.log('Udsivning i browseren');
{
  const { ctx, page } = await phone(390, 844);
  watch(page, 'leak');
  await page.goto(`${BASE}/dev.html?view=phone&m=pop&q=x-sport-04&t=1`);
  await page.waitForSelector('.m-pop-in');
  const box = await page.locator('.m-pop-in').boundingBox();
  for (let k = 0; k < 8; k += 1) { await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height * 0.4); await page.waitForTimeout(80); }
  const pct = async () => parseInt((await page.textContent('.m-pop-dial-pct')).replace(/\D/g, ''), 10);
  const a = await pct();
  await page.waitForTimeout(2500);
  const b = await pct();
  if (!(a >= 45 && b < a - 15)) fail(`udsivning: ${a} % → ${b} %`);
  else ok(`måleren: ${a} % efter 8 tryk → ${b} % efter 2,5 s pause`);
  await ctx.close();
}

// ---------------------------------------------------------------------------
console.log('iOS-tilladelse (DeviceMotionEvent.requestPermission)');
for (const answer of ['denied', 'granted']) {
  const { ctx, page } = await phone(390, 844, `window.__perm = ${JSON.stringify(answer)};
    window.DeviceMotionEvent.requestPermission = function () { window.__asked = true; return Promise.resolve(window.__perm); };`);
  watch(page, 'ios-' + answer);
  await page.goto(`${BASE}/dev.html?view=phone&m=pop&q=x-sport-04&t=1`);
  await page.waitForSelector('.m-pop-in');
  await page.waitForTimeout(1800);
  if (!(await page.$('.m-pop-allow'))) { fail(`${answer}: ingen "Slå ryst til"-knap`); await ctx.close(); continue; }
  await page.tap('.m-pop-allow');
  await page.waitForTimeout(300);
  const asked = await page.evaluate(() => !!window.__asked);
  if (!asked) fail(`${answer}: requestPermission blev ikke kaldt fra trykket`);
  const pressed = await page.textContent('.m-pop-dial-pct');
  if (pressed.trim() !== '0 %') fail(`${answer}: trykket på knappen gav tryk i flasken (${pressed})`);
  const cue = await page.textContent('.m-pop-cue-title');
  const btn = await page.$('.m-pop-allow');
  if (answer === 'denied' && (cue !== 'Hamr løs på flasken!' || btn)) fail(`afvist: tekst "${cue}", knap ${!!btn}`);
  else if (answer === 'granted' && btn) fail('givet: knappen står der stadig');
  else ok(`${answer}: knappen kalder requestPermission → "${cue}"${answer === 'granted' ? ' (lytter nu efter rysten)' : ''}`);
  await ctx.close();
}

// ---------------------------------------------------------------------------
console.log('Tastatur (solo på computer)');
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  watch(page, 'keyboard');
  const locks = lockLog(page);
  await page.goto(`${BASE}/dev.html?view=phone&m=pop&q=x-penge-02&t=1`);
  await page.waitForSelector('.m-pop-in');
  const cue = await page.textContent('.m-pop-cue-title');
  if (cue !== 'Hamr løs på flasken!') fail(`computer: teksten er "${cue}"`);
  let n = 0;
  while (!(await page.$('.m-pop-in.is-popped')) && n < 40) { await page.keyboard.press(' '); n += 1; await page.waitForTimeout(60); }
  await page.waitForTimeout(1000);
  await page.keyboard.press('c');
  await page.waitForTimeout(300);
  const q = qById('x-penge-02');
  const want = mcOrder(q, SEED)[2];
  if (!locks[0] || locks[0].choice !== want) fail(`tastatur: onLock ${JSON.stringify(locks[0])} (ventede ${want})`);
  else ok(`tastatur: ${n} × mellemrum, så "C" → ${JSON.stringify(locks[0])}`);
  await ctx.close();
}

// ---------------------------------------------------------------------------
console.log('Tiden løber ud, før proppen springer');
{
  const { ctx, page } = await phone(360, 640);
  watch(page, 'timeout');
  const locks = lockLog(page);
  await page.goto(`${BASE}/dev.html?view=phone&m=pop&q=x-sport-04&t=1`);
  await page.waitForSelector('.m-pop-in');
  await page.evaluate(async () => {
    const { html, render } = await import('./js/vendor/preact-htm.js');
    const { PhoneAsk, makeCtx } = await import('./js/ui/shells.js');
    const { findQuestion } = await import('./js/dev/fake.js');
    const host = document.getElementById('app');
    render(null, host);
    const q = Object.assign({}, findQuestion('pop', 'x-sport-04'), { secs: 8 });
    const now = Date.now();
    const ctx = makeCtx({ surface: 'phone', sfx: () => {}, buzz: () => {} });
    render(html`<div class="k-phone-root"><${PhoneAsk} q=${q} seed="E2E" startsAt=${now - 6000} endsAt=${now + 2000} now=${Date.now}
      round=${{ cat: 'sport', qNo: 1, qOf: 5 }} ctx=${ctx} onLock=${(v, t) => console.debug('[onLock]', JSON.stringify(v), t)} /></div>`, host);
  });
  await page.waitForSelector('.m-pop-in');
  const box = await page.locator('.m-pop-in').boundingBox();
  for (let k = 0; k < 6; k += 1) { await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height * 0.4); await page.waitForTimeout(80); }
  await page.waitForTimeout(2400);
  if (locks.length !== 1 || locks[0] !== null) fail(`timeout: onLock ${JSON.stringify(locks)} (ventede null)`);
  else ok('timeout uden prop: ingen kladde (onLock null) → "' + m.judge(qById('x-sport-04'), null).label + '"');
  const cue = await page.textContent('.m-pop-cue-title');
  if (cue !== 'Proppen sad fast!') fail(`timeout: teksten er "${cue}"`);
  await ctx.close();
}

// ---------------------------------------------------------------------------
console.log('Alle visninger uden konsolfejl');
{
  const views = [];
  for (const id of ids) {
    views.push([`view=mine&m=pop&q=${id}&ans=right`, 390, 844, true]);
    views.push([`view=mine&m=pop&q=${id}&ans=wrong`, 360, 640, true]);
    views.push([`view=phone&m=pop&q=${id}&locked=1`, 375, 667, true]);
    views.push([`view=tv-ask&m=pop&q=${id}&players=8&t=10`, 1920, 1080, false]);
  }
  views.push(['view=mine&m=pop&q=x-sport-04&ans=none', 375, 667, true]);
  views.push(['view=tv-ask&m=pop&q=long&players=0&t=12', 1920, 1080, false]);
  views.push(['view=tv-ask&m=pop&q=x-sport-04&players=0&t=6', 1280, 720, false]);
  for (const n of [0, 1, 8, 30]) views.push([`view=tv-reveal&m=pop&q=x-sport-04&players=${n}&fact=auto`, 1920, 1080, false]);
  views.push(['view=tv-reveal&m=pop&q=long&players=30&fact=auto', 1280, 720, false]);
  views.push(['view=phone&m=pop&q=x-sport-04&t=3', 844, 390, true]);
  views.push(['view=phone&m=pop&q=x-sport-04&lead=1', 390, 844, true]);
  for (const [url, w, h, mob] of views) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: mob, isMobile: mob });
    const page = await ctx.newPage();
    watch(page, url);
    await page.goto(`${BASE}/dev.html?${url}`);
    await page.waitForTimeout(url.includes('tv-reveal') ? m.revealMs + 400 : url.includes('players=0') ? 4500 : 700);
    if (url.includes('players=0') && url.includes('tv-ask') && !(await page.$('.m-pop-tv.is-out .m-pop-strip'))) fail(`${url}: svarene kom ikke frem uden spillere`);
    if (url.includes('tv-ask') && url.includes('players=8') && (await page.$('.m-pop-strip'))) fail(`${url}: svarene vises på TV under spørgsmålet`);
    const over = await page.evaluate(() => document.documentElement.scrollHeight > innerHeight + 1 || document.documentElement.scrollWidth > innerWidth + 1);
    if (over) fail(`${url}: siden kan scrolle`);
    await ctx.close();
  }
  ok(`${views.length} visninger gennemgået`);
}

await browser.close();
if (errors.length) {
  failures += errors.length;
  errors.forEach((e) => console.log('  ✗ konsol: ' + e));
} else ok('0 konsolfejl/-advarsler');
console.log(failures ? `\n${failures} fejl` : '\nAlt i orden');
process.exit(failures ? 1 : 0);
