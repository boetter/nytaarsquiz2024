#!/usr/bin/env node
// ============================================================================
// Et spil med alle spørgsmål sættes på pause, alt lukkes, og serveren glemmer rummet.
// Dagen efter fortsætter det samme spil: samme kode, samme spillere, samme point.
//
//   A  Pause midt i et spørgsmål → facit → pausescenen; skærm og mobiler lukkes
//   B  Mobilen er først på: "Spillet er på pause". Skærmen genåbner rummet med samme kode
//   C  Den samme mobil og en ny mobil med samme navn får deres point igen
//   D  "Nyt spil" sletter ikke spillet på pause; det kan hentes frem fra listen
//
// Starter sin egen udviklingsserver, fordi den skal kunne dø undervejs (BASE_URL bruges ikke).
// ============================================================================

import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { QUESTIONS } from '../../site/js/game/bank.js';
import { fakeValue } from '../../site/js/mechanics/stub.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DAY = 24 * 3600 * 1000;
const errors = [];
let checks = 0;
const check = (ok, what) => {
  checks += 1;
  console.log((ok ? '  ✓ ' : '  ✗ ') + what);
  if (!ok) errors.push(what);
};

const port = await new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => {
    const p = s.address().port;
    s.close(() => resolve(p));
  });
});
const BASE = `http://localhost:${port}`;
let server = null;
async function startServer() {
  server = spawn(process.execPath, ['tools/dev-server.mjs', '--port', String(port), '--quiet'], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 60; i += 1) {
    if (await fetch(BASE + '/api/ping').then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('serveren startede ikke');
}
const stopServer = () => new Promise((resolve) => {
  if (!server) return resolve();
  server.once('exit', resolve);
  server.kill();
  server = null;
});

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const watch = (page, who) => page.on('pageerror', (e) => errors.push(`${who}: ${e.message}`));
const tvCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
const phone = () => browser.newContext({ viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true });
const state = async (code) => (await (await fetch(`${BASE}/api/rooms/${code}`)).json()).state;
const until = async (fn, what, ms = 20000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('nåede ikke: ' + what);
    await new Promise((r) => setTimeout(r, 150));
  }
};
const scores = (st) => Object.fromEntries(st.players.map((p) => [p.name.toLowerCase(), p.score]).sort());
async function openTv() {
  const page = await tvCtx.newPage();
  watch(page, 'tv');
  await page.goto(BASE + '/tv');
  return page;
}
async function joinAs(ctx, code, name) {
  const page = await ctx.newPage();
  watch(page, name);
  await page.goto(`${BASE}/spil?k=${code}`);
  await page.locator('input[autocomplete=nickname]').fill(name);
  await page.locator('button[role=radio]').nth(name.length).tap();
  await page.locator('button[type=submit]').tap();
  await page.waitForSelector('.ph-card-name', { timeout: 10000 });
  return page;
}

try {
  await startServer();
  console.log('A  Pause midt i et spørgsmål');
  let tv = await openTv();
  await tv.waitForSelector('.tv-tile');
  const code = (await tv.locator('.tv-tile').allTextContents()).map((t) => t.trim()[0]).join('');
  const alfredCtx = await phone();
  let alfred = await joinAs(alfredCtx, code, 'Alfred');
  const hugoCtx = await phone();
  await joinAs(hugoCtx, code, 'Hugo');
  await tv.waitForFunction(() => document.querySelectorAll('.tv-place').length === 2);
  await tv.locator('.tv-len', { hasText: 'Det hele' }).click();
  check((await tv.locator('.tv-len.is-on').innerText()).includes(`${QUESTIONS.length} spørgsmål`), `længden "Det hele" viser ${QUESTIONS.length} spørgsmål`);
  await tv.locator('.tv-start-btn').click();

  // Svar rigtigt for begge gennem deres egne identiteter, så der er point at gemme.
  const ident = async (page) => page.evaluate((c) => JSON.parse(localStorage.getItem('nq26.player'))[c], code);
  const ids = [await ident(alfred), await ident(hugoCtx.pages()[0])];
  let lastStep = -1;
  const answered = async (count) => {
    let n = 0;
    await until(async () => {
      const st = await state(code);
      if (st.phase === 'ask' && st.ask.step !== lastStep) {
        const q = QUESTIONS.find((x) => x.id === st.ask.id);
        lastStep = st.ask.step;
        for (const id of ids) {
          await fetch(`${BASE}/api/rooms/${code}/in`, { method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ pid: id.pid, secret: id.secret, n: Date.now() + 1000, in: { ans: { step: st.ask.step, value: fakeValue(q.type, q, () => 0.5, 1), t: 3000 } } }) });
        }
        n += 1;
      } else if (['intro', 'vote', 'round', 'reveal'].includes(st.phase) && n < count) await tv.keyboard.press('Space');
      return n >= count;
    }, `${count} spørgsmål`, 60000);
  };
  await answered(2);
  await tv.keyboard.press('p');
  check(await tv.locator('.tv-waithint', { hasText: 'Pausen begynder efter facit' }).waitFor({ timeout: 3000 }).then(() => true, () => false), 'P under et spørgsmål: pausen er bestilt');
  await until(async () => (await state(code)).phase === 'reveal', 'facit', 60000);
  await until(async () => (await state(code)).phase === 'pause', 'pausen', 30000);
  await tv.waitForSelector('.tv-pause');
  const before = await state(code);
  check(before.pause.done === 2 && before.pause.of === QUESTIONS.length, `2 af ${QUESTIONS.length} er spillet`);
  check(Object.values(scores(before)).every((x) => x > 0), 'begge har point: ' + JSON.stringify(scores(before)));
  check((await tv.locator('.tv-pause-note').innerText()).startsWith('Spillet er gemt'), 'skærmen siger, at spillet er gemt');
  await alfred.waitForSelector('.ph--pause .ph-pause-score', { timeout: 10000 });
  check(true, 'mobilen viser pausen');

  // Alt lukkes. Mere end et døgn går (spillerne har været væk længe), og serveren glemmer alt.
  await tv.close();
  await alfred.close();
  await hugoCtx.close();
  await stopServer();
  await startServer();
  check((await fetch(`${BASE}/api/rooms/${code}`)).status === 404, 'serveren har glemt rummet');
  const back = await tvCtx.newPage();
  await back.goto(BASE + '/');
  await back.evaluate((ms) => {
    const s = JSON.parse(localStorage.getItem('nq26.host'));
    s.at -= ms;
    Object.values(s.snap.players).forEach((p) => { p.seenAt -= ms; });
    localStorage.setItem('nq26.host', JSON.stringify(s));
  }, 3 * DAY);
  await back.close();

  console.log('B  Tre dage senere');
  alfred = await alfredCtx.newPage();
  watch(alfred, 'Alfred');
  await alfred.goto(`${BASE}/spil?k=${code}`);
  await alfred.getByRole('heading', { name: 'Spillet er på pause' }).waitFor({ timeout: 15000 });
  check(true, 'mobilen, der er først på, får at vide, at spillet er på pause');
  tv = await openTv();
  await tv.waitForSelector('.tv-boot-title');
  const card = (await tv.locator('.tv-boot-card').innerText()).replace(/\s+/g, ' ');
  check(card.includes(code) && card.includes(`2 af ${QUESTIONS.length} spørgsmål`) && card.includes('for 3 dage siden') && card.includes('Alfred'), 'kortet viser spillet: ' + card.slice(0, 150));
  await tv.getByRole('button', { name: 'Fortsæt' }).click();
  await tv.waitForSelector('.tv-pause');
  check((await tv.locator('.tv-tile').allTextContents()).map((t) => t.trim()[0]).join('') === code, 'samme rumkode');
  check((await tv.locator('.tv-prow.is-away').count()) === 2, 'begge spillere står der og ventes på');

  console.log('C  Mobilerne kommer tilbage');
  await alfred.getByRole('button', { name: 'Prøv igen' }).tap();
  await alfred.waitForSelector('.ph--pause .ph-pause-score', { timeout: 15000 });
  const newCtx = await phone();
  const hugo = await joinAs(newCtx, code, 'hugo');
  await hugo.waitForSelector('.ph--pause .ph-pause-score', { timeout: 15000 });
  await until(async () => {
    const st = await state(code);
    return st && st.players.length === 2 && st.players.every((p) => !p.away);
  }, 'to vågne spillere');
  check(JSON.stringify(scores(await state(code))) === JSON.stringify(scores(before)), 'pointene er de samme');
  await tv.locator('.tv-start-btn').click();
  await tv.waitForFunction(() => !document.querySelector('.tv-scene.is-current .tv-pause'));
  const on = await until(async () => {
    const st = await state(code);
    return st.phase !== 'pause' && st;
  }, 'spillet kører');
  check(on.round.no === before.round.no && on.step > before.step, `spillet fortsætter i ${on.phase}, runde ${on.round.no}`);
  await hugo.waitForSelector('.ph:not(.ph--pause)', { timeout: 10000 });

  console.log('D  Et andet spil imellem');
  await tv.keyboard.press('p');
  await until(async () => (await state(code)).phase === 'pause', 'pause igen', 60000);
  await tv.close();
  tv = await openTv();
  await tv.getByRole('button', { name: 'Nyt spil' }).click();
  await tv.waitForSelector('.tv-lobby:not(.tv-pause) .tv-tile');
  check((await tv.locator('.tv-tile').allTextContents()).map((t) => t.trim()[0]).join('') !== code, 'nyt spil i et nyt rum');
  await tv.close();
  tv = await openTv();
  await tv.waitForSelector('.tv-boot-list');
  const row = tv.locator('.tv-boot-list li', { hasText: code });
  check((await row.count()) === 1, 'spillet på pause står på listen');
  await row.getByRole('button', { name: 'Fortsæt' }).click();
  await tv.waitForSelector('.tv-pause');
  const again = await until(async () => {
    const st = await state(code);
    return st.phase === 'pause' && st;
  }, 'spillet er hentet frem');
  check(Object.keys(scores(again)).join() === 'alfred,hugo', 'med de samme to spillere');
} catch (e) {
  errors.push(String(e && e.message));
  console.log('  ✗ ' + (e && e.stack));
} finally {
  await browser.close();
  await stopServer();
}
console.log(errors.length ? `\n${errors.length} fejl:\n- ${errors.join('\n- ')}` : `\nOK – ${checks} tjek`);
process.exit(errors.length ? 1 : 0);
