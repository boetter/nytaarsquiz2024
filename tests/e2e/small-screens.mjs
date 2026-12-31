// E2E for de LAVE skærme: PhoneAsk måler sin egen ramme (.k-pa) og sætter "is-short" (< 35 rem)
// og "is-tiny" (< 29,5 rem); CSS'en strammer så layoutet, og ordnings-mekanikken sætter selv
// "is-tight" på lave ringe. Her tjekkes ikke bare tekstbeskæring, men at svarformerne
// FUNGERER i de to lave layouts (tryk, træk, lås):
//   A  Klassikeren (mc) og Sandt eller skrøne (swipe) i harnessen ved 375x520 og 375x440:
//      layoutklasser, betjening, [onLock]-værdi mod judge.js, ingen konsolfejl, og at hvert
//      trykmål ligger helt inde i skærmen og ikke er dækket af andet midt i målet.
//   B  Resize midt i et spørgsmål (order politik-12, pairs kultur-15): 390x844 → 375x440 og
//      tilbage; halvt svar bevares, klasserne følger med, og svaret kan stadig gøres færdigt og låses.
//   C  Den rigtige app med værtens fjernbetjening (spil.html?demo=ask&host=1&freeze=1) ved 375x548
//      for alle ni svarformer: .ph-host helt inde i skærmen, ikke oven i .k-pa, knapper >= 44 px.
//      Uden host=1: is-short men ikke is-tiny, og .k-pa helt inde i skærmen.
//   D  Solo-startskærmen (solo.html?demo=start): Start-knappen og linkene på små skærme, laptops (også lave
//      vinduer, hvor kolonnen kun er 480–760 px høj) og liggende mobiler, og at hvert valg kan nås – også dér,
//      hvor formularen må rulle (320x480).
//   E  Liggende mobil (844x390, 740x304, 568x320) og et lavt, bredt vindue (1280x500): tilmeldingen, beskederne og
//      alle faser i mobiludgaven og solo – også som vært, og med alle ni svarformer både åbne og låste. Visningen
//      bruger hele skærmen, intet er klippet væk (alt kan ses eller rulles frem), og intet ligger oven i hinanden:
//      hverken scenens blokke indbyrdes, scenen og bjælkerne omkring den (bordkort, reaktioner, værtens
//      fjernbetjening) eller svarformens tekster og låseknappen. På 844x390 og 1280x500 kræver ingen scene rulning –
//      heller ikke hos værten, hvis fjernbetjening deler række med bordkortet, så spørgsmålet får højden (rammen
//      skal være mindst 17,5 rem høj). Til sidst de smalle, lave vinduer (400x320, 360x330: en mobil på højkant
//      med tastaturet fremme eller i delt skærm), som også tæller som "liggende": her må der rulles, men intet må
//      gå tabt.
//   F  Små telefoner på højkant: iPhone 12–16 i Safari (390x664) og iPhone SE i Safari (375x548) – her skal hver
//      fase kunne være der uden at rulle, også hos værten, hvor fjernbetjeningen tager sin del af højden. Skallen
//      måler, om scenen kan være på sin plads, og strammer ét trin ad gangen (.is-low, så .is-tiny), til den kan:
//      podiet hos værten skal være strammet, mens gæstens lobby skal stå i fuld udgave (ingen stramning uden
//      grund). En scene, der vokser, efter at den er tegnet, skal blive målt igen, og ny plads skal give fuld udgave
//      igen. På en helt lille telefon (320x480) og i den laveste kolonne på en bærbar (1000x521) må scenen rulle,
//      men intet må gå tabt eller ligge oven i hinanden.
//
// Kør:  node tests/e2e/run.mjs small-screens
//  eller  node tools/dev-server.mjs --port 8112 --quiet &   og så   node tests/e2e/small-screens.mjs
// (BASE_URL=… for en anden server; SHOTS=/sti gemmer skærmbilleder af fejl; SECTIONS=D,E kører kun de nævnte afsnit;
//  SCROLLS=1 skriver, hvor meget hver scene i E og F skal rulles; JOBS=1 måler én skærmstørrelse ad gangen i stedet for tre)
import { createRequire } from 'node:module';
import { judge } from '../../site/js/game/judge.js';
import { findQuestion } from '../../site/js/dev/fake.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const BASE = (process.env.BASE_URL || 'http://localhost:8112').replace(/\/$/, '');
const SHOTS = process.env.SHOTS || '';
const SECTIONS = (process.env.SECTIONS || '').split(',').map((x) => x.trim().toUpperCase()).filter(Boolean);
const want = (name) => !SECTIONS.length || SECTIONS.includes(name);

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

async function newPage(browser, w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const bag = { errors: [], locks: [] };
  watch(page, bag);
  return { ctx, page, bag };
}

