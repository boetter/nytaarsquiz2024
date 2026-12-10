// E2E for "Raketten" (slider): gennemgår ALLE slider-spørgsmål i harnessen med rigtige
// touch-hændelser (CDP Input.dispatchTouchEvent → Pointer Events): træk helt op (max) og helt
// ned (min), tryk på skalaen (hop), − / + (tryk og hold nede), langsomt fint træk — og rammer
// til sidst facit PRÆCIST med knapperne, låser med "Fyr af!", fanger [onLock]-loggen og
// tjekker value-formatet mod judge.js. Tjekker også mus + tastatur og 0 konsolfejl i alle
// visninger (mobil, mine, tv-ask, tv-reveal med 0/1/8/30 spillere, 1280×720, fakta).
//
// Kør:  node tools/dev-server.mjs --port 8111 --quiet &   og så   node tests/e2e/mech-slider.mjs
// (BASE_URL=… for en anden server; ONLY=id1,id2 for udvalgte spørgsmål)
import { createRequire } from 'node:module';
import { judge } from '../../site/js/game/judge.js';
import { QUESTIONS } from '../../site/data/questions.js';
import { SAMPLES } from '../../site/data/samples.js';
import { findQuestion } from '../../site/js/dev/fake.js';
import { snapValue, fmt } from '../../site/js/mechanics/slider.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const BASE = (process.env.BASE_URL || 'http://localhost:8111').replace(/\/$/, '');

let ids = [...SAMPLES, ...QUESTIONS].filter((q) => q.type === 'slider').map((q) => q.id);
ids.push('long');
if (process.env.ONLY) ids = process.env.ONLY.split(',');

let failures = 0;
const fail = (msg) => {
  failures += 1;
  console.log('  ✗ ' + msg);
};
const ok = (msg) => console.log('  ✓ ' + msg);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function watch(page, bag) {
  page.on('console', (m) => {
    const t = m.text();
    if (m.type() === 'error' || m.type() === 'warning') bag.errors.push(t);
    if (t.startsWith('[onLock]')) bag.locks.push(t);
  });
  page.on('pageerror', (e) => bag.errors.push('pageerror: ' + e.message));
}

const readValue = async (page) => {
  const v = await page.getAttribute('.m-slider-in', 'aria-valuenow');
  return v === null ? null : Number(v);
};

function touch(cdp) {
  const pt = (x, y) => [{ x, y, id: 1, radiusX: 5, radiusY: 5, force: 1 }];
  return {
    async drag(from, to, { steps = 12, pause = 16 } = {}) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(from.x, from.y) });
      for (let i = 1; i <= steps; i += 1) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps) });
        await sleep(pause);
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(40);
    },
    async tap(p, holdMs = 40) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(p.x, p.y) });
      await sleep(holdMs);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(50);
    },
  };
}

const center = async (page, sel) => {
  const b = await page.locator(sel).first().boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, b };
};

