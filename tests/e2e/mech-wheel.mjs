// E2E for "Årshjulet" (wheel): gennemgår ALLE wheel-spørgsmål i harnessen med rigtige
// touch-hændelser (CDP Input.dispatchTouchEvent → Pointer Events): træk viseren rundt (følger
// fingerens vinkel og snapper), tryk direkte på hver af de 12 måneder, tastatur og mus – og
// låser til sidst facit med "Lås måneden", fanger [onLock]-loggen og tjekker value-formatet
// mod judge.js. Tjekker også 0 konsolfejl i alle visninger (mobil, mine, tv-ask, tv-reveal
// med 0/1/8/30 spillere, 1280×720, fakta), og at avatarerne i afsløringen ikke overlapper.
//
// Kør:  node tools/dev-server.mjs --port 8111 --quiet &   og så   node tests/e2e/mech-wheel.mjs
// (BASE_URL=… for en anden server; ONLY=id1,id2 for udvalgte spørgsmål)
import { createRequire } from 'node:module';
import { judge } from '../../site/js/game/judge.js';
import { QUESTIONS } from '../../site/data/questions.js';
import { SAMPLES } from '../../site/data/samples.js';
import { findQuestion } from '../../site/js/dev/fake.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const BASE = (process.env.BASE_URL || 'http://localhost:8111').replace(/\/$/, '');

let ids = [...SAMPLES, ...QUESTIONS].filter((q) => q.type === 'wheel').map((q) => q.id);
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

const readMonth = async (page) => {
  const v = await page.getAttribute('.m-wheel-touch', 'aria-valuenow');
  return v === null ? null : Number(v);
};

/** Punkt på skiven: vinkel i grader med uret fra kl. 12, r = andel af radius. */
async function dialPoint(page, deg, r = 0.72) {
  const b = await page.locator('.m-wheel-face').boundingBox();
  const a = (deg * Math.PI) / 180;
  return { x: b.x + b.width / 2 + Math.sin(a) * (b.width / 2) * r, y: b.y + b.height / 2 - Math.cos(a) * (b.height / 2) * r };
}

function touch(cdp) {
  const pt = (p) => [{ x: p.x, y: p.y, id: 1, radiusX: 5, radiusY: 5, force: 1 }];
  return {
    start: (p) => cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(p) }),
    move: (p) => cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(p) }),
    end: () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }),
    async tap(p) {
      await this.start(p);
      await sleep(40);
      await this.end();
      await sleep(60);
    },
  };
}

/** Lave rammer: forventede klasser på .k-pa for de to lave layouts (null = ikke afprøvet her). */
const LAYOUT = { '375x520': { short: true, tiny: false }, '375x440': { short: true, tiny: true } };

