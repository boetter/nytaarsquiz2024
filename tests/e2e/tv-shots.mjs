#!/usr/bin/env node
// ============================================================================
// Skærmbilleder af storskærmens scener i demo-tilstand (intet net) + tjek for konsolfejl.
//
//   node tests/e2e/tv-shots.mjs [--base http://localhost:8121] [--out <mappe>] [--only reveal] [--quick]
//
// Serveren er --base, ellers BASE_URL (som resten af tests/e2e), ellers port 8121. Billederne
// lægges i tests/e2e/out/tv-shots (ikke i git), medmindre --out peger et andet sted hen.
// Starter selv tools/dev-server.mjs på porten i --base, hvis der ikke svarer noget.
// Exit-kode 1, hvis en side logger fejl/advarsler eller en scene ikke kan vises.
// ============================================================================
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const args = process.argv.slice(2);
const opt = (name, d) => {
  const i = args.indexOf(name);
  return i === -1 ? d : args[i + 1];
};
const BASE = opt('--base', process.env.BASE_URL || 'http://localhost:8121').replace(/\/$/, '');
const OUT = opt('--out', path.join(ROOT, 'tests', 'e2e', 'out', 'tv-shots'));
const ONLY = opt('--only', '');
const QUICK = args.includes('--quick');
fs.mkdirSync(OUT, { recursive: true });

// [navn, query, ventetid i ms (realtid efter indlæsning), størrelser]
const BIG = [[1920, 1080], [1280, 720]];
const FULL = [[1920, 1080]];
const SHOTS = [
  ['lobby-8', 'demo=lobby&players=8&freeze=1', 1800, BIG],
  ['lobby-0', 'demo=lobby&players=0&freeze=1', 1500, FULL],
  ['lobby-1', 'demo=lobby&players=1&freeze=1', 1500, FULL],
  ['lobby-30', 'demo=lobby&players=30&freeze=1', 2600, BIG],
  ['intro-8', 'demo=intro&players=8&offset=6000&freeze=1', 1400, BIG],
  ['intro-0', 'demo=intro&players=0&offset=6000&freeze=1', 1400, FULL],
  ['vote-8', 'demo=vote&players=8&offset=5000&freeze=1', 1200, BIG],
  ['vote-8-result', 'demo=vote&players=8&offset=12500&freeze=1', 2500, BIG],
  ['vote-0', 'demo=vote&players=0&offset=1000&freeze=1', 1200, FULL],
  ['vote-30-result', 'demo=vote&players=30&offset=12800&freeze=1', 3000, FULL],
  ['round-8', 'demo=round&players=8&offset=6000&freeze=1', 2200, BIG],
  ['round-0', 'demo=round&players=0&offset=3000&freeze=1', 1500, FULL],
  ['ask-splash-8', 'demo=ask&players=8&offset=-2500&freeze=1', 1200, BIG],
  ['ask-8', 'demo=ask&players=8&type=mc&offset=6000&freeze=1', 1500, BIG],
  ['ask-30', 'demo=ask&players=30&type=slider&offset=8000&freeze=1', 1500, FULL],
  ['ask-final-8', 'demo=ask&players=8&final=1&offset=5000&freeze=1', 1500, BIG],
  ['ask-0', 'demo=ask&players=0&type=mc&offset=5000&freeze=1', 1200, FULL],
  ['reveal-start-8', 'demo=reveal&players=8&type=mc&offset=300&freeze=1', 1600, FULL],
  ['reveal-fact-8', 'demo=reveal&players=8&type=mc&offset=4200&freeze=1', 4200, BIG],
  ['reveal-stripe-8', 'demo=reveal&players=8&type=mc&offset=9000&freeze=1', 3200, BIG],
  ['reveal-stripe-1', 'demo=reveal&players=1&type=swipe&offset=9500&freeze=1', 3000, FULL],
  ['reveal-stripe-3', 'demo=reveal&players=3&type=mc&offset=9000&freeze=1', 3000, FULL],
  ['reveal-stripe-30', 'demo=reveal&players=30&type=mc&offset=9000&freeze=1', 4000, BIG],
  ['reveal-0', 'demo=reveal&players=0&type=mc&offset=6000&freeze=1', 3000, FULL],
  ['reveal-final-8', 'demo=reveal&players=8&final=1&offset=15000&freeze=1', 4500, BIG],
  ['reveal-final-30', 'demo=reveal&players=30&final=1&offset=15000&freeze=1', 4500, FULL],
  ['scores-start-8', 'demo=scores&players=8&offset=200&freeze=1', 700, FULL],
  ['scores-8', 'demo=scores&players=8&offset=4000&freeze=1', 3200, BIG],
  ['scores-1', 'demo=scores&players=1&offset=4000&freeze=1', 2600, FULL],
  ['scores-30', 'demo=scores&players=30&offset=4000&freeze=1', 3200, BIG],
  ['wager-8', 'demo=wager&players=8&offset=12000&freeze=1', 1500, BIG],
  ['wager-30', 'demo=wager&players=30&offset=12000&freeze=1', 1500, FULL],
  ['awards-wait-8', 'demo=awards&players=8&offset=600&freeze=1', 1200, FULL],
  ['awards-8', 'demo=awards&players=8&offset=3000&freeze=1', 1800, BIG],
  ['awards-3rd-8', 'demo=awards&players=8&offset=14000&freeze=1', 1800, FULL],
  ['podium-start-8', 'demo=podium&players=8&offset=1800&freeze=1', 1400, FULL],
  ['podium-mid-8', 'demo=podium&players=8&offset=4000&freeze=1', 1400, FULL],
  ['podium-win-8', 'demo=podium&players=8&offset=8000&freeze=1', 2200, FULL],
  ['podium-end-8', 'demo=podium&players=8&offset=12500&freeze=1', 2500, BIG],
  ['podium-end-30', 'demo=podium&players=30&offset=12500&freeze=1', 2500, FULL],
  ['podium-end-1', 'demo=podium&players=1&offset=8000&freeze=1', 2500, FULL],
  ['podium-0', 'demo=podium&players=0&offset=3000&freeze=1', 2500, FULL],
];