// Små skærme: elementet skal ligge helt i viewporten, og intet andet må dække trykpunktet.
async function reachable(page, sel, p, label, tag, avoid) {
  const loc = page.locator(sel).first();
  const bb = await loc.boundingBox();
  const vp = page.viewportSize();
  if (!bb || bb.x < -0.5 || bb.y < -0.5 || bb.x + bb.width > vp.width + 0.5 || bb.y + bb.height > vp.height + 0.5) {
    fail(tag(`${label} ligger ikke helt i viewporten (${bb ? [bb.x, bb.y, bb.width, bb.height].map(Math.round).join(',') : 'ingen boks'} i ${vp.width}×${vp.height})`));
    return;
  }
  if (avoid) {
    // Fingeren er ~10 px bred: et trækstart må ikke ligge tæt på en knap (så rammer berøringen knappen)
    const near = await page.evaluate(([sels, pt]) => {
      for (const r of [...document.querySelectorAll(sels)].map((e) => e.getBoundingClientRect())) {
        const dx = Math.max(r.left - pt.x, 0, pt.x - r.right);
        const dy = Math.max(r.top - pt.y, 0, pt.y - r.bottom);
        if (Math.hypot(dx, dy) < 16) return true;
      }
      return false;
    }, [avoid, p]);
    if (near) fail(tag(`${label} ligger tættere end 16 px på en knap (${Math.round(p.x)}, ${Math.round(p.y)})`));
  }
  const hit = await loc.evaluate((el, pt) => {
    const top = document.elementFromPoint(pt.x, pt.y);
    return !!top && (el === top || el.contains(top) || top.contains(el)) && !!top.closest('.m-slider-in, .k-pa-foot');
  }, p);
  if (!hit) {
    const what = await page.evaluate((pt) => { const t = document.elementFromPoint(pt.x, pt.y); return t ? t.tagName + '.' + t.className : 'intet'; }, p);
    fail(tag(`${label} er dækket af ${what} i trykpunktet (${Math.round(p.x)}, ${Math.round(p.y)})`));
  }
}

