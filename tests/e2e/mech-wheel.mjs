// E2E for "Årshjulet" (wheel): gennemgår ALLE wheel-spørgsmål i harnessen med rigtige
// touch-hændelser (CDP Input.dispatchTouchEvent → Pointer Events): træk viseren rundt (følger
// fingerens vinkel og snapper), tryk direkte på hver af de 12 måneder, tastatur og mus — og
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

  if ((await readMonth(page)) !== null) fail(tag('kladden er ikke null fra start'));
  if (!(await lockBtn.isDisabled())) fail(tag('"Lås måneden" er aktiv før valg'));

  // Træk rundt: start ved JAN og kør med uret til ca. kl. 7 → JUL; undervejs skal hver måned passeres
  const seen = new Set();
  await T.start(await dialPoint(page, 28));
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
  await T.start(await dialPoint(page, 330));
  for (let d = 330; d <= 392; d += 4) {
    await T.move(await dialPoint(page, d));
    await sleep(12);
  }
  await T.end();
  if ((await readMonth(page)) !== 1) fail(tag('træk over midnat gav ikke januar'));

  // Tryk direkte på hver måned
  for (let m = 1; m <= 12; m += 1) {
    await T.tap(await dialPoint(page, m * 30));
    const got = await readMonth(page);
    if (got !== m) fail(tag(`tryk på måned ${m} gav ${got}`));
  }
  // Tryk i navet gør intet
  await T.tap(await dialPoint(page, 0, 0));
  if ((await readMonth(page)) !== 12) fail(tag('tryk i navet ændrede måneden'));
  const hubText = (await page.textContent('.m-wheel-hub')).trim();
  if (hubText !== 'December') fail(tag(`navet viser "${hubText}", ventede "December"`));

  // Ingen scroll
  const scroll = await page.evaluate(() => document.scrollingElement.scrollHeight > window.innerHeight + 1);
  if (scroll) fail(tag('siden kan scrolle'));

  // Vælg facit og lås
  await T.tap(await dialPoint(page, q.answer * 30));
  const lb = await page.locator('.k-pa-foot .k-btn').boundingBox();
  await T.tap({ x: lb.x + lb.width / 2, y: lb.y + lb.height / 2 });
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
