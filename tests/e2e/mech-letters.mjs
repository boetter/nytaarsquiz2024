// E2E: "Bogstavbomben" (letters) i harnessen.
// Kør: node tools/dev-server.mjs --port 8114 --quiet &  BASE_URL=http://localhost:8114 node tests/e2e/mech-letters.mjs
// Tjekker for hvert spørgsmål af typen (eksempler + lang + hele banken): brikker ≥ 48 px, aldrig i facit-rækkefølge,
// forkert fuldt ord ryster og låser IKKE, "Ryd" tømmer, rigtigt ord låser straks med { text, solved: true } (judge = rigtigt);
// tastatur-alternativet; 14 bogstaver på 360×640; og 0 konsolfejl i alle visninger (mobil, mine, TV-ask, TV-reveal 0/1/8/30).
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const BASE = (process.env.BASE_URL || 'http://localhost:8114').replace(/\/$/, '');

const { MECHANICS } = await import('../../site/js/mechanics/index.js');
const { normalizeLetters } = await import('../../site/js/game/judge.js');
const { SAMPLES } = await import('../../site/data/samples.js');
const { QUESTIONS } = await import('../../site/data/questions.js');
const m = MECHANICS.letters;

let failures = 0;
const fail = (msg) => { failures += 1; console.log('  ✗ ' + msg); };
const ok = (msg) => console.log('  ✓ ' + msg);

const browser = await chromium.launch();
const errors = [];
function watch(page, label) {
  page.on('console', (msg) => { if (msg.type() === 'error' || msg.type() === 'warning') errors.push(`${label}: ${msg.text()}`); });
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
}
async function phone(w = 390, h = 844) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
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
const bricks = (page) => page.$$eval('.m-letters-brick', (els) => els.map((e) => ({ ch: e.textContent.trim(), placed: e.classList.contains('is-placed') })));
const minBrick = (page) => page.$$eval('.m-letters-brick:not(.is-placed) .m-letters-face', (els) => Math.min(...els.map((e) => Math.min(e.offsetWidth, e.offsetHeight))));

const ids = [...SAMPLES.filter((q) => q.type === 'letters').map((q) => q.id), 'long', ...QUESTIONS.filter((q) => q.type === 'letters').map((q) => q.id)];
const qById = (id) => (id === 'long' ? SAMPLES.find((q) => q.type === 'letters') : SAMPLES.concat(QUESTIONS).find((q) => q.id === id));

// ---------------------------------------------------------------------------
console.log('Bogstavbomben — svar med rigtige tryk');
for (const [i, id] of ids.entries()) {
  const q = qById(id);
  const [w, h] = i % 2 ? [360, 640] : [390, 844];
  const { ctx, page } = await phone(w, h);
  watch(page, `phone ${id}`);
  const locks = lockLog(page);
  await page.goto(`${BASE}/dev.html?view=phone&m=letters&q=${id}&t=2`);
  await page.waitForSelector('.m-letters-brick');
  await page.waitForTimeout(1200);
  const target = Array.from(normalizeLetters(q.answer));
  const list = await bricks(page);
  if (list.length !== target.length) fail(`${id}: ${list.length} brikker, ventede ${target.length}`);
  if (list.map((b) => b.ch).join('') === target.join('')) fail(`${id}: brikkerne ligger i facit-rækkefølge`);
  const min = await minBrick(page);
  if (min < 48) fail(`${id} @${w}×${h}: mindste brik ${min} px (< 48)`);

  // forkert fuldt ord (blandet rækkefølge) → ryster, ingen låsning
  for (let k = 0; k < list.length; k += 1) await (await page.$$('.m-letters-brick:not(.is-placed)'))[0].tap();
  await page.waitForTimeout(150);
  const shook = await page.$('.m-letters-board.is-shake-a, .m-letters-board.is-shake-b');
  if (!shook) fail(`${id}: forkert ord rystede ikke`);
  if (locks.length) fail(`${id}: forkert ord låste svaret`);
  // fjern en brik ved at trykke på feltet, og ryd så alt
  await (await page.$$('.m-letters-brick.is-placed'))[0].tap();
  await page.waitForTimeout(80);
  if ((await bricks(page)).filter((b) => b.placed).length !== list.length - 1) fail(`${id}: tryk på felt flyttede ikke brikken tilbage`);
  await page.tap('.m-letters-clear');
  await page.waitForTimeout(450);
  if ((await bricks(page)).some((b) => b.placed)) fail(`${id}: "Ryd" tømte ikke felterne`);
  // rigtigt ord
  const used = new Set();
  for (const ch of target) {
    const j = list.findIndex((b, x) => b.ch === ch && !used.has(x));
    used.add(j);
    await (await page.$$('.m-letters-brick'))[j].tap();
    await page.waitForTimeout(40);
  }
  await page.waitForTimeout(400);
  const v = locks[0];
  if (!v || typeof v.text !== 'string' || v.solved !== true) fail(`${id}: forkert onLock ${JSON.stringify(v)}`);
  else if (!m.judge(q, v).correct) fail(`${id}: judge siger forkert for ${JSON.stringify(v)}`);
  else ok(`${id} @${w}×${h}: ${JSON.stringify(v)} · brikker ≥ ${min} px`);
  if (i === 0) {
    const shot = process.env.SHOTS;
    if (shot) await page.screenshot({ path: `${shot}/letters-e2e-solved.png` });
  }
  await ctx.close();
}