// layout: undefined = normal; 'low' (is-short) eller 'tiny' (is-short + is-tiny) = små skærme
async function phoneFlow(browser, id, size, layout) {
  const q = findQuestion('slider', id);
  const [w, h] = size;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const bag = { errors: [], locks: [] };
  watch(page, bag);
  await page.goto(`${BASE}/dev.html?view=phone&m=slider&q=${id}&t=3&freeze=1`);
  await page.waitForSelector('.m-slider-in');
  await sleep(500);
  const cdp = await ctx.newCDPSession(page);
  const T = touch(cdp);
  const lockBtn = page.locator('.k-pa-foot .k-btn');
  const tag = (s) => `${id} @${w}×${h}: ${s}`;
  if (layout) {
    const cls = await page.$eval('.k-pa', (e) => ({ short: e.classList.contains('is-short'), tiny: e.classList.contains('is-tiny') }));
    if (!cls.short || cls.tiny !== (layout === 'tiny')) fail(tag(`.k-pa har is-short=${cls.short} is-tiny=${cls.tiny} (ventede is-short og is-tiny=${layout === 'tiny'})`));
  }
  const reach = async (sel, p, label, avoid) => { if (layout) await reachable(page, sel, p, label, tag, avoid); };

  if ((await readValue(page)) !== null) fail(tag('kladden er ikke null fra start'));
  if (!(await lockBtn.isDisabled())) fail(tag('"Fyr af!" er aktiv før berøring'));

  const area = await center(page, '.k-pa-input');
  const scale = await center(page, '.m-slider-track .m-slider-scale');
  // (på de lave skærme ligger 75 % lige over −/+-knapperne, så dér starter trækket midt på fladen)
  const grab = { x: area.b.x + area.b.width * 0.5, y: area.b.y + area.b.height * (layout ? 0.45 : 0.75) };

  await reach('.k-pa-input', grab, 'træk-fladen (.k-pa-input)', '.m-slider-btn');
  await reach('.k-pa-input', { x: grab.x, y: area.b.y + 20 }, 'træk-fladen (nedtræk-start)', '.m-slider-btn');
  // (på de lave skærme ligger der ikke 300 px over fladen: målet holdes inde i viewporten)
  // Hurtigt træk helt op → max (fingeren kan starte hvor som helst: relativt træk)
  await T.drag(grab, { x: grab.x, y: layout ? Math.max(1, area.b.y - 300) : area.b.y - 300 }, { steps: 6, pause: 8 });
  const vMax = await readValue(page);
  if (vMax !== q.max) fail(tag(`træk op gav ${vMax}, ventede max ${q.max}`));
  if (await lockBtn.isDisabled()) fail(tag('"Fyr af!" tændes ikke efter træk'));
  // Hurtigt træk helt ned → min
  await T.drag({ x: grab.x, y: area.b.y + 20 }, { x: grab.x, y: layout ? Math.min(h - 1, area.b.y + area.b.height + 400) : area.b.y + area.b.height + 400 }, { steps: 6, pause: 8 });
  const vMin = await readValue(page);
  if (vMin !== q.min) fail(tag(`træk ned gav ${vMin}, ventede min ${q.min}`));

  // + og − (tryk)
  const plus = await center(page, '.m-slider-btn.is-plus');
  const minus = await center(page, '.m-slider-btn.is-minus');
  await reach('.m-slider-btn.is-plus', plus, '+-knappen');
  await reach('.m-slider-btn.is-minus', minus, '−-knappen');
  await T.tap(plus);
  const v1 = await readValue(page);
  if (v1 !== snapValue(q, q.min + q.step)) fail(tag(`+ fra min gav ${v1}, ventede ${snapValue(q, q.min + q.step)}`));
  await T.tap(minus);
  if ((await readValue(page)) !== q.min) fail(tag('− tilbage til min virker ikke'));

  // Hold + nede → gentager og accelererer
  await T.tap(plus, 1500);
  const vHold = await readValue(page);
  const heldSteps = Math.round((vHold - q.min) / q.step);
  if (!(heldSteps >= 8)) fail(tag(`hold + gav kun ${heldSteps} trin`));

  // Tryk på skalaen (uden at trække) → hop til ca. dér
  const y60 = scale.b.y + scale.b.height * 0.4;
  await reach('.m-slider-track .m-slider-scale', { x: scale.x, y: y60 }, 'skalaen (tryk 60 %)');
  await T.tap({ x: scale.x, y: y60 });
  const vTap = await readValue(page);
  const want = snapValue(q, q.min + 0.6 * (q.max - q.min));
  if (Math.abs(vTap - want) > (q.max - q.min) * 0.03 + q.step) fail(tag(`tryk på skalaen gav ${vTap}, ventede ca. ${want}`));

  // Langsomt træk = fint: 28 px langsomt skal flytte mindre end skalaen 1:1 (når trinene er tætte)
  const pxPerStep = scale.b.height / ((q.max - q.min) / q.step);
  const before = await readValue(page);
  await T.drag(grab, { x: grab.x, y: grab.y - 28 }, { steps: 28, pause: 34 });
  const moved = Math.round(((await readValue(page)) - before) / q.step);
  const oneToOne = 28 / pxPerStep;
  if (moved <= 0) fail(tag('langsomt træk op flyttede ikke'));
  else if (pxPerStep < 7 && moved > oneToOne * 0.8) fail(tag(`langsomt træk er ikke finere (${moved} trin, 1:1 = ${oneToOne.toFixed(1)})`));

  // Ram facit PRÆCIST: tryk tæt på, finjustér med ±
  const p = (q.answer - q.min) / (q.max - q.min);
  await reach('.m-slider-track .m-slider-scale', { x: scale.x, y: scale.b.y + scale.b.height * (1 - p) }, 'skalaen (facit-tryk)');
  await T.tap({ x: scale.x, y: scale.b.y + scale.b.height * (1 - p) });
  for (let guard = 0; guard < 400; guard += 1) {
    const cur = await readValue(page);
    if (cur === q.answer) break;
    await T.tap(cur < q.answer ? plus : minus, 25);
  }
  const vAns = await readValue(page);
  if (vAns !== q.answer) fail(tag(`kunne ikke ramme facit ${q.answer} (står på ${vAns})`));
  const tagText = (await page.textContent('.m-slider-tag-num')).trim();
  if (tagText !== fmt(q, q.answer, true)) fail(tag(`det store tal viser "${tagText}", ventede "${fmt(q, q.answer, true)}"`));

  // Ingen scroll / intet uden for skærmen
  const over = await page.evaluate(() => {
    const se = document.scrollingElement;
    const tagEl = document.querySelector('.m-slider-tag');
    const inp = document.querySelector('.k-pa-input').getBoundingClientRect();
    const t = tagEl.getBoundingClientRect();
    return { scroll: se.scrollHeight > window.innerHeight + 1, tagOut: t.top < inp.top - 1 || t.bottom > inp.bottom + 1 || t.right > inp.right + 1 };
  });
  if (over.scroll) fail(tag('siden kan scrolle'));
  if (over.tagOut) fail(tag('tal-billetten stikker ud af fladen'));

  // Fyr af!
  const lb = await center(page, '.k-pa-foot .k-btn');
  await reach('.k-pa-foot .k-btn', lb, '"Fyr af!"-knappen');
  await T.tap(lb);
  await sleep(300);
  const lock = bag.locks[0];
  if (!lock) fail(tag('ingen [onLock]'));
  else {
    const value = JSON.parse(lock.split(' ')[1]);
    const j = judge(q, value);
    if (typeof value !== 'number' || value !== q.answer || j.acc !== 1) fail(tag(`[onLock] ${JSON.stringify(value)} (acc ${j.acc})`));
    if (bag.locks.length > 1) fail(tag('onLock kaldt flere gange'));
  }
  if (!(await page.locator('.m-slider-in.is-launched').count())) fail(tag('raketten blev ikke fyret af ved låsning'));
  if (bag.errors.length) fail(tag('konsolfejl: ' + bag.errors.join(' | ')));
  await ctx.close();
  return !bag.errors.length;
}