async function phoneFlow(browser, id, size) {
  const q = findQuestion('wheel', id);
  const [w, h] = size;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const bag = { errors: [], locks: [] };
  watch(page, bag);
  await page.goto(`${BASE}/dev.html?view=phone&m=wheel&q=${id}&t=3&freeze=1`);
  await page.waitForSelector('.m-wheel-face');
  await sleep(700);
  const cdp = await ctx.newCDPSession(page);
  const T = touch(cdp);
  const lockBtn = page.locator('.k-pa-foot .k-btn');
  const tag = (s) => `${id} @${w}×${h}: ${s}`;
  const low = LAYOUT[`${w}x${h}`];

  // Lave skærme: rammen skal have de rigtige klasser, og alt der røres skal ligge helt inde i
  // viewporten og ikke være dækket af noget andet (elementFromPoint) – ellers kan en finger ikke ramme det
  if (low) {
    const cls = await page.evaluate(() => {
      const el = document.querySelector('.k-pa');
      return el ? { short: el.classList.contains('is-short'), tiny: el.classList.contains('is-tiny') } : null;
    });
    if (!cls) fail(tag('.k-pa findes ikke'));
    else if (cls.short !== low.short || cls.tiny !== low.tiny) fail(tag(`.k-pa har is-short=${cls.short}, is-tiny=${cls.tiny}, ventede ${low.short}/${low.tiny}`));
    const fb = await page.locator('.m-wheel-face').boundingBox();
    if (fb.x < -0.5 || fb.y < -0.5 || fb.x + fb.width > w + 0.5 || fb.y + fb.height > h + 0.5) fail(tag(`skiven ligger ikke helt i viewporten (${JSON.stringify(fb)})`));
  }
  /** Fuldt tjek af et berørt punkt: inde i viewporten og ikke dækket (elementet, en efterkommer eller en forælder inden for scope). */
  const guard = async (p, what, targetSel, scopeSel) => {
    if (!low) return p;
    if (p.x < 0 || p.y < 0 || p.x > w || p.y > h) {
      fail(tag(`${what}: punkt (${p.x.toFixed(1)}, ${p.y.toFixed(1)}) uden for viewporten`));
      return p;
    }
    const hit = await page.evaluate(({ x, y, targetSel, scopeSel }) => {
      const t = document.querySelector(targetSel);
      const scope = document.querySelector(scopeSel);
      const el = document.elementFromPoint(x, y);
      if (!t || !scope || !el) return 'mangler element';
      const okHit = el === t || t.contains(el) || (el.contains(t) && scope.contains(el));
      if (okHit) return null;
      const d = el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : '');
      return 'dækket af ' + d;
    }, { x: p.x, y: p.y, targetSel, scopeSel });
    if (hit) fail(tag(`${what}: ${hit} ved (${p.x.toFixed(1)}, ${p.y.toFixed(1)})`));
    return p;
  };
  /** Punkt på skiven (fuldt tjekket) – til tryk og start af træk. */
  const dg = async (what, deg, r) => guard(await dialPoint(page, deg, r), what, '.m-wheel-touch', '.m-wheel-in');

  if ((await readMonth(page)) !== null) fail(tag('kladden er ikke null fra start'));
  if (!(await lockBtn.isDisabled())) fail(tag('"Lås måneden" er aktiv før valg'));

  // Træk rundt: start ved JAN og kør med uret til ca. kl. 7 → JUL; undervejs skal hver måned passeres
  const seen = new Set();
  await T.start(await dg('start af træk', 28));
  for (let d = 28; d <= 212; d += 4) {
    await T.move(await dialPoint(page, d, 0.6));
    await sleep(12);
    seen.add(await readMonth(page));
  }
  await T.end();
  await sleep(60);
  const afterDrag = await readMonth(page);
  if (afterDrag !== 7) fail(tag(`træk til 212° gav ${afterDrag}, ventede 7 (juli)`));
  for (let m = 1; m <= 7; m += 1) if (!seen.has(m)) fail(tag(`trækket sprang måned ${m} over`));
  if (await lockBtn.isDisabled()) fail(tag('"Lås måneden" tændes ikke efter træk'));
  // Videre over midnat (DEC → JAN) uden at viseren hopper forkert
  await T.start(await dg('start af træk over midnat', 330));
  for (let d = 330; d <= 392; d += 4) {
    await T.move(await dialPoint(page, d));
    await sleep(12);
  }
  await T.end();
  if ((await readMonth(page)) !== 1) fail(tag('træk over midnat gav ikke januar'));

  // Tryk direkte på hver måned
  for (let m = 1; m <= 12; m += 1) {
    await T.tap(await dg(`tryk på måned ${m}`, m * 30));
    const got = await readMonth(page);
    if (got !== m) fail(tag(`tryk på måned ${m} gav ${got}`));
  }
  // Tryk i navet gør intet
  await T.tap(await dg('tryk i navet', 0, 0));
  if ((await readMonth(page)) !== 12) fail(tag('tryk i navet ændrede måneden'));
  const hubText = (await page.textContent('.m-wheel-hub')).trim();
  if (hubText !== 'December') fail(tag(`navet viser "${hubText}", ventede "December"`));

  // Ingen scroll
  const scroll = await page.evaluate(() => document.scrollingElement.scrollHeight > window.innerHeight + 1);
  if (scroll) fail(tag('siden kan scrolle'));

  // Vælg facit og lås
  await T.tap(await dg('tryk på facit', q.answer * 30));
  const lb = await page.locator('.k-pa-foot .k-btn').boundingBox();
  if (low && (lb.x < 0 || lb.y < 0 || lb.x + lb.width > w || lb.y + lb.height > h)) fail(tag(`"Lås måneden" ligger ikke helt i viewporten (${JSON.stringify(lb)})`));
  await T.tap(await guard({ x: lb.x + lb.width / 2, y: lb.y + lb.height / 2 }, 'tryk på "Lås måneden"', '.k-pa-foot .k-btn', '.k-pa-foot'));
  await sleep(300);
  const lock = bag.locks[0];
  if (!lock) fail(tag('ingen [onLock]'));
  else {
    const value = JSON.parse(lock.split(' ')[1]);
    const j = judge(q, value);
    if (!Number.isInteger(value) || value !== q.answer || j.acc !== 1) fail(tag(`[onLock] ${JSON.stringify(value)} (acc ${j.acc})`));
  }
  // Låst: tryk ændrer intet
  await T.tap(await dialPoint(page, ((q.answer % 12) + 1) * 30));
  if ((await readMonth(page)) !== q.answer) fail(tag('låst skive kunne stadig ændres'));
  if (bag.errors.length) fail(tag('konsolfejl: ' + bag.errors.join(' | ')));
  await ctx.close();
}

