// En temarunde, deling og genoptagelse, derefter et gruppespil med egen længde.
// Kør med node tests/e2e/run.mjs solo-theme
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { CATEGORY_GROUPS, CATEGORY_BY_ID } from '../../site/data/categories.js';
import { questionById } from '../../site/js/game/bank.js';
import { STORE } from '../../site/js/game/protocol.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const base = (process.env.BASE_URL || 'http://localhost:8116').replace(/\/$/, '');
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 548 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  page.setDefaultTimeout(7500);
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.addInitScript(() => {
    // Test det genererede link uden at sende noget til andre.
    Object.defineProperty(navigator, 'share', { value: async (data) => { window.shared = data; } });
  });
  const saved = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), STORE.SOLO);
  const start = () => page.locator('.so-start button[type=submit]').tap();
  const next = async (scene) => {
    const btn = page.locator('.ph--' + scene + ' .ph-next button');
    await btn.waitFor();
    await page.clock.fastForward(500); // forbi dobbelttryk-værnet
    await btn.tap();
  };
  const theme = page.getByRole('combobox', { name: 'Kategorier' });
  const shot = async (file) => {
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/solo-' + file + '.png' });
  };
  await page.clock.install();
  await page.goto(base + '/solo?tema=marvel');
  assert.equal(await theme.inputValue(), 'marvel');
  assert.equal(await page.locator('.so-len').count(), 0);
  assert.match(await page.locator('.so-short').innerText(), /5 spørgsmål/);
  await start();
  await next('intro');
  await page.waitForSelector('.ph--round');
  const original = (await saved()).current.snap;
  assert.equal(original.roundCat, 'marvel');
  assert.equal(original.roundIds.length, 5);
  assert.equal(questionById(original.finalId).cat, 'marvel');

  // Direkte link til et andet emne har prioritet. Blot at åbne det sletter intet.
  await page.goto(base + '/solo?tema=album');
  assert.equal(await theme.inputValue(), 'album');
  assert.equal((await saved()).current.snap.roundCat, 'marvel');
  await shot('tema');
  await theme.selectOption('kids');
  assert.equal(await page.locator('.so-len').count(), 4);
  await shot('gruppe');
  for (const [width, height] of [[390, 844], [1440, 900], [568, 320], [375, 548]]) {
    await page.setViewportSize({ width, height });
    for (const id of ['kids', 'album']) {
      await theme.selectOption(id);
      await page.evaluate(() => document.fonts.ready);
      const scroll = await page.locator('.so-start').evaluate((f) => f.scrollHeight - f.clientHeight);
      assert.ok(scroll <= 1, `${id} ved ${width} × ${height} ruller ${scroll}px`);
      await shot(id + '-' + width);
    }
  }
  await start();
  await next('intro');
  await page.waitForSelector('.ph--round');
  await page.reload();
  await page.waitForSelector('.ph--round');
  assert.equal((await saved()).current.snap.roundCat, 'album');
  await next('round');
  for (let i = 0; i < 5; i++) {
    await page.waitForSelector('.ph--ask');
    await page.clock.fastForward(90000); // lad tiden løbe ud
    await next('reveal');
  }
  await next('scores');
  await page.getByText('Alt ind', { exact: true }).tap();
  await page.getByRole('button', { name: 'Lås indsatsen' }).tap();
  await page.waitForSelector('.ph--ask');
  const final = questionById((await saved()).current.snap.ask.id);
  assert.equal(final.cat, 'album');
  await page.locator('.m-mc-in').getByText(final.options[final.answer], { exact: true }).tap();
  await next('reveal');
  await page.waitForSelector('.so-end');
  const { records } = await saved();
  assert.equal(records.album.of, 6);
  assert.equal(records.album.right, 1);
  assert.deepEqual(Object.keys(records), ['album']);
  await shot('slut');
  await page.getByRole('button', { name: 'Del resultat' }).tap();
  const shared = await page.evaluate(() => window.shared);
  assert.equal(shared.url, base + '/solo?tema=album');
  assert.ok(shared.text.includes(CATEGORY_BY_ID.album.name));

  await page.getByRole('button', { name: 'Spil igen' }).tap();
  assert.equal(await theme.inputValue(), 'album');
  assert.match(await page.locator('.so-short').innerText(), /Rekord/);
  await theme.selectOption('parents');
  await page.getByText('Maraton').tap();
  await start();
  await next('intro');
  await page.reload();
  await page.waitForSelector('.ph--vote');
  const snap = (await saved()).current.snap;
  assert.equal(snap.roundsOf, 8);
  assert.deepEqual(snap.settings.cats, CATEGORY_GROUPS.find((g) => g.id === 'parents').cats);
  assert.ok(snap.vote.options.every((cat) => snap.settings.cats.includes(cat)));
  assert.ok(snap.settings.cats.includes(questionById(snap.finalId).cat));
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