async function mouseKeyboard(browser, id) {
  const q = findQuestion('slider', id);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const bag = { errors: [], locks: [] };
  watch(page, bag);
  await page.goto(`${BASE}/dev.html?view=phone&m=slider&q=${id}&t=3&freeze=1`);
  await page.waitForSelector('.m-slider-in');
  await sleep(400);
  const area = await center(page, '.k-pa-input');
  await page.mouse.move(area.x, area.b.y + area.b.height * 0.8);
  await page.mouse.down();
  await page.mouse.move(area.x, area.b.y - 200, { steps: 5 });
  await page.mouse.up();
  if ((await readValue(page)) !== q.max) fail(`${id} mus: træk op gav ikke max`);
  await page.focus('.m-slider-in');
  await page.keyboard.press('Home');
  await sleep(60);
  if ((await readValue(page)) !== q.min) fail(`${id} tastatur: Home gav ikke min`);
  await page.keyboard.press('ArrowUp');
  await sleep(60);
  if ((await readValue(page)) !== snapValue(q, q.min + q.step)) fail(`${id} tastatur: ↑ gav ikke min + step`);
  await page.keyboard.press('End');
  await sleep(60);
  if ((await readValue(page)) !== q.max) fail(`${id} tastatur: End gav ikke max`);
  // knappen med mus: hold nede
  const minus = await center(page, '.m-slider-btn.is-minus');
  await page.mouse.move(minus.x, minus.y);
  await page.mouse.down();
  await sleep(700);
  await page.mouse.up();
  const v = await readValue(page);
  if (!(v < q.max)) fail(`${id} mus: hold − virkede ikke`);
  if (bag.errors.length) fail(`${id} mus/tastatur: konsolfejl ${bag.errors.join(' | ')}`);
  await ctx.close();
}

async function viewErrors(browser, url, size, waitMs, phone) {
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: 1, hasTouch: !!phone, isMobile: !!phone });
  const page = await ctx.newPage();
  const bag = { errors: [], locks: [] };
  watch(page, bag);
  await page.goto(`${BASE}/dev.html?${url}`);
  await sleep(waitMs);
  // Afsløringen: intet må ligge uden for lærredet
  let outside = 0;
  if (url.indexOf('tv-reveal') !== -1) {
    outside = await page.evaluate(() => {
      const W = window.innerWidth;
      const H = window.innerHeight;
      let n = 0;
      document.querySelectorAll('.m-slider-pin .k-avatar, .m-slider-badge, .m-slider-ticket, .m-slider-pin-num').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width && (r.left < -1 || r.right > W + 1 || r.top < -1 || r.bottom > H + 1)) n += 1;
      });
      return n;
    });
  }
  await ctx.close();
  return { errors: bag.errors, outside };
}