async function shot(page, name) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/small-${name}.png` }).catch(() => {});
}

/** Klasserne på .k-pa. */
async function paClasses(page) {
  return page.$eval('.k-pa', (el) => ({ short: el.classList.contains('is-short'), tiny: el.classList.contains('is-tiny') }));
}

/** Tjekker klasserne: want = 'normal' | 'short' | 'tiny'. */
async function expectLayout(page, want, label) {
  const c = await paClasses(page);
  const got = c.tiny ? (c.short ? 'tiny' : 'tiny-uden-short') : c.short ? 'short' : 'normal';
  if (got !== want) {
    fail(`${label}: forventede layout "${want}", fik "${got}"`);
    return false;
  }
  return true;
}

/** Ligger alle synlige, aktive trykmål helt inde i skærmen og er de ikke dækket midt i målet? */
async function checkTargets(page, selector, label) {
  const res = await page.evaluate((sel) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const out = [];
    for (const el of document.querySelectorAll(sel)) {
      if (el.disabled) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const top = document.elementFromPoint(cx, cy);
      out.push({
        text: (el.textContent || '').trim().slice(0, 24),
        inside: r.left >= -0.5 && r.top >= -0.5 && r.right <= vw + 0.5 && r.bottom <= vh + 0.5,
        covered: !(top && (top === el || el.contains(top))),
        box: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)],
        vp: [vw, vh],
      });
    }
    return out;
  }, selector);
  if (res.length === 0) {
    fail(`${label}: ingen trykmål (${selector})`);
    return false;
  }
  let good = true;
  for (const t of res) {
    if (!t.inside) {
      fail(`${label}: "${t.text}" ligger ikke helt inde i skærmen ${t.box} (skærm ${t.vp})`);
      good = false;
    }
    if (t.covered) {
      fail(`${label}: "${t.text}" er dækket midt i målet ${t.box}`);
      good = false;
    }
  }
  return good;
}

const LOW = [
  { w: 375, h: 520, want: 'short' },
  { w: 375, h: 440, want: 'tiny' },
];

// ---------------------------------------------------------------------------
// A. mc og swipe
// ---------------------------------------------------------------------------
async function lastValue(bag) {
  const lock = bag.locks[bag.locks.length - 1];
  return lock ? JSON.parse(lock.split(' ')[1]) : undefined;
}

async function mcCase(browser, id, lay) {
  const q = findQuestion('mc', id);
  const tag = `mc ${id} ${lay.w}x${lay.h}`;
  const { ctx, page, bag } = await newPage(browser, lay.w, lay.h);
  await page.goto(`${BASE}/dev.html?view=phone&m=mc&q=${id}&t=4&freeze=1`);
  await page.waitForSelector('.m-mc-strip');
  await page.waitForTimeout(700);
  const before = failures;
  await expectLayout(page, lay.want, tag);
  await checkTargets(page, '.m-mc-strip', tag);
  // vælg det rigtige svar (teksten fortæller, hvilken strimmel)
  const text = q.options[q.answer];
  const strip = page.locator('.m-mc-strip', { hasText: text }).first();
  await strip.tap();
  await page.waitForTimeout(400);
  const value = await lastValue(bag);
  if (value === undefined) fail(`${tag}: ingen [onLock] efter tryk`);
  else {
    const j = judge(q, value);
    if (value !== q.answer || !j.correct) fail(`${tag}: value ${JSON.stringify(value)} ≠ ${q.answer} (${j.label})`);
  }
  if (bag.locks.length !== 1) fail(`${tag}: forventede ét [onLock], fik ${bag.locks.length}`);
  if (bag.errors.length) fail(`${tag}: konsolfejl: ${bag.errors.join(' | ')}`);
  if (failures === before) ok(`${tag}: layout ${lay.want}, trykmål inde og fri, tryk låser value ${value} → ${judge(q, value).label}`);
  else await shot(page, `mc-${id}-${lay.w}x${lay.h}`);
  await ctx.close();
}

async function swipeGesture(cdp, page, dir) {
  const box = await page.$eval('.m-swipe-card.is-top', (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width };
  });
  const pt = (x) => [{ x, y: box.y, id: 1, radiusX: 6, radiusY: 6, force: 1 }];
  const to = box.x + dir * box.w * 0.7;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(box.x) });
  for (let i = 1; i <= 12; i += 1) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(box.x + ((to - box.x) * i) / 12) });
    await page.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

async function swipeCase(browser, id, lay) {
  const q = findQuestion('swipe', id);
  const n = q.cards.length;
  const tag = `swipe ${id} ${lay.w}x${lay.h}`;
  const { ctx, page, bag } = await newPage(browser, lay.w, lay.h);
  await page.goto(`${BASE}/dev.html?view=phone&m=swipe&q=${id}&t=4&freeze=1`);
  await page.waitForSelector('.m-swipe-card.is-top');
  await page.waitForTimeout(700);
  const cdp = await ctx.newCDPSession(page);
  const before = failures;
  await expectLayout(page, lay.want, tag);
  await checkTargets(page, '.m-swipe-btn', tag);
  let swipes = 0;
  let taps = 0;
  for (let i = 0; i < n; i += 1) {
    const truth = q.cards[i].a;
    const num = await page.$eval('.m-swipe-card.is-top .m-swipe-num', (el) => el.textContent).catch(() => '');
    if (num !== `${i + 1}/${n}`) fail(`${tag}: øverste kort er "${num}", forventede ${i + 1}/${n}`);
    if (i % 2 === 1) {
      await swipeGesture(cdp, page, truth ? 1 : -1);
      swipes += 1;
    } else {
      await page.locator(truth ? '.m-swipe-btn.is-yes' : '.m-swipe-btn.is-no').tap();
      taps += 1;
    }
    await page.waitForTimeout(450);
  }
  const value = await lastValue(bag);
  if (value === undefined) fail(`${tag}: ingen [onLock] efter ${n} kort`);
  else {
    const j = judge(q, value);
    if (!Array.isArray(value) || value.length !== n || !j.correct) fail(`${tag}: value ${JSON.stringify(value)} dømt ${JSON.stringify(j)}`);
  }
  if (bag.locks.length !== 1) fail(`${tag}: forventede ét [onLock], fik ${bag.locks.length}`);
  if (bag.errors.length) fail(`${tag}: konsolfejl: ${bag.errors.join(' | ')}`);
  if (failures === before) ok(`${tag}: layout ${lay.want}, ${taps} knaptryk + ${swipes} swipes → ${JSON.stringify(value)} (${judge(q, value).label})`);
  else await shot(page, `swipe-${id}-${lay.w}x${lay.h}`);
  await ctx.close();
}

async function sectionA(browser) {
  console.log('A. Klassikeren og Sandt eller skrøne i de to lave layouts');
  for (const lay of LOW) {
    for (const id of ['royal-04', 'skaevt-06']) await mcCase(browser, id, lay);
    for (const id of ['royal-07', 'skaevt-03']) await swipeCase(browser, id, lay);
  }
}

// ---------------------------------------------------------------------------
// B. Resize midt i et spørgsmål
// ---------------------------------------------------------------------------
async function readOrder(page) {
  return page.$$eval('.m-order-in .m-order-slot', (els) => {
    const pairs = els.map((el) => [Number(el.style.getPropertyValue('--slot')), Number(el.getAttribute('data-item'))]);
    pairs.sort((a, b) => a[0] - b[0]);
    return pairs.map((p) => p[1]);
  });
}

/** Færdiggør rækkefølgen 0,1,2,… med ▲-knapperne (tap kræver, at knappen er synlig og ikke dækket). */
async function orderFinish(page, n) {
  for (let k = 0; k < n; k += 1) {
    let cur = await readOrder(page);
    let guard = 0;
    while (cur.indexOf(k) > k && guard++ < 20) {
      await page.locator(`.m-order-in .m-order-slot[data-item="${k}"] button[aria-label="Flyt op"]`).tap({ timeout: 4000 });
      await page.waitForTimeout(90);
      cur = await readOrder(page);
    }
  }
}

async function resizeOrder(browser, from, to) {
  const id = 'politik-12';
  const q = findQuestion('order', id);
  const n = q.items.length;
  const tag = `order ${id} ${from.w}x${from.h} → ${to.w}x${to.h}`;
  const { ctx, page, bag } = await newPage(browser, from.w, from.h);
  await page.goto(`${BASE}/dev.html?view=phone&m=order&q=${id}&t=4&freeze=1`);
  await page.waitForSelector('.m-order-in .m-order-slot');
  await page.waitForTimeout(700);
  const before = failures;
  await expectLayout(page, from.want, tag + ' (start)');
  // ét ring flyttes: den sidste op ét trin
  const last = (await readOrder(page))[n - 1];
  await page.locator(`.m-order-in .m-order-slot[data-item="${last}"] button[aria-label="Flyt op"]`).tap({ timeout: 4000 });
  await page.waitForTimeout(400);
  const partial = await readOrder(page);
  if (partial[n - 2] !== last) fail(`${tag}: ringen kom ikke et trin op (${partial})`);
  await page.setViewportSize({ width: to.w, height: to.h });
  await page.waitForTimeout(600);
  await expectLayout(page, to.want, tag + ' (efter resize)');
  const after = await readOrder(page);
  if (after.join() !== partial.join()) fail(`${tag}: rækkefølgen ændrede sig ved resize: [${partial}] → [${after}]`);
  if (await page.locator('.k-pa-foot button').isDisabled()) fail(`${tag}: låseknappen slukkede ved resize`);
  await orderFinish(page, n);
  const fin = await readOrder(page);
  if (fin.join() !== q.items.map((_, i) => i).join()) fail(`${tag}: kunne ikke gøre rækkefølgen færdig efter resize (${fin})`);
  await page.locator('.k-pa-foot button').tap({ timeout: 4000 });
  await page.waitForTimeout(300);
  const value = await lastValue(bag);
  if (value === undefined) fail(`${tag}: ingen [onLock]`);
  else {
    const j = judge(q, value);
    if (!j.correct || value.join() !== fin.join()) fail(`${tag}: value ${JSON.stringify(value)} dømt ${JSON.stringify(j)}`);
  }
  if (bag.errors.length) fail(`${tag}: konsolfejl: ${bag.errors.join(' | ')}`);
  if (failures === before) ok(`${tag}: halvt svar [${partial}] bevaret, klasser ${to.want}, færdigt og låst → ${judge(q, value).label}`);
  else await shot(page, `order-${from.w}x${from.h}-${to.w}x${to.h}`);
  await ctx.close();
}

async function linkedPairs(page) {
  return page.evaluate(() => {
    const t = (el) => el.querySelector('.m-pairs-text').textContent;
    const L = Array.from(document.querySelectorAll('.m-pairs-in [data-side="L"].is-linked')).map(t);
    const R = Array.from(document.querySelectorAll('.m-pairs-in [data-side="R"].is-linked')).map(t);
    const ribbons = document.querySelectorAll('.m-pairs-in .m-pairs-svg .m-pairs-ribbon:not(.is-unsnap)').length;
    return { L, R, ribbons };
  });
}

async function pairCenter(page, side, pos) {
  return page.$eval(`.m-pairs-in [data-side="${side}"][data-pos="${pos}"]`, (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
}

async function pairTap(page, p) {
  await page.touchscreen.tap(p.x, p.y);
  await page.waitForTimeout(220);
}

async function resizePairs(browser, from, to) {
  const id = 'kultur-15';
  const q = findQuestion('pairs', id);
  const tag = `pairs ${id} ${from.w}x${from.h} → ${to.w}x${to.h}`;
  const { ctx, page, bag } = await newPage(browser, from.w, from.h);
  await page.goto(`${BASE}/dev.html?view=phone&m=pairs&q=${id}&t=4&freeze=1`);
  await page.waitForSelector('.m-pairs-in [data-side="R"]');
  await page.waitForTimeout(800);
  const before = failures;
  await expectLayout(page, from.want, tag + ' (start)');
  const rightPos = async (ri) => {
    const texts = await page.$$eval('.m-pairs-in [data-side="R"]', (els) =>
      els.map((el) => [Number(el.getAttribute('data-pos')), el.querySelector('.m-pairs-text').textContent]));
    const hit = texts.find((x) => x[1] === q.right[ri]);
    return hit ? hit[0] : -1;
  };
  // ét par bindes: L0 → R(0)
  await pairTap(page, await pairCenter(page, 'L', 0));
  await pairTap(page, await pairCenter(page, 'R', await rightPos(0)));
  await page.waitForTimeout(500);
  const partial = await linkedPairs(page);
  if (partial.ribbons !== 1 || partial.L.length !== 1 || partial.R.length !== 1) fail(`${tag}: forventede ét bundet par før resize, fik ${JSON.stringify(partial)}`);
  await page.setViewportSize({ width: to.w, height: to.h });
  await page.waitForTimeout(600);
  await expectLayout(page, to.want, tag + ' (efter resize)');
  const after = await linkedPairs(page);
  if (JSON.stringify(after) !== JSON.stringify(partial)) fail(`${tag}: det bundne par ændrede sig ved resize: ${JSON.stringify(partial)} → ${JSON.stringify(after)}`);
  // resten bindes med tryk-tryk
  for (let i = 1; i < 4; i += 1) {
    await pairTap(page, await pairCenter(page, 'L', i));
    await pairTap(page, await pairCenter(page, 'R', await rightPos(i)));
  }
  await page.waitForTimeout(400);
  const lockBtn = page.locator('.k-pa-foot button');
  if (await lockBtn.isDisabled()) fail(`${tag}: låseknappen er slukket, selv om alle fire er bundet`);
  else {
    await lockBtn.tap({ timeout: 4000 });
    await page.waitForTimeout(300);
    const value = await lastValue(bag);
    if (value === undefined) fail(`${tag}: ingen [onLock]`);
    else {
      const j = judge(q, value);
      if (!j.correct || value.join() !== '0,1,2,3') fail(`${tag}: value ${JSON.stringify(value)} dømt ${JSON.stringify(j)}`);
    }
  }
  if (bag.errors.length) fail(`${tag}: konsolfejl: ${bag.errors.join(' | ')}`);
  if (failures === before) ok(`${tag}: parret "${partial.L[0]}" bevaret, klasser ${to.want}, færdigt og låst`);
  else await shot(page, `pairs-${from.w}x${from.h}-${to.w}x${to.h}`);
  await ctx.close();
}

async function sectionB(browser) {
  console.log('B. Resize midt i et spørgsmål');
  const big = { w: 390, h: 844, want: 'normal' };
  const tiny = { w: 375, h: 440, want: 'tiny' };
  await resizeOrder(browser, big, tiny);
  await resizeOrder(browser, tiny, big);
  await resizePairs(browser, big, tiny);
  await resizePairs(browser, tiny, big);
}

// ---------------------------------------------------------------------------
// C. Værtens fjernbetjening i den rigtige app
// ---------------------------------------------------------------------------
const TYPES = ['mc', 'pop', 'swipe', 'slider', 'order', 'map', 'wheel', 'pairs', 'letters'];

async function sectionC(browser) {
  console.log('C. Appen med og uden værtens fjernbetjening (375x548)');
  for (const t of TYPES) {
    const tag = `${t} med host`;
    const { ctx, page, bag } = await newPage(browser, 375, 548);
    const before = failures;
    await page.goto(`${BASE}/spil.html?demo=ask&type=${t}&host=1&freeze=1`);
    await page.waitForSelector('.k-pa');
    await page.waitForTimeout(900);
    await expectLayout(page, 'tiny', tag);
    const m = await page.evaluate(() => {
      const host = document.querySelector('.ph-host');
      const pa = document.querySelector('.k-pa').getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (!host) return null;
      const r = host.getBoundingClientRect();
      const cs = getComputedStyle(host);
      const vis = r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
      const btns = Array.from(host.querySelectorAll('button, a')).map((b) => {
        const br = b.getBoundingClientRect();
        return { text: (b.textContent || '').trim().slice(0, 20), h: br.height, w: br.width };
      });
      return { vis, box: [r.left, r.top, r.right, r.bottom], pa: [pa.left, pa.top, pa.right, pa.bottom], vw, vh, btns };
    });
    if (!m) fail(`${tag}: .ph-host findes ikke`);
    else {
      const r = m.box;
      if (!m.vis) fail(`${tag}: .ph-host er ikke synlig`);
      if (r[0] < -0.5 || r[1] < -0.5 || r[2] > m.vw + 0.5 || r[3] > m.vh + 0.5) fail(`${tag}: .ph-host ligger ikke helt inde i skærmen (${r.map(Math.round)} i ${m.vw}x${m.vh})`);
      const overlap = Math.min(r[3], m.pa[3]) - Math.max(r[1], m.pa[1]);
      if (overlap > 1) fail(`${tag}: .ph-host overlapper .k-pa med ${overlap.toFixed(1)} px (host ${r.map(Math.round)}, k-pa ${m.pa.map(Math.round)})`);
      if (m.btns.length === 0) fail(`${tag}: ingen knapper i .ph-host`);
      for (const b of m.btns) if (b.h < 44 - 0.5) fail(`${tag}: knappen "${b.text}" er kun ${b.h.toFixed(1)} px høj (kræver 44)`);
    }
    if (bag.errors.length) fail(`${tag}: konsolfejl: ${bag.errors.join(' | ')}`);
    if (failures === before) ok(`${tag}: is-tiny, .ph-host inde og frit af .k-pa, knapper >= 44 px (${m.btns.map((b) => Math.round(b.h)).join('/')})`);
    else await shot(page, `host-${t}`);
    await ctx.close();
  }
  for (const t of TYPES) {
    const tag = `${t} uden host`;
    const { ctx, page, bag } = await newPage(browser, 375, 548);
    const before = failures;
    await page.goto(`${BASE}/spil.html?demo=ask&type=${t}&freeze=1`);
    await page.waitForSelector('.k-pa');
    await page.waitForTimeout(900);
    await expectLayout(page, 'short', tag);
    const m = await page.evaluate(() => {
      const r = document.querySelector('.k-pa').getBoundingClientRect();
      return { box: [r.left, r.top, r.right, r.bottom], vw: window.innerWidth, vh: window.innerHeight, host: !!document.querySelector('.ph-host') };
    });
    const r = m.box;
    if (r[0] < -0.5 || r[1] < -0.5 || r[2] > m.vw + 0.5 || r[3] > m.vh + 0.5) fail(`${tag}: .k-pa ligger ikke helt inde i skærmen (${r.map(Math.round)} i ${m.vw}x${m.vh})`);
    if (m.host) fail(`${tag}: .ph-host findes uden host=1`);
    if (bag.errors.length) fail(`${tag}: konsolfejl: ${bag.errors.join(' | ')}`);
    if (failures === before) ok(`${tag}: is-short uden is-tiny, .k-pa inde i skærmen (bund ${Math.round(r[3])} af ${m.vh})`);
    else await shot(page, `nohost-${t}`);
    await ctx.close();
  }
}

// ---------------------------------------------------------------------------
// D. Solo-startskærmen
// ---------------------------------------------------------------------------
async function sectionD(browser) {
  console.log('D. Solo-startskærmen');
  const cases = [
    { w: 375, h: 548, mobile: true, links: true, full: true },
    { w: 360, h: 560, mobile: true, links: true, full: true },
    { w: 320, h: 480, mobile: true, links: false, full: false },
    { w: 1280, h: 800, mobile: false, links: false, full: true, noScroll: true },
    { w: 1280, h: 680, mobile: false, links: false, full: true, noScroll: true },
    // bærbar med browserens bjælker fremme: kolonnen er lav, men alt skal stadig kunne ses uden at rulle
    { w: 1440, h: 760, mobile: false, links: true, full: true, noScroll: true },
    { w: 1280, h: 720, mobile: false, links: true, full: true, noScroll: true },
    { w: 1366, h: 600, mobile: false, links: true, full: true, noScroll: true },
    { w: 1280, h: 560, mobile: false, links: true, full: true, noScroll: true },
    // lavest mulige kolonne: formularen må rulle, men Start klistrer til bunden
    { w: 1280, h: 521, mobile: false, links: true, full: false, noScroll: true },
    // liggende mobil: to kolonner på hele skærmen
    { w: 844, h: 390, mobile: true, links: true, full: true, wide: true },
    { w: 667, h: 375, mobile: true, links: true, full: true, wide: true },
    { w: 740, h: 304, mobile: true, links: true, full: true, wide: true },
    { w: 568, h: 320, mobile: true, links: true, full: true, wide: true },
  ];
  for (const c of cases) {
    const tag = `solo-start ${c.w}x${c.h}`;
    const ctx = await browser.newContext({ viewport: { width: c.w, height: c.h }, deviceScaleFactor: 1, hasTouch: c.mobile, isMobile: c.mobile });
    const page = await ctx.newPage();
    const bag = { errors: [], locks: [] };
    watch(page, bag);
    const before = failures;
    await page.goto(`${BASE}/solo.html?demo=start`);
    await page.waitForSelector('.so-start button[type=submit]');
    await page.waitForTimeout(900);
    const m = await page.evaluate(() => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const box = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return { l: r.left, t: r.top, r: r.right, b: r.bottom, vis: r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' };
      };
      return {
        vw, vh,
        start: box('.so-start button[type=submit]'),
        mute: box('.so-mute'),
        home: box('.so-home'),
        root: box('.k-phone-root'),
        scroll: document.scrollingElement.scrollHeight - document.scrollingElement.clientHeight,
        scrollY: window.scrollY,
      };
    });
    if (c.wide && (!m.root || m.root.r - m.root.l < m.vw - 1)) fail(`${tag}: solo bruger ikke hele skærmens bredde på en liggende mobil (${m.root ? Math.round(m.root.r - m.root.l) : '?'} px af ${m.vw})`);
    const inside = (b) => b && b.vis && b.l >= -0.5 && b.t >= -0.5 && b.r <= m.vw + 0.5 && b.b <= m.vh + 0.5;
    const fmt = (b) => (b ? [b.l, b.t, b.r, b.b].map(Math.round).join(',') : 'mangler');
    if (c.full) {
      if (!inside(m.start)) fail(`${tag}: Start-knappen ligger ikke helt inde i skærmen (${fmt(m.start)} i ${m.vw}x${m.vh})`);
    } else {
      // lille skærm: indholdet må scrolle, men Start skal være synlig (klistrer til bunden)
      const visible = m.start && m.start.vis && m.start.b > 0 && m.start.t < m.vh && m.start.b <= m.vh + 0.5;
      if (!visible) fail(`${tag}: Start-knappen er ikke synlig i skærmen (${fmt(m.start)} i ${m.vw}x${m.vh})`);
    }
    if (c.links) {
      if (!inside(m.mute)) fail(`${tag}: .so-mute er ikke synlig inde i skærmen (${fmt(m.mute)})`);
      if (!inside(m.home)) fail(`${tag}: .so-home er ikke synlig inde i skærmen (${fmt(m.home)})`);
    }
    if (c.noScroll && m.scroll > 1) fail(`${tag}: siden kan scrolle ${m.scroll} px på en laptop`);
    // Hvert valg (navn, avatarer, længder, lyd, forside) skal kunne nås: rullet ind i formularen (den ruller selv,
    // når skærmen er for lav) må det hverken ligge uden for den eller under den klistrede Start-knap.
    const reach = await page.evaluate(() => {
      const f = document.querySelector('.so-start');
      const fr = f.getBoundingClientRect();
      const bad = [];
      let count = 0;
      for (const el of f.querySelectorAll('.ph-input, .ph-av, .so-len, .so-mute, .so-home')) {
        count += 1;
        el.scrollIntoView({ block: 'center' });
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        const free = !!hit && (hit === el || el.contains(hit));
        const inside = r.top >= fr.top - 0.5 && r.bottom <= fr.bottom + 0.5 && r.left >= -0.5 && r.right <= window.innerWidth + 0.5;
        const name = `${el.className.split(' ')[0]} "${(el.textContent || el.placeholder || '').trim().slice(0, 14)}"`;
        if (!inside) bad.push(`${name} kan ikke rulles helt ind (${Math.round(r.top)}–${Math.round(r.bottom)})`);
        else if (!free) bad.push(`${name} er dækket af <${hit ? hit.tagName.toLowerCase() + '.' + String(hit.className).split(' ')[0] : 'intet'}>`);
      }
      const range = f.scrollHeight - f.clientHeight;
      f.scrollTop = f.scrollHeight;
      const b = f.querySelector('button[type=submit]').getBoundingClientRect();
      return { bad, count, range, start: [b.top, b.bottom] };
    });
    if (reach.count < 30) fail(`${tag}: fandt kun ${reach.count} valg på startskærmen`);
    for (const line of reach.bad.slice(0, 4)) fail(`${tag}: ${line}`);
    if (reach.start[0] < -0.5 || reach.start[1] > c.h + 0.5) fail(`${tag}: Start-knappen er ude af skærmen, når formularen er rullet i bund (${reach.start.map(Math.round).join('–')})`);
    if (c.full && reach.range > 1) fail(`${tag}: formularen skal rulles ${reach.range} px, selv om alt burde kunne være der`);
    if (bag.errors.length) fail(`${tag}: konsolfejl: ${bag.errors.join(' | ')}`);
    if (failures === before) ok(`${tag}: Start-knappen synlig (${fmt(m.start)})${c.links ? ', .so-mute og .so-home synlige' : ''}, alle ${reach.count} valg kan nås${reach.range > 1 ? ` (formularen ruller ${reach.range} px)` : ''}`);
    else await shot(page, `solo-${c.w}x${c.h}`);
    await ctx.close();
  }
}

// ---------------------------------------------------------------------------
// E og F. Hele visninger: liggende mobil, lave vinduer og små telefoner på højkant
// ---------------------------------------------------------------------------
/**
 * Måler den viste fase. Køres i siden.
 *  lost:    synlige tekster, knapper, felter og avatarer, som brugeren ikke kan få at se – klippet af en forfader, der
 *           ikke kan rulles (overflow: hidden klipper; kun auto/scroll kan rulles med fingeren). Der rulles ikke,
 *           rækkevidden regnes ud. Inde i svarformen og resultatkortet er pynt bevidst beskåret; dér tjekkes kun de
 *           bærende elementer (knapper, afsnit, overskrifter).
 *  overlap: tekster, avatarer og tidslinjer fra to forskellige blokke, der ligger oven i hinanden: scenens blokke
 *           indbyrdes (en blok er blevet klemt sammen, så dens indhold flyder ud over naboen) og scenen mod
 *           bjælkerne omkring den (bordkort, besked, reaktioner, solo-knap og værtens fjernbetjening). Spørgsmålet og
 *           resultatkortet har deres egen ramme og tæller som én blok.
 *  covered: svarformens tekster, der ligger inde under låseknappen eller beskeden om det låste svar.
 */
function measureScene() {
  const root = document.querySelector('.k-phone-root');
  const rr = root.getBoundingClientRect();
  const name = (e) => (e.className && typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/)[0] : e.tagName.toLowerCase());
  const label = (e) => `${name(e)} "${(e.textContent || e.placeholder || '').trim().replace(/\s+/g, ' ').slice(0, 22)}"`;
  const shown = (e) => {
    const r = e.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const cs = getComputedStyle(e);
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return false;
    return !e.closest('[aria-hidden="true"], .k-bits, .sky-layer');
  };
  // Grafik, der skal kunne ses, selv om den er pynt for en skærmlæser (aria-hidden): avatarer og tidslinjen
  const isGraphic = (e) => e.classList.contains('k-avatar') || e.classList.contains('k-timebar');
  const graphicShown = (e) => {
    const r = e.getBoundingClientRect();
    const cs = getComputedStyle(e);
    return r.width >= 1 && r.height >= 1 && cs.visibility !== 'hidden' && cs.display !== 'none' && !e.closest('.k-bits, .sky-layer');
  };
  const hasText = (e) => Array.from(e.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim());
  /** "Blæk": alt det i en blok, der skal kunne ses – elementer med egen tekst, felter, knapper, links og grafik. */
  const inkOf = (scope) => {
    const out = [];
    for (const e of [scope].concat(Array.from(scope.querySelectorAll('*')))) {
      if (isGraphic(e)) {
        if (graphicShown(e)) out.push(e);
        continue;
      }
      if (!shown(e)) continue;
      if (hasText(e) || e.tagName === 'INPUT' || e.tagName === 'BUTTON' || e.tagName === 'A') out.push(e);
    }
    return out;
  };

  const BEARING = ['BUTTON', 'A', 'INPUT', 'P', 'H1', 'H2', 'H3', 'LI', 'B', 'LABEL'];
  const lost = [];
  const seen = new Set();
  for (const e of inkOf(root)) {
    if (e.closest('.k-pa-input, .k-pm') && !BEARING.includes(e.tagName)) continue;
    const r = e.getBoundingClientRect();
    // så langt kan indholdet rulles frem: op/ned og til siderne
    let up = 0;
    let down = 0;
    let toLeft = 0;
    let toRight = 0;
    let by = null;
    for (let n = e.parentElement; n && n !== document.body && !by; n = n.parentElement) {
      const ns = getComputedStyle(n);
      if (ns.overflowY === 'auto' || ns.overflowY === 'scroll') {
        up += Math.max(0, n.scrollHeight - n.clientHeight - n.scrollTop);
        down += n.scrollTop;
      }
      if (ns.overflowX === 'auto' || ns.overflowX === 'scroll') {
        toLeft += Math.max(0, n.scrollWidth - n.clientWidth - n.scrollLeft);
        toRight += n.scrollLeft;
      }
      const clipY = ns.overflowY !== 'visible';
      const clipX = ns.overflowX !== 'visible';
      if (!clipY && !clipX) continue;
      const nr = n.getBoundingClientRect();
      const top = nr.top + n.clientTop;
      const left = nr.left + n.clientLeft;
      const bottom = top + n.clientHeight;
      const right = left + n.clientWidth;
      if (clipX && (Math.max(0, r.right - right) > toLeft + 1.5 || Math.max(0, left - r.left) > toRight + 1.5)) by = name(n) + ' (vandret)';
      else if (clipY && r.height <= n.clientHeight + 1) {
        if (Math.max(0, r.bottom - bottom) > up + 1.5 || Math.max(0, top - r.top) > down + 1.5) by = name(n);
      } else if (clipY) {
        // højere end rammen: både top og bund skal kunne rulles frem
        const topSeen = r.top - up <= bottom - 8 && r.top + down >= top - 1.5;
        const botSeen = r.bottom - up <= bottom + 1.5 && r.bottom + down >= top + 8;
        if (!topSeen || !botSeen) by = name(n);
      }
    }
    if (!by) continue;
    const key = name(e) + '|' + by;
    if (seen.has(key)) continue;
    seen.add(key);
    lost.push(`${label(e)} er klippet af ${by} (${Math.round(r.top)}–${Math.round(r.bottom)})`);
  }

  /** Det, der ses af et element: dets ramme, beskåret af alle forfædre, der klipper (rullet scene, kortets egen rulning). */
  const visible = (e) => {
    const q = e.getBoundingClientRect();
    const r = { left: q.left, top: q.top, right: q.right, bottom: q.bottom };
    for (let n = e.parentElement; n && n !== document.body; n = n.parentElement) {
      const ns = getComputedStyle(n);
      const cutY = ns.overflowY !== 'visible';
      const cutX = ns.overflowX !== 'visible';
      if (!cutY && !cutX) continue;
      const nr = n.getBoundingClientRect();
      if (cutY) {
        r.top = Math.max(r.top, nr.top);
        r.bottom = Math.min(r.bottom, nr.bottom);
      }
      if (cutX) {
        r.left = Math.max(r.left, nr.left);
        r.right = Math.min(r.right, nr.right);
      }
    }
    return r.right - r.left >= 1 && r.bottom - r.top >= 1 ? r : null;
  };

  // overlap: scenens blokke indbyrdes og mod bjælkerne omkring scenen
  const overlap = [];
  const main = root.querySelector('.ph-main');
  const scene = root.querySelector('.ph-main > .ph-scene, .so-col > .so-start, .so-col > .so-end, .ph-join');
  if (scene) {
    const whole = scene.classList.contains('ph-ask') || scene.classList.contains('ph-mine');
    let blocks;
    if (whole) blocks = [scene];
    else if (scene.classList.contains('ph-join')) blocks = [].concat(...Array.from(scene.children).map((c) => (c.classList.contains('ph-join-body') ? Array.from(c.children) : [c])));
    else blocks = Array.from(scene.children);
    blocks = blocks.filter((c) => (isGraphic(c) ? graphicShown(c) : shown(c) && getComputedStyle(c).position !== 'absolute'));
    const shell = root.querySelector('.ph');
    if (shell) for (const c of Array.from(shell.children)) if (c !== main && shown(c)) blocks.push(c);
    const inks = [];
    blocks.forEach((blk, bi) => {
      for (const e of inkOf(blk)) {
        if (e.closest('.k-stamp')) continue;
        const r = visible(e);
        if (r) inks.push({ bi, r, e });
      }
    });
    for (let i = 0; i < inks.length; i++) {
      for (let j = i + 1; j < inks.length; j++) {
        const a = inks[i];
        const b = inks[j];
        if (a.bi === b.bi) continue;
        const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (w > 4 && h > 4) overlap.push(`${label(a.e)} og ${label(b.e)} overlapper ${Math.round(w)}×${Math.round(h)} px`);
      }
    }
  }

  // svarformens tekster må ikke ligge inde under låseknappen eller beskeden om det låste svar
  // (så er svarformen flydt ud over sin plads i rammen)
  const covered = [];
  const input = root.querySelector('.ph-ask .k-pa-input');
  const foot = root.querySelector('.ph-ask .k-pa-locked, .ph-ask .k-pa-foot');
  if (input && foot && shown(foot)) {
    const fr = foot.getBoundingClientRect();
    for (const e of input.querySelectorAll('*')) {
      if (!shown(e) || !hasText(e)) continue;
      const r = e.getBoundingClientRect();
      const w = Math.min(r.right, fr.right) - Math.max(r.left, fr.left);
      const h = Math.min(r.bottom, fr.bottom) - Math.max(r.top, fr.top);
      if (w > 4 && h > 4) covered.push(`${label(e)} ligger ${Math.round(h)} px inde under ${name(foot)}`);
    }
  }

  const box = (sel) => {
    const e = root.querySelector(sel);
    if (!e || !shown(e)) return null;
    const r = e.getBoundingClientRect();
    return { l: r.left, t: r.top, r: r.right, b: r.bottom };
  };
  const scroller = main || root.querySelector('.so-start, .so-end') || root.querySelector('.ph-join-body');
  const pa = root.querySelector('.ph-ask .k-pa');
  const shellEl = root.querySelector('.ph');
  const more = root.querySelector('.m-pairs-hint-more');
  return {
    vw: innerWidth,
    vh: innerHeight,
    rootW: rr.width,
    rootH: rr.height,
    scene: scene ? scene.className : '',
    lost,
    overlap,
    covered,
    scroll: scroller ? scroller.scrollHeight - scroller.clientHeight : 0,
    // kan scenen rulles med fingeren? (ellers er alt, der rager ud over pladsen, væk)
    canScroll: scroller ? ['auto', 'scroll'].includes(getComputedStyle(scroller).overflowY) : false,
    // spørgsmålets ramme i rem – svarformerne skal have en højde, de kan betjenes i
    askRem: pa ? pa.clientHeight / (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) : 0,
    room: shellEl ? (shellEl.classList.contains('is-tiny') ? 'tiny' : shellEl.classList.contains('is-low') ? 'low' : '') : '',
    card: box('.ph > .ph-card'),
    host: box('.ph > .ph-host'),
    hostLen: box('.ph-host > .ph-host-len'),
    hostGo: box('.ph-host > .k-btn'),
    notice: Array.from(root.querySelectorAll('.ph-notice-actions > .k-btn')).map((b) => Math.round(b.getBoundingClientRect().top)),
    pairsMore: !!more && getComputedStyle(more).display !== 'none',
  };
}

/** Kører opgaverne samtidig, højst n ad gangen, og giver resultaterne i opgavernes rækkefølge. */
async function inPool(jobs, n) {
  const res = new Array(jobs.length);
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const i = next++;
      res[i] = await jobs[i]();
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, jobs.length)) }, worker));
  return res;
}
const JOBS = Number(process.env.JOBS) || 3;

/**
 * Åbner hver visning i én skærmstørrelse, måler den og lader check() dømme. Linjerne samles og skrives, når
 * størrelsen er færdig (størrelserne måles samtidig, så de må ikke skrive oven i hinanden).
 *   list   [['spil' | 'solo', 'fase&param=…'], …]
 *   check  (m, ph, bad) => void   – kalder bad(tekst) for hver fejl i visningen
 */
async function sizeRun(browser, sz, list, check, summary) {
  const lines = [];
  let bad = 0;
  const ctx = await browser.newContext({ viewport: { width: sz.w, height: sz.h }, deviceScaleFactor: 1, hasTouch: true, isMobile: sz.w < 1000 });
  const page = await ctx.newPage();
  const bag = { errors: [], locks: [] };
  watch(page, bag);
  for (const [side, ph] of list) {
    const tag = `${side} ${ph.replace(/&/g, ' ')} ${sz.w}x${sz.h}`;
    const mark = bad;
    const fl = (msg) => {
      bad += 1;
      failures += 1;
      lines.push(`  ✗ ${tag}: ${msg}`);
    };
    try {
      await page.goto(`${BASE}/${side}.html?demo=${ph}&freeze=1`);
      await page.waitForSelector('.k-phone-root .ph-scene, .k-phone-root .so-start, .k-phone-root .ph-join');
      // Banneret ved udfald kommer først efter godt et sekund og glider ind: vent, til det ligger stille
      if (/status=(offline|retrying)/.test(ph)) await page.waitForSelector('.k-phone-root .ph-banner');
      await page.waitForTimeout(1100);
      const m = await page.evaluate(measureScene);
      if (sz.column) {
        if (m.rootW > m.vw + 1 || m.rootH > m.vh + 1) fl(`kolonnen er større end vinduet (${Math.round(m.rootW)}x${Math.round(m.rootH)})`);
      } else if (m.rootW < m.vw - 1 || m.rootH < m.vh - 1) fl(`visningen bruger ikke hele skærmen (${Math.round(m.rootW)}x${Math.round(m.rootH)})`);
      for (const line of m.lost.slice(0, 3)) fl(line);
      for (const line of m.overlap.slice(0, 3)) fl(line);
      for (const line of m.covered.slice(0, 3)) fl(line);
      if (m.scroll > 1 && !m.canScroll) fl(`scenen er ${m.scroll} px højere end sin plads og kan ikke rulles`);
      if (process.env.SCROLLS && m.scroll > 1) lines.push(`    rul ${tag}: ${m.scroll} px${m.room ? ` (${m.room})` : ''}`);
      check(m, ph, fl);
    } catch (e) {
      fl(`kunne ikke måles: ${String(e.message || e).split('\n')[0]}`);
    }
    if (bad !== mark) await shot(page, `view-${side}-${ph.replace(/\W+/g, '-')}-${sz.w}x${sz.h}`);
  }
  if (bag.errors.length) {
    bad += 1;
    failures += 1;
    lines.push(`  ✗ ${sz.w}x${sz.h}: konsolfejl: ${bag.errors.slice(0, 3).join(' | ')}`);
  }
  if (!bad) lines.push(`  ✓ ${sz.w}x${sz.h}: ${list.length} visninger ${summary}`);
  await ctx.close();
  console.log(lines.join('\n'));
}

async function sectionE(browser) {
  console.log('E. Liggende mobil og lave, brede vinduer');
  const spil = ['join', 'join&err=1', 'lobby', 'ready', 'intro', 'vote', 'voted', 'decided', 'round', 'ask&type=mc', 'ask&type=map', 'locked', 'look',
    'mine&type=mc', 'scores', 'scores&rank=1', 'wager', 'wager&answered=1', 'awards', 'awards&rank=1', 'podium', 'podium&rank=1',
    'pause', 'pause&length=alt', 'lobby&removed=1', 'lobby&status=gone', 'lobby&status=offline'];
  const host = ['lobby&host=1', 'pause&length=alt&host=1', 'intro&host=1', 'vote&host=1', 'round&host=1', 'ask&type=mc&host=1', 'ask&type=order&host=1', 'ask&type=pairs&host=1',
    'look&host=1', 'scores&host=1', 'wager&host=1', 'awards&host=1', 'podium&host=1'];
  const solo = ['start', 'intro', 'vote', 'round', 'ask&type=mc', 'ask&type=map', 'ask&type=letters', 'mine&type=mc', 'scores', 'wager', 'end', 'end&record=0'];
  // Alle ni svarformer, åbne og låste, med og uden værtens fjernbetjening (de, der ikke allerede står i listerne ovenfor).
  const forms = [].concat(
    TYPES.filter((t) => t !== 'mc' && t !== 'map').map((t) => `ask&type=${t}`),
    TYPES.map((t) => `locked&type=${t}`),
    TYPES.filter((t) => t !== 'mc' && t !== 'order' && t !== 'pairs').map((t) => `ask&type=${t}&host=1`),
    TYPES.map((t) => `locked&type=${t}&host=1`),
  );
  // noScroll: på den almindelige liggende mobil og i det lave, brede vindue skal alt kunne ses uden at rulle – også hos
  //           værten (resultatkortet har sin egen rulning).
  // forms:    alle ni svarformer, åbne og låste.
  // narrow:   smalt, lavt vindue – tæller som "liggende", men har kun plads til én kolonne, så her må der rulles.
  const sizes = [
    { w: 844, h: 390, noScroll: true, forms: true },
    { w: 740, h: 304, forms: true },
    { w: 568, h: 320, forms: true },
    { w: 1280, h: 500, noScroll: true },
    { w: 400, h: 320, narrow: true },
    { w: 360, h: 330, narrow: true },
  ];
  await inPool(sizes.map((sz) => () => {
    const list = [].concat(spil.map((x) => ['spil', x]), host.map((x) => ['spil', x]), sz.forms ? forms.map((x) => ['spil', x]) : [], solo.map((x) => ['solo', x]));
    const check = (m, ph, bad) => {
      const isHost = ph.includes('host=1');
      if (sz.noScroll && !ph.startsWith('mine') && m.scroll > 1) bad(`scenen skal rulles ${m.scroll} px, selv om der burde være plads`);
      if (m.askRem && m.askRem < 17.4) bad(`spørgsmålets ramme er kun ${m.askRem.toFixed(1)} rem høj – for lav til svarformerne`);
      if (m.room) bad(`skallen har sat is-${m.room}, men den liggende mobil har sit eget layout`);
      if (!sz.narrow) {
        // Værtens fjernbetjening deler række med bordkortet (ellers tager den højden fra scenen) …
        if (isHost && !ph.startsWith('lobby')) {
          if (!m.host || !m.card) bad('værtens fjernbetjening eller bordkortet mangler');
          else if (m.host.t >= m.card.b - 1 || m.host.l < m.card.r - 1) bad(`værtens fjernbetjening deler ikke række med bordkortet (bjælke ${Math.round(m.host.l)},${Math.round(m.host.t)} – kort til ${Math.round(m.card.r)},${Math.round(m.card.b)})`);
        }
        // … og i lobbyen står længdevalget og Start side om side
        if (isHost && ph.startsWith('lobby') && m.hostLen && m.hostGo && m.hostGo.l < m.hostLen.r - 1) bad('længdevalget og Start står ikke side om side i værtens lobby');
        // beskedernes to knapper side om side
        if (m.notice.length >= 2 && Math.abs(m.notice[0] - m.notice[1]) > 2) bad(`beskedens knapper står ikke side om side (top ${m.notice.join(' og ')})`);
      }
      // meget lav skærm: par-vinket på én linje, så brikkerne får højden
      if (sz.h <= 340 && ph.includes('type=pairs') && m.pairsMore) bad('par-vinket viser sin lange udgave og tager en linje fra brikkerne');
    };
    const what = `(mobil, vært og solo${sz.forms ? ', alle svarformer åbne og låste' : ''}) – hele skærmen i brug, intet klippet, ingen overlap${sz.noScroll ? ', ingen rulning' : ''}`;
    return sizeRun(browser, sz, list, check, what);
  }), JOBS);
}

/**
 * Skallens måling følger indholdet og ikke en bestemt skærm: vokser scenen, efter at den er tegnet, strammer skallen
 * (.is-low, så .is-tiny), og kan scenen stadig ikke være der, kan den rulles. Ændrer pladsen sig, begynder scenen
 * forfra i fuld udgave.
 */
async function fitFollowsContent(browser) {
  const tag = 'spil lobby 390x664';
  const ctx = await browser.newContext({ viewport: { width: 390, height: 664 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const bag = { errors: [], locks: [] };
  watch(page, bag);
  const before = failures;
  const level = () => page.$eval('.k-phone-root .ph', (el) => (el.classList.contains('is-tiny') ? 'tiny' : el.classList.contains('is-low') ? 'low' : ''));
  const named = (x) => `"${x || 'fuld udgave'}"`;
  try {
    await page.goto(`${BASE}/spil.html?demo=lobby&freeze=1`);
    await page.waitForSelector('.k-phone-root .ph-scene');
    await page.waitForTimeout(700);
    const first = await level();
    if (first !== '') fail(`${tag}: lobbyen kan være der i fuld udgave, men skallen har strammet den (${named(first)})`);
    // En blok på 70 % af skærmens højde lægges ind i scenen, uden at appen selv tegner om
    await page.evaluate(() => {
      const el = document.createElement('div');
      el.id = 'fit-probe';
      el.style.cssText = 'flex: 0 0 auto; height: 70vh;';
      document.querySelector('.k-phone-root .ph-scene').appendChild(el);
    });
    await page.waitForTimeout(400);
    const grown = await level();
    if (grown !== 'tiny') fail(`${tag}: scenen voksede ud over sin plads, men skallen strammede ikke helt (${named(grown)})`);
    const missing = await page.evaluate(() => {
      const main = document.querySelector('.k-phone-root .ph-main');
      main.scrollTop = main.scrollHeight;
      return Math.round(document.getElementById('fit-probe').getBoundingClientRect().bottom - main.getBoundingClientRect().bottom);
    });
    if (missing > 1) fail(`${tag}: bunden af den voksede scene kan ikke rulles frem (mangler ${missing} px)`);
    await page.evaluate(() => document.getElementById('fit-probe').remove());
    await page.setViewportSize({ width: 390, height: 700 });
    await page.waitForTimeout(500);
    const again = await level();
    if (again !== '') fail(`${tag}: pladsen ændrede sig, men scenen begyndte ikke forfra i fuld udgave (${named(again)})`);
  } catch (e) {
    fail(`${tag}: kunne ikke måles: ${String(e.message || e).split('\n')[0]}`);
  }
  if (bag.errors.length) fail(`${tag}: konsolfejl: ${bag.errors.slice(0, 3).join(' | ')}`);
  if (failures === before) ok('390x664: en scene, der vokser, bliver strammet og kan rulles – og ny plads giver fuld udgave igen');
  else await shot(page, 'fit-follows-content');
  await ctx.close();
}

async function sectionF(browser) {
  console.log('F. Små telefoner på højkant – også som vært');
  const spil = ['lobby', 'ready', 'intro', 'vote', 'voted', 'decided', 'round', 'ask&type=mc', 'locked', 'look', 'mine&type=mc', 'scores', 'scores&rank=1',
    'wager', 'wager&answered=1', 'awards', 'awards&rank=1', 'podium', 'podium&rank=1', 'podium&rank=5', 'pause', 'pause&length=alt', 'lobby&removed=1', 'lobby&status=gone', 'lobby&status=offline'];
  const host = ['lobby&host=1', 'pause&length=alt&host=1', 'intro&host=1', 'vote&host=1', 'round&host=1', 'ask&type=mc&host=1', 'look&host=1', 'scores&host=1', 'scores&rank=1&host=1',
    'wager&host=1', 'awards&host=1', 'podium&host=1', 'podium&rank=1&host=1'];
  const solo = ['intro', 'vote', 'round', 'ask&type=mc', 'mine&type=mc', 'scores', 'wager', 'end', 'end&record=0'];
  // fit:   her skal hver scene kunne være der uden at rulle – også hos værten, hvor fjernbetjeningen tager sin del.
  // level: det trin, skallen skal have valgt for udvalgte visninger. '' er den fulde udgave: gæstens scener må ikke
  //        strammes uden grund. Podiet hos værten kan ikke være der i fuld udgave – står det ustrammet, er
  //        målingen ikke i brug. Og der strammes ét trin ad gangen: det, der kan være der som "low", må ikke ende som "tiny".
  const tight = ['low', 'tiny'];
  const sizes = [
    { w: 390, h: 664, fit: true, level: { lobby: [''], scores: [''], podium: [''], 'podium&host=1': tight }, what: 'iPhone 12–16 i Safari' },
    { w: 375, h: 548, fit: true, level: { lobby: [''], 'vote&host=1': ['low'], 'wager&host=1': ['low'], 'podium&host=1': tight }, what: 'iPhone SE i Safari' },
    { w: 320, h: 480, what: 'helt lille telefon – her må scenen rulle' },
    { w: 1000, h: 521, column: true, what: 'den laveste kolonne på en bærbar – her må scenen rulle' },
  ];
  const named = (x) => `"${x || 'fuld udgave'}"`;
  await inPool(sizes.map((sz) => () => {
    const list = [].concat(spil.map((x) => ['spil', x]), host.map((x) => ['spil', x]), solo.map((x) => ['solo', x]));
    const check = (m, ph, bad) => {
      if (sz.fit && m.scroll > 1) bad(`scenen skal rulles ${m.scroll} px, selv om den burde kunne være der`);
      const expected = sz.level && sz.level[ph];
      if (expected && !expected.includes(m.room)) bad(`skallen har valgt ${named(m.room)}, forventede ${expected.map(named).join(' eller ')}`);
    };
    return sizeRun(browser, sz, list, check, `(${sz.what}) – intet klippet, ingen overlap${sz.fit ? ', ingen rulning' : ''}`);
  }), JOBS);
  await fitFollowsContent(browser);
}

const ALL = { A: sectionA, B: sectionB, C: sectionC, D: sectionD, E: sectionE, F: sectionF };
const unknown = SECTIONS.filter((x) => !ALL[x]);
if (unknown.length) {
  console.error(`Ukendt afsnit i SECTIONS: ${unknown.join(', ')} (vælg blandt ${Object.keys(ALL).join(', ')})`);
  process.exit(2);
}

const browser = await chromium.launch();
try {
  console.log(`Lave skærme – mod ${BASE}`);
  for (const key of Object.keys(ALL)) if (want(key)) await ALL[key](browser);
} finally {
  await browser.close();
}
if (failures) {
  console.log(`\n${failures} fejl`);
  process.exit(1);
}
console.log('\nAlt i orden.');
