// Bygger PNG-ikonerne og delingsbilledet ud fra site/img/icon.svg og data — med Playwright (Chromium).
//   node tools/build-icons.mjs
// Skriver: site/img/icon-32.png, apple-touch-icon.png (180), icon-192.png, icon-512.png,
//          icon-maskable-512.png og og.png (1200×630).
// Køres kun, når mærket eller tallene ændrer sig; resultaterne ligger i repoet.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = path.join(ROOT, 'site');
const IMG = path.join(SITE, 'img');
const svg = fs.readFileSync(path.join(IMG, 'icon.svg'), 'utf8');

// Udgaver af mærket
const fullBleed = svg.replace('rx="112"', 'rx="0"');
// Maskable: alt indhold skal ligge inden for den sikre cirkel (80 %) → skaler indholdet ned om midten.
const maskable = fullBleed
  .replace(/(<rect id="bg"[^>]*\/>)/, '$1\n<g transform="translate(256 256) scale(0.8) translate(-256 -256)">')
  .replace('</svg>', '</g>\n</svg>');
// Kun ur + gnist (uden baggrund og stjerner) til delingsbilledet
const markOnly = svg
  .replace(/<rect id="bg"[^>]*\/>/, '')
  .replace(/<g fill="#FFF9EC">[\s\S]*?<\/g>/, '');

const dataUri = (s) => 'data:image/svg+xml;base64,' + Buffer.from(s).toString('base64');

// Tal fra data (samme kilder som forsiden)
const { QUESTIONS } = await import(pathToFileURL(path.join(SITE, 'js/game/bank.js')).href);
const { CATEGORIES } = await import(pathToFileURL(path.join(SITE, 'data/categories.js')).href);
const { MECHANICS } = await import(pathToFileURL(path.join(SITE, 'js/mechanics/index.js')).href);
const facts = `${QUESTIONS.length}&nbsp;spørgsmål · ${CATEGORIES.length}&nbsp;kategorier · ${Object.keys(MECHANICS).length}&nbsp;måder at svare&nbsp;på`;

// Fyrværkeri som SVG: stråler med en prik for enden + blød glød (lys på himlen)
function burst(cx, cy, r, color, n = 18, seed = 1) {
  let s = '';
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * Math.PI * 2 + seed;
    const k = 0.78 + ((i * 37 + seed * 11) % 10) / 45;
    const x0 = cx + Math.cos(a) * r * 0.28, y0 = cy + Math.sin(a) * r * 0.28;
    const x1 = cx + Math.cos(a) * r * k, y1 = cy + Math.sin(a) * r * k;
    s += `<line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}"/>`;
    s += `<circle cx="${(cx + Math.cos(a) * r * (k + 0.1)).toFixed(1)}" cy="${(cy + Math.sin(a) * r * (k + 0.1)).toFixed(1)}" r="${(r / 34).toFixed(1)}" fill="${color}" stroke="none"/>`;
  }
  return `<g stroke="${color}" stroke-width="${(r / 40).toFixed(1)}" stroke-linecap="round" filter="url(#glow)">${s}<circle cx="${cx}" cy="${cy}" r="${(r / 14).toFixed(1)}" fill="#FFF6E0" stroke="none"/></g>`;
}