// ---------------------------------------------------------------------------
console.log('Tastatur (solo på computer)');
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  watch(page, 'keyboard');
  const locks = lockLog(page);
  await page.goto(`${BASE}/dev.html?view=phone&m=letters&q=x-royal-04&t=2`);
  await page.waitForSelector('.m-letters-brick');
  await page.waitForTimeout(1100);
  // Playwright kan ikke trykke Æ/Ø/Å med sit amerikanske tastatur: send dem som rigtige keydown-hændelser.
  const keys = async (str) => {
    for (const ch of str) {
      if (/^[A-Za-z]$/.test(ch)) await page.keyboard.press(ch);
      else await page.evaluate((k) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })), ch);
      await page.waitForTimeout(30);
    }
  };
  await keys('grÅX');                 // små bogstaver virker; X findes ikke → ignoreres
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(100);
  if ((await bricks(page)).filter((b) => b.placed).length !== 2) fail('Backspace fjernede ikke sidste brik');
  await keys('åsten');
  await page.waitForTimeout(300);
  if (!locks[0] || !locks[0].solved || locks[0].text !== 'GRÅSTEN') fail(`tastatur: onLock ${JSON.stringify(locks[0])}`);
  else ok(`tastatur: ${JSON.stringify(locks[0])}`);
  await ctx.close();
}