async function main() {
  const browser = await chromium.launch();
  console.log(`Raketten: ${ids.length} spørgsmål mod ${BASE}`);
  for (const id of ids) {
    const before = failures;
    await phoneFlow(browser, id, [390, 844]);
    if (failures === before) ok(`${id}: træk op/ned, tryk, ±, hold, fint træk, facit ramt præcist, låst`);
  }
  // Små skærme
  for (const id of ['penge-01', 'natur-10', 'long']) {
    for (const size of [[360, 640], [375, 667], [844, 390]]) {
      const before = failures;
      await phoneFlow(browser, id, size);
      if (failures === before) ok(`${id} @${size.join('×')}: hele forløbet virker`);
    }
  }
  // Lav ramme (375×520, is-short) og meget lav ramme (375×440, is-short + is-tiny)
  const smallIds = process.env.ONLY_SMALL ? process.env.ONLY_SMALL.split(',') : ['kultur-11', 'verden-10', 'politik-08'];
  for (const id of smallIds) {
    for (const [size, layout] of [[[375, 520], 'low'], [[375, 440], 'tiny']]) {
      const before = failures;
      await phoneFlow(browser, id, size, layout);
      if (failures === before) ok(`${id} @${size.join('×')} (${layout === 'tiny' ? 'meget lav' : 'lav'} ramme): hele forløbet virker – alle trykmål ligger inde i skærmen og er fri`);
    }
  }
  await mouseKeyboard(browser, 'penge-01');
  await mouseKeyboard(browser, 'natur-01');
  ok('mus og tastatur afprøvet');

  // Konsolfejl i alle visninger (parallelt i små hold)
  const jobs = [];
  for (const id of ids) {
    jobs.push([`view=mine&m=slider&q=${id}&ans=wrong`, [390, 844], 900, true]);
    jobs.push([`view=mine&m=slider&q=${id}&ans=right`, [360, 640], 900, true]);
    jobs.push([`view=tv-ask&m=slider&q=${id}&players=8&t=6`, [1920, 1080], 900]);
    jobs.push([`view=tv-reveal&m=slider&q=${id}&players=8`, [1920, 1080], 5600]);
  }
  for (const n of [0, 1, 8, 30]) {
    jobs.push([`view=tv-reveal&m=slider&q=penge-01&players=${n}`, [1920, 1080], 5600]);
    jobs.push([`view=tv-reveal&m=slider&q=natur-01&players=${n}&fact=1`, [1280, 720], 5600]);
    jobs.push([`view=tv-ask&m=slider&q=verden-10&players=${n}&t=20`, [1280, 720], 900]);
  }
  jobs.push(['view=phone&m=slider&q=politik-08&locked=1', [360, 640], 900, true]);
  jobs.push(['view=phone&m=slider&q=long&lead=1', [375, 667], 5200, true]);
  jobs.push(['view=mine&m=slider&q=long&ans=none', [360, 640], 900, true]);
  let bad = 0;
  for (let i = 0; i < jobs.length; i += 6) {
    const res = await Promise.all(jobs.slice(i, i + 6).map((j) => viewErrors(browser, ...j)));
    res.forEach((r, k) => {
      const j = jobs[i + k];
      if (r.errors.length) { bad += 1; fail(`${j[0]}: ${r.errors.join(' | ')}`); }
      if (r.outside) { bad += 1; fail(`${j[0]}: ${r.outside} elementer uden for skærmen`); }
    });
  }
  if (!bad) ok(`${jobs.length} visninger uden konsolfejl (og afsløringen holder sig på skærmen)`);
  await browser.close();
  console.log(failures ? `\n${failures} fejl` : '\nAlt grønt');
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
