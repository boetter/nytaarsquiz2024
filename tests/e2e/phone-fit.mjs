// E2E: ingen klippet tekst på små telefoner. Åbner HVERT spørgsmål i mobilens spørgsmålsvisning
// (harnessen) i de rammer, spørgsmålsskærmen reelt har på små telefoner, når browserens bjælker
// er fremme, og tjekker, at ingen synlig tekst er klippet af en boks eller ligger uden for skærmen:
//
//   390×616  iPhone 12–16 i Safari (390×664 minus spillerkortet)      → almindeligt layout
//   375×502  iPhone SE / 6–8 i Safari (375×548 minus spillerkortet)   → lavt layout (.is-short)
//   360×514  lille Android (360×560 minus spillerkortet)              → lavt layout (.is-short)
//   375×434  iPhone SE som vært (fjernbetjeningen fylder nederst)     → meget lavt layout (.is-tiny)
//
// Fanger lange spørgsmål og svarmuligheder, der ikke kan være der – kør den, når du har rettet
// eller tilføjet spørgsmål. Tjekker også, at skallen vælger det rigtige layout til hver ramme.
//
// Kør:  node tools/dev-server.mjs --port 8111 --quiet &   og så   node tests/e2e/phone-fit.mjs
// (BASE_URL=… for en anden server; ONLY=id1,id2 for udvalgte spørgsmål; SIZES=375x502,320x408 for
//  udvalgte rammer – også andre end de fire)
import { createRequire } from 'node:module';
import { QUESTIONS } from '../../site/data/questions.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const BASE = (process.env.BASE_URL || 'http://localhost:8111').replace(/\/$/, '');

const STANDARD = [
  { w: 390, h: 616, mode: '' },
  { w: 375, h: 502, mode: 'short' },
  { w: 360, h: 514, mode: 'short' },
  { w: 375, h: 434, mode: 'tiny' },
];
// SIZES vælger blandt rammerne ovenfor – eller prøver en helt anden størrelse (så tjekkes layoutvalget ikke)
const FRAMES = !process.env.SIZES
  ? STANDARD
  : process.env.SIZES.split(',').map((s) => {
      const [w, h] = s.split('x').map(Number);
      return STANDARD.find((f) => f.w === w && f.h === h) || { w, h, mode: null };
    });

let items = QUESTIONS.map((q) => ({ id: q.id, type: q.type }));
if (process.env.ONLY) {
  const only = process.env.ONLY.split(',');
  items = items.filter((it) => only.includes(it.id));
}

let failures = 0;
const fail = (msg) => {
  failures += 1;
  console.log('  ✗ ' + msg);
};
const ok = (msg) => console.log('  ✓ ' + msg);

/** Kører i siden: finder synlig tekst, der er klippet af en boks eller ligger uden for skærmen. */
function findClipped() {
  const out = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walk.nextNode())) {
    const t = n.textContent.trim();
    if (!t) continue;
    const el = n.parentElement;
    if (!el || el.closest('svg') || el.closest('[aria-hidden="true"]')) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) continue;
    const eb = el.getBoundingClientRect();
    if (eb.width <= 2 && eb.height <= 2) continue; // kun til skærmlæsere
    const range = document.createRange();
    range.selectNodeContents(n);
    const tr = range.getBoundingClientRect();
    if (tr.width < 1 || tr.height < 1) continue;
    let why = '';
    if (tr.bottom > innerHeight + 1 || tr.right > innerWidth + 1 || tr.left < -1 || tr.top < -1) why = 'uden for skærmen';
    for (let a = el; a && a !== document.documentElement && !why; a = a.parentElement) {
      const as = getComputedStyle(a);
      if (Number(as.opacity) === 0 || as.visibility === 'hidden') {
        why = 'skjult';
        break;
      }
      // Tilpasset tekst (.k-fit) skal kunne være i sin boks – også dér, hvor den får lov at stikke ud
      const fit = a.classList.contains('k-fit');
      const ox = fit || as.overflowX !== 'visible';
      const oy = fit || as.overflowY !== 'visible';
      if (!ox && !oy) continue;
      if ((as.overflowY === 'auto' || as.overflowY === 'scroll') && a.scrollHeight > a.clientHeight + 1) continue; // kan rulles
      const ar = a.getBoundingClientRect();
      const dv = Math.max(tr.bottom - ar.bottom, ar.top - tr.top);
      const dh = Math.max(tr.right - ar.right, ar.left - tr.left);
      const fs = parseFloat(cs.fontSize);
      // Linjeboksens luft over og under bogstaverne tæller ikke: 22 % af skriftstørrelsen tåles
      const how = (o) => (o === 'visible' ? 'stikker ud af' : 'klippet af');
      if (oy && dv > fs * 0.22) why = `${Math.round(dv)} px lodret ${how(as.overflowY)} .${String(a.className).split(' ')[0]}`;
      else if (ox && dh > 1.5) why = `${Math.round(dh)} px vandret ${how(as.overflowX)} .${String(a.className).split(' ')[0]}`;
    }
    if (why && why !== 'skjult') out.push(`“${t.slice(0, 28)}” ${why}`);
  }
  const sw = document.documentElement.scrollWidth - innerWidth;
  if (sw > 0) out.push(`siden kan rulles ${sw} px vandret`);
  const root = document.querySelector('.k-pa');
  const mode = !root ? 'mangler' : root.classList.contains('is-tiny') ? 'tiny' : root.classList.contains('is-short') ? 'short' : '';
  return { out, mode };
}

const browser = await chromium.launch();
try {
  for (const f of FRAMES) {
    const size = `${f.w}×${f.h}`;
    const ctx = await browser.newContext({ viewport: { width: f.w, height: f.h }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
    const queue = items.slice();
    const bad = [];
    const errors = [];
    const worker = async () => {
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
      for (;;) {
        const it = queue.shift();
        if (!it) break;
        await page.goto(`${BASE}/dev.html?view=phone&m=${it.type}&q=${it.id}&t=3&freeze=1`, { waitUntil: 'load' });
        await page.waitForSelector('.k-pa:not(.k-pa--ready)', { timeout: 10000 });
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(1300); // indflyvninger og skrifttilpasning falder til ro
        const r = await page.evaluate(findClipped);
        if (f.mode !== null && r.mode !== f.mode) bad.push(`${it.type} ${it.id}: layoutet er "${r.mode || 'almindeligt'}", ventede "${f.mode || 'almindeligt'}"`);
        if (r.out.length) bad.push(`${it.type} ${it.id}: ${r.out.slice(0, 3).join(' | ')}${r.out.length > 3 ? ` (+${r.out.length - 3})` : ''}`);
      }
      await page.close();
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    await ctx.close();
    if (errors.length) fail(`${size}: ${errors.length} sidefejl, fx ${errors[0]}`);
    if (bad.length) {
      fail(`${size}: ${bad.length} fund i ${items.length} spørgsmål`);
      bad.sort().forEach((l) => console.log('      ' + l));
    } else {
      const lay = f.mode === null ? '' : ` (${f.mode === 'tiny' ? 'meget lavt' : f.mode === 'short' ? 'lavt' : 'almindeligt'} layout)`;
      ok(`${size}: ingen klippet tekst i ${items.length} spørgsmål${lay}`);
    }
  }
} finally {
  await browser.close();
}

if (failures) {
  console.log(`\n${failures} fejl`);
  process.exit(1);
}
console.log('\nAlt i orden');