async function mouseKeyboard(browser, id) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const bag = { errors: [], locks: [] };
  watch(page, bag);
  await page.goto(`${BASE}/dev.html?view=phone&m=wheel&q=${id}&t=3&freeze=1`);
  await page.waitForSelector('.m-wheel-face');
  await sleep(700);
  const p3 = await dialPoint(page, 90);
  await page.mouse.click(p3.x, p3.y);
  await sleep(60);
  if ((await readMonth(page)) !== 3) fail(`${id} mus: klik ved kl. 3 gav ikke marts`);
  const a = await dialPoint(page, 90);
  const b = await dialPoint(page, 150);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await page.mouse.up();
  await sleep(60);
  if ((await readMonth(page)) !== 5) fail(`${id} mus: træk til kl. 5 gav ikke maj`);
  await page.focus('.m-wheel-touch');
  await page.keyboard.press('ArrowRight');
  await sleep(60);
  if ((await readMonth(page)) !== 6) fail(`${id} tastatur: → gav ikke juni`);
  await page.keyboard.press('End');
  await sleep(60);
  await page.keyboard.press('ArrowRight');
  await sleep(60);
  if ((await readMonth(page)) !== 1) fail(`${id} tastatur: → fra december gav ikke januar`);
  if (bag.errors.length) fail(`${id} mus/tastatur: konsolfejl ${bag.errors.join(' | ')}`);
  await ctx.close();
}

async function viewCheck(browser, url, size, waitMs, phone) {
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: 1, hasTouch: !!phone, isMobile: !!phone });
  const page = await ctx.newPage();
  const bag = { errors: [], locks: [] };
  watch(page, bag);
  await page.goto(`${BASE}/dev.html?${url}`);
  await sleep(waitMs);
  let overlaps = 0;
  let outside = 0;
  if (url.indexOf('tv-reveal') !== -1) {
    const r = await page.evaluate(() => {
      const W = window.innerWidth;
      const H = window.innerHeight;
      const boxes = Array.from(document.querySelectorAll('.m-wheel-ava > .k-avatar')).map((el) => el.getBoundingClientRect());
      const face = document.querySelector('.m-wheel-face').getBoundingClientRect();
      let ov = 0;
      let out = 0;
      for (let i = 0; i < boxes.length; i += 1) {
        const a = boxes[i];
        if (a.left < -1 || a.right > W + 1 || a.top < -1 || a.bottom > H + 1) out += 1;
        // avatarerne må ikke ligge oven på skiven
        const cx = a.left + a.width / 2 - (face.left + face.width / 2);
        const cy = a.top + a.height / 2 - (face.top + face.height / 2);
        if (Math.sqrt(cx * cx + cy * cy) < face.width / 2) ov += 1;
        for (let j = i + 1; j < boxes.length; j += 1) {
          const b = boxes[j];
          const dx = (a.left + a.width / 2) - (b.left + b.width / 2);
          const dy = (a.top + a.height / 2) - (b.top + b.height / 2);
          if (Math.sqrt(dx * dx + dy * dy) < Math.min(a.width, b.width) * 0.8) ov += 1;
        }
      }
      return { ov, out };
    });
    overlaps = r.ov;
    outside = r.out;
  }
  await ctx.close();
  return { errors: bag.errors, overlaps, outside };
}

