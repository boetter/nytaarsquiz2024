// E2E for forsiden (index.html), 404-siden, manifestet og ikonerne.
// Tjekker: 0 konsolfejl i fem størrelser, ingen vandret scroll, de tre valg er rigtige links,
// titlen + "Vær med" er over folden på 390×844 (og alle tre kort på 1366×768), kodefeltet filtrerer
// og sender til /spil?k=…, tal fra data, uret mod midnat (31/12 og 1/1), siden uden JavaScript,
// reduceret bevægelse, ingen kald ud af huset.
//
// Kør:  node tools/dev-server.mjs --port 8115 --quiet &   og så   node tests/e2e/landing.mjs
// (BASE_URL=… for en anden server)
import { createRequire } from 'node:module';
import { QUESTIONS } from '../../site/js/game/bank.js';
import { CATEGORIES } from '../../site/data/categories.js';
import { MECHANICS } from '../../site/js/mechanics/index.js';
import { midnightText } from '../../site/js/landing/countdown.js';
import { cleanCode, joinUrl } from '../../site/js/landing/code.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const BASE = (process.env.BASE_URL || 'http://localhost:8115').replace(/\/$/, '');
const HOST = new URL(BASE).host;

let failures = 0;
const fail = (msg) => { failures += 1; console.log('  ✗ ' + msg); };
const ok = (msg) => console.log('  ✓ ' + msg);
const check = (cond, msg) => (cond ? ok(msg) : fail(msg));