const css = (f) => pathToFileURL(path.join(SITE, 'css', f)).href;
const OG_HTML = `<!doctype html><html lang="da"><head><meta charset="utf-8">
<link rel="stylesheet" href="${css('tokens.css')}"><link rel="stylesheet" href="${css('base.css')}"><link rel="stylesheet" href="${css('components.css')}">
<style>
  html, body { width: 1200px; height: 630px; overflow: hidden; font-size: 20px; }
  body::after { animation: none; opacity: 0.7; }
  .og { position: relative; width: 1200px; height: 630px; overflow: hidden; }
  .fw { position: absolute; inset: 0; }
  .text { position: absolute; left: 72px; top: 70px; width: 760px; }
  .kicker { display: inline-block; padding: 8px 18px; background: var(--ink-2); border: 3px solid var(--ink-4); border-radius: 999px;
            color: var(--gold-2); font-weight: 800; font-size: 22px; letter-spacing: 0.12em; text-transform: uppercase; }
  .t { margin-top: 18px; font-family: var(--font-display); font-variation-settings: var(--display-vars); font-style: italic; font-weight: 900; line-height: 0.86; letter-spacing: -0.02em; }
  .w { display: block; font-size: 148px; color: var(--snow); text-shadow: 0 8px 0 var(--ink-0); }
  .y { display: inline-block; font-size: 236px; color: var(--gold); -webkit-text-stroke: 9px var(--paper-ink); paint-order: stroke fill;
       text-shadow: 0 14px 0 var(--paper-ink), 0 0 80px rgba(255,197,61,0.35); transform: rotate(-4deg); margin-left: 8px; }
  .sub { margin-top: 30px; font-weight: 700; font-size: 31px; color: var(--mist); text-shadow: 0 3px 0 var(--ink-0); }
  .mark { position: absolute; right: 70px; top: 150px; width: 380px; transform: rotate(7deg); }
  .tags { position: absolute; right: 64px; bottom: 44px; display: flex; gap: 14px; }
  .tag { padding: 10px 20px; background: var(--paper); color: var(--paper-ink); border: 3px solid var(--paper-ink); border-radius: 12px;
         box-shadow: 0 6px 0 var(--shadow-ink); font-weight: 800; font-size: 22px; }
  .tag:nth-child(1) { transform: rotate(-3deg); } .tag:nth-child(2) { transform: rotate(2deg); background: var(--gold); }
  .k-bit { --s: 2.2; }
</style></head><body><div class="og">
  <svg class="fw" viewBox="0 0 1200 630"><defs><filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
    <feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
    ${burst(1000, 110, 110, '#FFC53D', 22, 1)}${burst(810, 70, 60, '#FF6FCF', 16, 2)}${burst(1140, 300, 52, '#39C6FF', 14, 3)}${burst(640, 36, 34, '#2EDFA3', 12, 4)}
  </svg>
  <span class="k-bit" style="left:47%;top:12%;--rot:24deg;--bc:var(--c-red)"></span>
  <span class="k-bit k-bit--dot" style="left:62%;top:40%;--rot:0deg;--bc:var(--c-cyan)"></span>
  <span class="k-bit" style="left:3%;top:88%;--rot:-30deg;--bc:var(--c-yellow)"></span>
  <span class="k-bit" style="left:96%;top:62%;--rot:50deg;--bc:var(--c-violet)"></span>
  <span class="k-bit k-bit--dot" style="left:4%;top:8%;--rot:0deg;--bc:var(--c-pink)"></span>
  <span class="k-bit k-bit--curl" style="left:46%;top:93%;--rot:-12deg;--bc:var(--c-orange)"><svg viewBox="0 0 24 18"><path d="M2 10 C 6 2, 10 2, 12 8 S 18 16, 22 8"/></svg></span>
  <img class="mark" src="${dataUri(markOnly)}" alt="">
  <div class="text">
    <span class="kicker">Nytårsaften i stuen</span>
    <h1 class="t"><span class="w">Nytårsquiz</span><span class="y">2026</span></h1>
    <p class="sub">${facts}</p>
  </div>
  <div class="tags"><span class="tag">Storskærm</span><span class="tag">+ mobilerne</span><span class="tag">eller solo</span></div>
</div></body></html>`;

const browser = await chromium.launch();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nq-icons-'));
try {
  async function renderSvg(src, size, file, transparent) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    await page.setContent(`<html><body style="margin:0;background:transparent"><img src="${dataUri(src)}" style="display:block;width:${size}px;height:${size}px"></body></html>`);
    await page.waitForFunction(() => document.images[0].complete);
    await page.screenshot({ path: path.join(IMG, file), omitBackground: !!transparent });
    await page.close();
    console.log('✓', file);
  }
  await renderSvg(svg, 32, 'icon-32.png', true);
  await renderSvg(fullBleed, 180, 'apple-touch-icon.png', false);
  await renderSvg(svg, 192, 'icon-192.png', true);
  await renderSvg(svg, 512, 'icon-512.png', true);
  await renderSvg(maskable, 512, 'icon-maskable-512.png', false);

  const htmlFile = path.join(tmp, 'og.html');
  fs.writeFileSync(htmlFile, OG_HTML);
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(htmlFile).href, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(IMG, 'og.png') });
  await page.close();
  console.log('✓ og.png');
} finally {
  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