async function main() {
  const browser = await chromium.launch();
  console.log(`Årshjulet: ${ids.length} spørgsmål mod ${BASE}`);
  for (const id of ids) {
    const before = failures;
    await phoneFlow(browser, id, [390, 844]);
    if (failures === before) ok(`${id}: træk (også over midnat), tryk på alle 12 måneder, facit låst`);
  }
  for (const size of [[360, 640], [375, 667], [844, 390]]) {
    const before = failures;
    await phoneFlow(browser, 'long', size);
    if (failures === before) ok(`long @${size.join('×')}: hele forløbet virker`);
  }
  // Små skærme: samme forløb i de to lave layouts (lav = is-short, meget lav = is-short + is-tiny)
  const smallIds = process.env.ONLY ? ids : ['penge-15', 'politik-13', 'sport-11'];
  for (const size of [[375, 520], [375, 440]]) {
    // Uden en forventning i LAYOUT ville de lave tjek blive sprunget stille over
    if (!LAYOUT[size.join('x')]) fail(`lav ramme ${size.join('×')} mangler i LAYOUT`);
    for (const id of smallIds) {
      const before = failures;
      await phoneFlow(browser, id, size);
      if (failures === before) ok(`${id} @${size.join('×')}: klasser, træk, tryk på alle 12 måneder og facit låst – alt inden for skærmen og urørt af andet`);
    }
  }
  await mouseKeyboard(browser, 'x-sport-02');
  ok('mus og tastatur afprøvet');

  const jobs = [];
  for (const id of ids) {
    jobs.push([`view=mine&m=wheel&q=${id}&ans=wrong`, [390, 844], 900, true]);
    jobs.push([`view=mine&m=wheel&q=${id}&ans=right`, [360, 640], 900, true]);
    jobs.push([`view=tv-ask&m=wheel&q=${id}&players=8&t=6`, [1920, 1080], 1800]);
    jobs.push([`view=tv-reveal&m=wheel&q=${id}&players=30`, [1920, 1080], 5800]);
  }
  for (const n of [0, 1, 8, 30]) {
    jobs.push([`view=tv-reveal&m=wheel&q=penge-15&players=${n}`, [1920, 1080], 5800]);
    jobs.push([`view=tv-reveal&m=wheel&q=natur-14&players=${n}&fact=1`, [1280, 720], 5800]);
    jobs.push([`view=tv-ask&m=wheel&q=royal-14&players=${n}&t=10`, [1280, 720], 1800]);
  }
  jobs.push(['view=phone&m=wheel&q=sport-11&locked=1', [360, 640], 900, true]);
  jobs.push(['view=phone&m=wheel&q=long&lead=1', [375, 667], 5200, true]);
  jobs.push(['view=mine&m=wheel&q=long&ans=none', [360, 640], 900, true]);
  let bad = 0;
  for (let i = 0; i < jobs.length; i += 6) {
    const res = await Promise.all(jobs.slice(i, i + 6).map((j) => viewCheck(browser, ...j)));
    res.forEach((r, k) => {
      const j = jobs[i + k];
      if (r.errors.length) { bad += 1; fail(`${j[0]}: ${r.errors.join(' | ')}`); }
      if (r.overlaps) { bad += 1; fail(`${j[0]}: ${r.overlaps} avatar-overlap`); }
      if (r.outside) { bad += 1; fail(`${j[0]}: ${r.outside} avatarer uden for skærmen`); }
    });
  }
  if (!bad) ok(`${jobs.length} visninger uden konsolfejl, uden overlap og inden for skærmen`);
  await browser.close();
  console.log(failures ? `\n${failures} fejl` : '\nAlt grønt');
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
