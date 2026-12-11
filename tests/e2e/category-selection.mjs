// Forsidens kategorier og en temarunde på storskærmen uden tilsluttede mobiler.
// Kør med node tests/e2e/run.mjs category-selection
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { CATEGORIES, CATEGORY_GROUPS, CATEGORY_BY_ID } from '../../site/data/categories.js';
import { questionById } from '../../site/js/game/bank.js';
import { STORE } from '../../site/js/game/protocol.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const base = (process.env.BASE_URL || 'http://localhost:8116').replace(/\/$/, '');
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const button = (scope, name) => page.locator(scope).getByRole('button', { name, exact: true });
  const names = (ids) => ids.map((id) => CATEGORY_BY_ID[id].name);
  const preset = (name) => button('.tv-presets', name).click();
  const chosen = () => page.locator('.tv-catopt[aria-pressed=true] .tv-catopt-name').allTextContents();
  const close = () => button('.tv-dlg', 'Færdig').click();

  await page.goto(base + '/');
  await page.waitForSelector('#ln-cats');
  for (const group of CATEGORY_GROUPS) {
    const filter = button('#ln-filters', group.name);
    await filter.click();
    assert.equal(await filter.getAttribute('aria-pressed'), 'true');
    assert.deepEqual(await page.locator('.ln-cat-name:visible').allTextContents(), names(group.cats));
    for (const id of group.cats) {
      const { name } = CATEGORY_BY_ID[id];
      await button('#ln-cat-list', name).click();
      const dialog = page.getByRole('dialog', { name, exact: true });
      await dialog.waitFor();
      assert.equal(await dialog.locator('#ln-theme-tv').getAttribute('href'), '/tv?tema=' + id);
      assert.equal(await dialog.locator('#ln-theme-solo').getAttribute('href'), '/solo?tema=' + id);
      await dialog.getByRole('button', { name: 'Luk' }).click();
    }
  }
  await button('#ln-filters', 'Alle').click();
  assert.equal(await page.locator('.ln-cat-name:visible').count(), CATEGORIES.length);
  await button('#ln-cat-list', 'Fortnite').click();
  await page.locator('#ln-theme-tv').click();
  await page.waitForSelector('.tv-ticket-qr svg');
  assert.match(await page.locator('.tv-theme').innerText(), /Fortnite/);
  assert.equal(await page.locator('.tv-len').count(), 0);

  // Vælg et langt spil. To kategorier kan kun fylde Kvik og Klassisk.
  await page.locator('.tv-catsbtn').focus();
  await page.keyboard.press('Enter');
  await page.locator('.tv-dlg-x:focus').waitFor();
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.locator('.tv-dlg-actions button:focus').innerText(), 'Færdig');
  assert.deepEqual(await chosen(), ['Fortnite']);
  await preset('Alle');
  assert.equal((await chosen()).length, CATEGORIES.length);
  for (const group of CATEGORY_GROUPS) {
    await preset(group.name);
    assert.deepEqual(await chosen(), names(group.cats));
  }
  await preset('For børn');
  await close();
  await page.getByRole('radio', { name: /Maraton/ }).click();
  await page.locator('.tv-catsbtn').click();
  await button('.tv-catgrid', 'Fortnite').click();
  await button('.tv-catgrid', 'My Hero Academia').click();
  await close();
  assert.deepEqual(await page.locator('.tv-len:disabled .tv-len-name').allTextContents(), ['Stor', 'Maraton']);
  assert.equal(await page.locator('.tv-len[aria-checked=true] .tv-len-name').innerText(), 'Klassisk');

  // Skift fra blandet spil til ét emne, og vælg derefter en anden temarunde.
  await page.locator('.tv-catsbtn').click();
  await preset('Ét emne');
  assert.deepEqual(await chosen(), ['Marvel']);
  await button('.tv-catgrid', 'Popkryds').click();
  assert.deepEqual(await chosen(), ['Popkryds']);
  await close();
  assert.match(await page.locator('.tv-theme').innerText(), /Popkryds/);
  await page.locator('.tv-start-btn').click();
  await page.waitForSelector('.tv-scene.is-current .tv-intro');
  await page.waitForTimeout(650); // værten har et halvt sekunds dobbelttryk-værn
  await page.keyboard.press('Space');
  await page.waitForSelector('.tv-scene.is-current .tv-round, .tv-scene.is-current .tv-vote');
  assert.equal(await page.locator('.tv-vote').count(), 0);
  assert.equal(await page.locator('.tv-round-name').innerText(), 'Popkryds');
  const snap = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).snap, STORE.HOST);
  assert.equal(snap.roundsOf, 1);
  assert.equal(snap.roundIds.length, 5);
  const ids = [...snap.roundIds, snap.finalId];
  assert.equal(new Set(ids).size, 6);
  assert.ok(ids.every((id) => questionById(id).cat === 'popkryds'));
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