// ---------------------------------------------------------------------------
console.log('Kladde + timeout, 14 bogstaver og ordmellemrum på 360×640');
{
  const { ctx, page } = await phone(360, 640);
  watch(page, 'custom14');
  const locks = lockLog(page);
  await page.goto(`${BASE}/dev.html?view=phone&m=letters&q=x-sport-03&t=2`);
  await page.waitForSelector('.m-letters-brick');
  // Render et særligt spørgsmål (14 bogstaver, to ord) med kort tid
  await page.evaluate(async () => {
    const { html, render } = await import('./js/vendor/preact-htm.js');
    const { PhoneAsk, makeCtx } = await import('./js/ui/shells.js');
    const host = document.getElementById('app');
    render(null, host);
    const q = { id: 'test-14', cat: 'skaevt', type: 'letters', q: 'Hvilken aften brænder vi bål og synger Midsommervisen?', answer: 'SANKT HANSAFTEN', hint: 'To ord', fact: '…', src: 'https://example.org', diff: 1, secs: 8 };
    const now = Date.now();
    const ctx = makeCtx({ surface: 'phone', sfx: () => {}, buzz: () => {} });
    render(html`<div class="k-phone-root"><${PhoneAsk} q=${q} seed="E2E" startsAt=${now} endsAt=${now + 4000} now=${Date.now}
      round=${{ cat: 'skaevt', qNo: 1, qOf: 5 }} ctx=${ctx} onLock=${(v, t) => console.debug('[onLock]', JSON.stringify(v), t)} /></div>`, host);
  });
  await page.waitForTimeout(1200);
  const list = await bricks(page);
  const min = await minBrick(page);
  if (list.length !== 14) fail(`14 bogstaver: ${list.length} brikker`);
  if (min < 48) fail(`14 bogstaver på 360×640: mindste brik ${min} px`);
  else ok(`14 bogstaver på 360×640: mindste brik ${min} px`);
  const slots = await page.$$eval('.m-letters-slot', (els) => els.map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width }; }));
  const rows = new Set(slots.map((s) => Math.round(s.y)));
  if (rows.size !== 2) fail(`14 bogstaver: ${rows.size} rækker felter (ventede 2)`);
  // ordmellemrummet skal vises som luft (større afstand end mellem bogstaverne i ordet)
  const first = slots.slice(0, 7);
  const steps = first.slice(1).map((s, k) => Math.round(s.x - first[k].x));
  if (Math.round(first[5].y) === Math.round(first[4].y) && !(steps[4] > steps[0] * 1.3)) fail(`ordmellemrum ses ikke: ${steps.join(',')}`);
  const vw = await page.evaluate(() => innerWidth);
  if (slots.some((s) => s.x < 0 || s.x + s.w > vw)) fail('felterne stikker ud over skærmen');
  if (Math.min(...slots.map((s) => s.w)) < 36) fail(`felterne er for små: ${Math.min(...slots.map((s) => s.w))} px`);
  await page.screenshot({ path: `${process.env.SHOTS || '/tmp'}/letters-e2e-14.png` });
  // læg tre brikker og lad tiden løbe ud → kladden sendes
  for (let k = 0; k < 3; k += 1) await (await page.$$('.m-letters-brick:not(.is-placed)'))[0].tap();
  await page.waitForTimeout(3600);
  const v = locks[0];
  if (!v || v.solved !== false || normalizeLetters(v.text).length !== 3) fail(`timeout-kladde: ${JSON.stringify(v)}`);
  else ok(`timeout sender kladden: ${JSON.stringify(v)} → ${m.judge({ type: 'letters', answer: 'SANKT HANSAFTEN' }, v).label}`);
  await ctx.close();
}

// ---------------------------------------------------------------------------
console.log('Alle visninger uden konsolfejl');
{
  const views = [];
  for (const id of ids) {
    views.push([`view=mine&m=letters&q=${id}&ans=right`, 390, 844, true]);
    views.push([`view=mine&m=letters&q=${id}&ans=wrong`, 360, 640, true]);
    views.push([`view=phone&m=letters&q=${id}&locked=1`, 375, 667, true]);
    views.push([`view=tv-ask&m=letters&q=${id}&players=8`, 1920, 1080, false]);
  }
  for (const n of [0, 1, 8, 30]) views.push([`view=tv-reveal&m=letters&q=x-sport-03&players=${n}&fact=auto`, 1920, 1080, false]);
  views.push(['view=tv-reveal&m=letters&q=long&players=8&fact=auto', 1280, 720, false]);
  views.push(['view=phone&m=letters&q=x-sport-03&t=3', 844, 390, true]);
  views.push(['view=phone&m=letters&q=x-sport-03&lead=1', 390, 844, true]);
  for (const [url, w, h, mob] of views) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: mob, isMobile: mob });
    const page = await ctx.newPage();
    watch(page, url);
    await page.goto(`${BASE}/dev.html?${url}`);
    await page.waitForTimeout(url.includes('tv-reveal') ? m.revealMsFor(qById('x-sport-03')) + 400 : 700);
    // intet må stikke ud over kanten (ingen scroll)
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