/** Saml konsolfejl/-advarsler, sidefejl og kald til andre værter. */
function watch(page, bag, { allow404 = false } = {}) {
  page.on('console', (m) => {
    if (m.type() !== 'error' && m.type() !== 'warning') return;
    if (allow404 && /status of 404/.test(m.text())) return;
    bag.push(`${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => bag.push('pageerror: ' + e.message));
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (/^https?:$/.test(u.protocol) && u.host !== HOST) bag.push('eksternt kald: ' + r.url());
  });
}

// /tv, /spil og /solo bygges af andre; her svarer vi selv, så navigationen kan afprøves isoleret.
async function stubTargets(page) {
  await page.route(/\/(spil|tv|solo)(\?.*)?$/, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<!doctype html><html lang="da"><title>mål</title><body>mål</body></html>' }));
}

const SIZES = [
  { w: 360, h: 640, mobile: true },
  { w: 390, h: 844, mobile: true },
  { w: 768, h: 1024, mobile: true },
  { w: 1366, h: 768, mobile: false },
  { w: 1920, h: 1080, mobile: false },
];

const browser = await chromium.launch();
try {
  // ---------------------------------------------------------------- ren logik
  console.log('Ren logik (countdown.js / code.js)');
  check(midnightText(new Date(2026, 11, 9, 12, 0)).text === '23 dage til nytår', '9/12 → "23 dage til nytår"');
  check(midnightText(new Date(2026, 11, 30, 23, 59)).text === '2 dage til nytår', '30/12 → "2 dage til nytår"');
  check(midnightText(new Date(2026, 11, 31, 21, 15)).text === '2 t 45 min til midnat', '31/12 21:15 → "2 t 45 min til midnat"');
  check(midnightText(new Date(2026, 11, 31, 23, 48, 30)).text === '11 min til midnat', '31/12 23:48:30 → "11 min til midnat"');
  check(midnightText(new Date(2026, 11, 31, 23, 59, 30)).text === 'Under et minut til midnat!', '31/12 23:59:30 → sidste minut');
  check(midnightText(new Date(2027, 0, 1, 0, 3)).text === 'Godt nytår!', '1/1 → "Godt nytår!"');
  check(midnightText(new Date(2027, 0, 2, 10, 0)).text === '364 dage til nytår', '2/1 → næste nytår');
  check(cleanCode('kx1q a-t').code === 'KXQT' && cleanCode('kx1q').dropped, 'cleanCode filtrerer og melder smidte tegn');
  check(cleanCode('AEIOUY').code === '' && cleanCode('BCDFGH').code === 'BCDF', 'vokaler afvises, højst 4 bogstaver');
  check(joinUrl('KXQT') === '/spil?k=KXQT' && joinUrl('') === '/spil', 'joinUrl');

  // ---------------------------------------------------------------- fem størrelser
  for (const s of SIZES) {
    console.log(`Forsiden ${s.w}×${s.h}`);
    const ctx = await browser.newContext({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 1, isMobile: s.mobile, hasTouch: s.mobile });
    const page = await ctx.newPage();
    const bag = [];
    watch(page, bag);
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await page.waitForTimeout(900);
    const m = await page.evaluate(() => {
      const r = (sel) => document.querySelector(sel).getBoundingClientRect();
      return {
        sw: document.documentElement.scrollWidth,
        iw: window.innerWidth,
        title: r('h1').bottom,
        join: r('.ln-card--join').bottom,
        cards: [...document.querySelectorAll('.ln-card')].map((c) => c.getBoundingClientRect().bottom),
        joinFirst: r('.ln-card--join').top < r('.ln-card--tv').top,
      };
    });
    check(m.sw <= m.iw, `ingen vandret scroll (scrollWidth ${m.sw} ≤ ${m.iw})`);
    if (s.w === 390) {
      check(m.title < s.h && m.join <= s.h, `titel + "Vær med" over folden (kortets bund ${Math.round(m.join)} ≤ ${s.h})`);
    }
    if (s.mobile && s.w < 761) check(m.joinFirst, '"Vær med" er det første kort på mobil');
    if (s.w === 1366) check(Math.max(...m.cards) <= s.h, `alle tre kort over folden (bund ${Math.round(Math.max(...m.cards))} ≤ ${s.h})`);
    check(bag.length === 0, 'ingen konsolfejl/-advarsler/eksterne kald' + (bag.length ? ': ' + bag.join(' | ') : ''));
    await ctx.close();
  }

  // ---------------------------------------------------------------- indhold, links og data
  console.log('Indhold og links');
  {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const page = await ctx.newPage();
    const bag = [];
    watch(page, bag);
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => !document.getElementById('ln-mechs').hidden);
    const info = await page.evaluate(() => ({
      lang: document.documentElement.lang,
      title: document.title,
      h1: document.querySelector('h1').textContent.replace(/\s+/g, ' ').trim(),
      main: !!document.querySelector('main'),
      desc: document.querySelector('meta[name="description"]')?.content || '',
      og: ['og:title', 'og:description', 'og:image'].map((p) => document.querySelector(`meta[property="${p}"]`)?.content || ''),
      theme: document.querySelector('meta[name="theme-color"]')?.content,
      tv: document.querySelectorAll('a[href="/tv"]').length,
      solo: document.querySelectorAll('a[href="/solo"]').length,
      y2024: document.querySelectorAll('a[href="/2024/"]').length,
      form: document.getElementById('ln-join').getAttribute('action'),
      facts: document.getElementById('ln-facts').textContent.replace(/ /g, ' '),
      mechs: document.querySelectorAll('#ln-mech-list li').length,
      cats: document.querySelectorAll('#ln-cat-list li').length,
      clock: document.getElementById('ln-midnight-text').textContent,
    }));
    check(info.lang === 'da' && info.title.includes('Nytårsquiz 2026') && info.desc.length > 40, 'lang="da", <title> og meta description');
    check(info.main && info.h1 === 'Nytårsquiz 2026', '<main> og <h1> "Nytårsquiz 2026"');
    check(info.og[0] && info.og[1] && info.og[2] === '/img/og.png' && info.theme, 'Open Graph-tags og theme-color');
    check(info.tv === 1 && info.solo === 1 && info.form === '/spil', 'rigtige links: /tv, /solo og formularen til /spil');
    check(info.y2024 === 1, 'link til /2024/');
    const want = `${QUESTIONS.length} spørgsmål, ${CATEGORIES.length} kategorier, ${Object.keys(MECHANICS).length} måder at svare på`;
    check(info.facts === want, `tal fra data: "${info.facts}"`);
    check(info.mechs === Object.keys(MECHANICS).length && info.cats === CATEGORIES.length, `${info.mechs} svarformer og ${info.cats} kategorier vist`);
    check(info.clock === midnightText(new Date()).text, `uret: "${info.clock}"`);
    check(bag.length === 0, 'ingen konsolfejl' + (bag.length ? ': ' + bag.join(' | ') : ''));

    // Klik på kortene (hele kortet er klikbart)
    await stubTargets(page);
    // Klik midt på kortets brødtekst/tegning: det udstrakte link skal fange klikket.
    const clickAt = async (sel) => {
      const b = await page.locator(sel).boundingBox();
      await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    };
    await clickAt('.ln-card--tv .ln-card-text');
    await page.waitForURL('**/tv');
    check(new URL(page.url()).pathname === '/tv', 'klik på Storskærm-kortet → /tv');
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await clickAt('.ln-card--solo .ln-ill');
    await page.waitForURL('**/solo');
    check(new URL(page.url()).pathname === '/solo', 'klik på Spil alene-kortet → /solo');
    await ctx.close();
  }

  // ---------------------------------------------------------------- kodefeltet
  console.log('Kodefeltet');
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    const bag = [];
    watch(page, bag);
    await stubTargets(page);
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await page.tap('#ln-code');
    await page.keyboard.type('k1');
    check(await page.$eval('#ln-join-hint', (h) => h.classList.contains('is-warn')), 'tip om ugyldige tegn vises');
    await page.keyboard.type('x a?é-qtz');
    const v = await page.inputValue('#ln-code');
    check(v === 'KXQT', `ugyldige tegn ignoreres, versaler, højst 4 ("k1x a?é-qtz" → "${v}")`);
    const tiles = await page.$$eval('.ln-tile', (t) => t.map((x) => x.textContent).join(''));
    check(tiles === 'KXQT', 'bogstavbrikkerne viser koden');
    check(/Klar/.test(await page.textContent('#ln-join-hint')), 'fuld kode: "Klar!"');
    await page.click('.ln-join-go');
    await page.waitForURL('**/spil?k=KXQT');
    check(page.url() === BASE + '/spil?k=KXQT', '"Jeg er med" → /spil?k=KXQT');

    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await page.fill('#ln-code', 'bc');
    await page.press('#ln-code', 'Enter');
    await page.waitForTimeout(300);
    check(new URL(page.url()).pathname === '/' && /mangler/.test(await page.textContent('#ln-join-hint')), 'halv kode: bliver stående og siger, hvad der mangler');
    await page.fill('#ln-code', '');
    await page.click('.ln-join-go');
    await page.waitForURL('**/spil');
    check(page.url() === BASE + '/spil', 'uden kode → /spil');
    check(bag.length === 0, 'ingen konsolfejl' + (bag.length ? ': ' + bag.join(' | ') : ''));
    await ctx.close();
  }

  // ---------------------------------------------------------------- tastatur
  console.log('Tastatur');
  {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const page = await ctx.newPage();
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    const order = [];
    for (let i = 0; i < 4; i += 1) {
      await page.keyboard.press('Tab');
      order.push(await page.evaluate(() => document.activeElement.getAttribute('href') || document.activeElement.id || document.activeElement.className));
    }
    check(order[0] === '/tv' && order[1] === 'ln-code' && /ln-join-go/.test(order[2]) && order[3] === '/solo', 'tab-rækkefølge: Storskærmen → kode → Jeg er med → Spil alene (' + order.join(', ') + ')');
    await ctx.close();
  }

  // ---------------------------------------------------------------- uret på særlige dage
  console.log('Uret mod midnat');
  for (const [iso, want] of [['2026-12-31T21:15:00Z', '2 t 45 min til midnat'], ['2027-01-01T00:20:00Z', 'Godt nytår!']]) {
    const ctx = await browser.newContext({ timezoneId: 'UTC', viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.clock.setFixedTime(new Date(iso));
    await page.goto(BASE + '/', { waitUntil: 'load' });
    const t = await page.textContent('#ln-midnight-text');
    check(t === want, `${iso} → "${t}"`);
    await ctx.close();
  }

  // ---------------------------------------------------------------- uden JavaScript
  console.log('Uden JavaScript');
  {
    const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await stubTargets(page);
    await page.goto(BASE + '/', { waitUntil: 'load' });
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    check(sw <= 390, 'ingen vandret scroll');
    check((await page.textContent('#ln-facts')) === 'på den sjove måde', 'undertitlen har en pæn reserve-tekst');
    check(await page.isVisible('#ln-code'), 'kodefeltet er et almindeligt synligt felt');
    await page.fill('#ln-code', 'KXQT');
    await page.click('.ln-join-go');
    await page.waitForURL('**/spil?k=KXQT');
    check(true, 'formularen sender selv til /spil?k=KXQT');
    await ctx.close();
  }

  // ---------------------------------------------------------------- reduceret bevægelse
  console.log('Reduceret bevægelse');
  {
    const ctx = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1366, height: 768 } });
    const page = await ctx.newPage();
    const bag = [];
    watch(page, bag);
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await page.waitForTimeout(400);
    check(bag.length === 0, 'ingen konsolfejl' + (bag.length ? ': ' + bag.join(' | ') : ''));
    await ctx.close();
  }

  // ---------------------------------------------------------------- 404, manifest og ikoner
  console.log('404, manifest og ikoner');
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    const bag = [];
    watch(page, bag, { allow404: true });
    const res = await page.goto(BASE + '/findes/ikke/her', { waitUntil: 'networkidle' });
    check(res.status() === 404, '404-status');
    check((await page.textContent('h1')).includes('gået i byen') && (await page.getAttribute('a.k-btn', 'href')) === '/', '404: tekst og link tilbage til /');
    check(await page.evaluate(() => getComputedStyle(document.querySelector('.nf-card')).backgroundColor !== 'rgba(0, 0, 0, 0)'), '404: CSS indlæst fra en dyb adresse');
    check(bag.length === 0, '404: ingen andre konsolfejl' + (bag.length ? ': ' + bag.join(' | ') : ''));

    const man = await page.request.get(BASE + '/manifest.webmanifest');
    const mj = await man.json();
    check(man.ok() && mj.lang === 'da' && mj.icons.length >= 3, 'manifest.webmanifest');
    for (const [file, w, h] of [['icon-32.png', 32, 32], ['apple-touch-icon.png', 180, 180], ['icon-192.png', 192, 192], ['icon-512.png', 512, 512], ['icon-maskable-512.png', 512, 512], ['og.png', 1200, 630]]) {
      const r = await page.request.get(BASE + '/img/' + file);
      const b = await r.body();
      const pw = b.readUInt32BE(16);
      const ph = b.readUInt32BE(20);
      check(r.ok() && pw === w && ph === h, `${file} ${pw}×${ph}`);
    }
    const svg = await page.request.get(BASE + '/img/icon.svg');
    check(svg.ok() && (await svg.text()).includes('<svg'), 'icon.svg');
    await ctx.close();
  }
} finally {
  await browser.close();
}

console.log(failures ? `\n${failures} fejl` : '\nAlt i orden');
process.exit(failures ? 1 : 0);
