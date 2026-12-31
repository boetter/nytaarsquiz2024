// Validerer spørgsmål mod schema.js.
// Brug:
//   node tools/validate-questions.mjs                    hele banken (site/data/questions.js → QUESTIONS)
//   node tools/validate-questions.mjs fil1.js fil2.js    netop disse filer (default-eksport af en liste,
//                                                        eller en eksport ved navn QUESTIONS / SAMPLES)
// Udskriver antal pr. kategori og svarform + antal finale-spørgsmål og alle fejl; exit-kode 1 ved fejl.
// Advarer (uden at fejle) ved under 100 spørgsmål, en kategori under 12 eller under 2 finale-spørgsmål pr. kategori.

import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateBank, TYPES } from '../site/js/game/schema.js';
import { CATEGORIES } from '../site/data/categories.js';

const MIN_TOTAL = 100;
const MIN_PER_CAT = 12;
const MIN_FINALS_PER_CAT = 2;

const files = process.argv.slice(2).filter((a) => !a.startsWith('-'));
let QUESTIONS = [];
const sources = [];
if (files.length) {
  for (const f of files) {
    const abs = path.resolve(process.cwd(), f);
    let mod;
    try {
      mod = await import(pathToFileURL(abs).href);
    } catch (e) {
      console.error(`Kunne ikke indlæse ${f}: ${e.message}`);
      process.exit(1);
    }
    const list = Array.isArray(mod.default) ? mod.default : Array.isArray(mod.QUESTIONS) ? mod.QUESTIONS : Array.isArray(mod.SAMPLES) ? mod.SAMPLES : null;
    if (!list) {
      console.error(`${f} eksporterer ingen liste (default, QUESTIONS eller SAMPLES).`);
      process.exit(1);
    }
    sources.push(`${f} (${list.length})`);
    QUESTIONS = QUESTIONS.concat(list);
  }
} else {
  QUESTIONS = (await import('../site/data/questions.js')).QUESTIONS;
  sources.push('site/data/questions.js');
}
const whole = !files.length;

const tty = process.stdout.isTTY;
const c = (code, s) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s);
const red = (s) => c(31, s);
const yellow = (s) => c(33, s);
const green = (s) => c(32, s);
const dim = (s) => c(2, s);
const pad = (s, n) => String(s).padEnd(n);
const lpad = (s, n) => String(s).padStart(n);

const ids = CATEGORIES.map((x) => x.id);
const { ok, problems, stats } = validateBank(QUESTIONS, ids);

console.log(`\nKilde: ${sources.join(', ')}`);
console.log(`Spørgsmål: ${stats.total} (${stats.finals} egnede som finale)\n`);

console.log('Pr. kategori');
for (const cat of CATEGORIES) {
  const n = stats.byCat[cat.id] || 0;
  const bar = '█'.repeat(Math.min(40, n));
  const fin = QUESTIONS.filter((q) => q && q.cat === cat.id && q.final).length;
  const flag = n && n < MIN_PER_CAT && cat.group !== 'family' ? yellow(' ← under ' + MIN_PER_CAT) : '';
  console.log(`  ${pad(cat.id, 9)} ${pad(cat.name, 20)} ${lpad(n, 4)}  finale ${lpad(fin, 2)}  ${dim(bar)}${flag}`);
}
const unknownCats = Object.keys(stats.byCat).filter((k) => !ids.includes(k));
for (const k of unknownCats) console.log(`  ${red(pad(k, 9))} ${pad('(ukendt kategori)', 20)} ${lpad(stats.byCat[k], 4)}`);

console.log('\nPr. svarform');
for (const t of TYPES) {
  const n = stats.byType[t] || 0;
  console.log(`  ${pad(t, 9)} ${lpad(n, 4)}  ${dim('█'.repeat(Math.min(40, n)))}`);
}

// Krydstabel kategori × svarform (hjælper med at sprede svarformerne)
console.log('\nKategori × svarform');
console.log('  ' + pad('', 9) + TYPES.map((t) => lpad(t.slice(0, 6), 7)).join(''));
for (const cat of CATEGORIES) {
  const row = TYPES.map((t) => {
    const n = QUESTIONS.filter((q) => q && q.cat === cat.id && q.type === t).length;
    return lpad(n || dim('·'), n ? 7 : (tty ? 16 : 7));
  });
  console.log('  ' + pad(cat.id, 9) + row.join(''));
}

const warnings = [];
if (whole && stats.total < MIN_TOTAL) warnings.push(`Banken har kun ${stats.total} spørgsmål (mål: mindst ${MIN_TOTAL}).`);
for (const cat of CATEGORIES) {
  const n = stats.byCat[cat.id] || 0;
  if (!whole && !n) continue; // ved enkeltfiler: kun de kategorier, der er med
  if (cat.group === 'family') { // vores egne er små med vilje: én kort runde hver
    if (n < 3) warnings.push(`Kategorien "${cat.id}" har kun ${n} spørgsmål (mindst 3 til en runde).`);
    continue;
  }
  if (n < MIN_PER_CAT) warnings.push(`Kategorien "${cat.id}" har kun ${n} spørgsmål (mål: mindst ${MIN_PER_CAT}).`);
  const fin = QUESTIONS.filter((q) => q && q.cat === cat.id && q.final).length;
  if (fin < MIN_FINALS_PER_CAT) warnings.push(`Kategorien "${cat.id}" har ${fin} finale-spørgsmål (mål: mindst ${MIN_FINALS_PER_CAT}).`);
}
if (warnings.length) {
  console.log('\n' + yellow(`Advarsler (${warnings.length})`));
  for (const w of warnings) console.log('  ' + yellow('!') + ' ' + w);
}

if (!ok) {
  const n = problems.reduce((s, p) => s + p.errors.length, 0);
  console.log('\n' + red(`Fejl: ${n} i ${problems.length} spørgsmål`));
  for (const p of problems) {
    console.log('  ' + red('✗') + ' ' + p.id);
    for (const e of p.errors) console.log('      ' + e);
  }
  console.log('');
  process.exit(1);
}
console.log('\n' + green('✓ Ingen fejl.') + '\n');