async function up(url) {
  try {
    const r = await fetch(url + '/api/ping');
    return r.ok;
  } catch (e) {
    return false;
  }
}

async function main() {
  let server = null;
  if (!(await up(BASE))) {
    const port = new URL(BASE).port || '8121';
    server = spawn(process.execPath, [path.join(ROOT, 'tools/dev-server.mjs'), '--port', port, '--quiet'], { stdio: 'ignore' });
    for (let i = 0; i < 50 && !(await up(BASE)); i += 1) await new Promise((r) => setTimeout(r, 100));
  }
  const browser = await chromium.launch();
  let bad = 0;
  try {
    for (const [name, query, wait, sizes] of SHOTS) {
      if (ONLY && name.indexOf(ONLY) === -1) continue;
      for (const [w, h] of QUICK ? sizes.slice(0, 1) : sizes) {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
        const page = await ctx.newPage();
        const logs = [];
        page.on('console', (m) => {
          if (m.type() === 'error' || m.type() === 'warning') logs.push(m.type() + ': ' + m.text());
        });
        page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
        await page.goto(`${BASE}/tv.html?${query}`, { waitUntil: 'load' });
        await page.waitForTimeout(wait);
        const file = path.join(OUT, `${name}-${w}.png`);
        await page.screenshot({ path: file });
        const err = await page.$('.tv-demoerr');
        if (err) logs.push('demo-fejl: ' + (await err.textContent()));
        if (logs.length) {
          bad += 1;
          console.log('FEJL', name, w, logs.join(' | '));
        } else console.log('ok  ', file);
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
    if (server) server.kill();
  }
  process.exit(bad ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
