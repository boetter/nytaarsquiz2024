// Pladsholder-svarformer. `makeStub` giver en gyldig mekanik efter kontrakten, så
// skallerne, harnessen og flowet virker, før den rigtige svarform er bygget.
// Bedømmelsen (judge/answerText) hænges på af defineMechanic fra game/judge.js.
// Indeholder også en generator af plausible falske svar (fakeValue) til harnessen og test.

import { html } from '../vendor/preact-htm.js';
import { defineMechanic } from './contract.js';
import { answerText } from '../game/judge.js';
import { clamp } from '../lib/util.js';
import { shuffleSeeded } from '../lib/rng.js';

/**
 * Et plausibelt (falsk) svar til test og harness.
 * @param {string} type
 * @param {Object} q
 * @param {() => number} rnd     0..1
 * @param {number} [skill=0.6]   sandsynlighed for at ramme rigtigt
 */
export function fakeValue(type, q, rnd, skill = 0.6) {
  const hit = rnd() < skill;
  switch (type) {
    case 'mc': return hit ? q.answer : (q.answer + 1 + Math.floor(rnd() * 3)) % 4;
    case 'pop': return { choice: hit ? q.answer : (q.answer + 1 + Math.floor(rnd() * 3)) % 4, popMs: 1500 + Math.round(rnd() * 4000) };
    case 'swipe': return q.cards.map((c) => (rnd() < skill + 0.1 ? c.a : !c.a));
    case 'slider': {
      const spread = q.tol * (hit ? 0.4 : 1.6);
      const v = q.answer + (rnd() * 2 - 1) * spread;
      return clamp(Math.round((v - q.min) / q.step) * q.step + q.min, q.min, q.max);
    }
    case 'order': {
      const ids = q.items.map((_, i) => i);
      if (hit) return ids;
      return shuffleSeeded(ids, String(rnd()));
    }
    case 'map': {
      const km = hit ? rnd() * 30 : 30 + rnd() * 160;
      const ang = rnd() * Math.PI * 2;
      return { lat: q.lat + (km / 111) * Math.sin(ang), lon: q.lon + (km / 62) * Math.cos(ang) };
    }
    case 'wheel': return hit ? q.answer : ((q.answer - 1 + (rnd() < 0.5 ? 1 : -1) * (1 + Math.floor(rnd() * 3)) + 12) % 12) + 1;
    case 'pairs': {
      if (hit) return [0, 1, 2, 3];
      return shuffleSeeded([0, 1, 2, 3], String(rnd()));
    }
    case 'letters': return hit ? { text: q.answer, solved: true } : { text: q.answer.slice(0, Math.max(1, q.answer.length - 2)), solved: false };
    default: return null;
  }
}

function StubBox({ m, children }) {
  return html`<div class="m-stub">
    <div class="m-stub-card">
      <span class="m-stub-icon" aria-hidden="true">${m.icon}</span>
      <span class="m-stub-name">${m.name}</span>
      <span class="m-stub-soon">Kommer snart</span>
      ${children}
    </div>
  </div>`;
}

/**
 * Lav en pladsholder-svarform.
 * @param {string} type
 * @param {string} name
 * @param {string} icon
 * @param {string} verb
 * @returns {import('./contract.js').Mechanic}
 */
export function makeStub(type, name, icon, verb) {
  const meta = { type, name, icon, verb };
  let n = 0;
  const Input = ({ q, value, onChange, locked }) => html`<${StubBox} m=${meta}>
    <button type="button" class="k-btn k-btn--paper k-btn--sm" disabled=${locked}
      onClick=${() => { n += 1; onChange(fakeValue(type, q, () => ((n * 0.37) % 1), 0.5)); }}>
      <span class="k-btn-label">${value == null ? 'Giv et prøvesvar' : 'Prøv et andet'}</span>
    </button>
  <//>`;
  const Stage = () => html`<${StubBox} m=${meta} />`;
  const Reveal = ({ q, entries }) => html`<${StubBox} m=${meta}>
    <span class="m-stub-facit">Facit: ${answerText(q)} · ${entries.filter((e) => e.result && e.result.correct).length} ramte</span>
  <//>`;
  return defineMechanic({
    ...meta,
    stub: true,
    seconds: 20,
    autoLock: false,
    revealMs: 2500,
    Input,
    Stage,
    Reveal,
  });
}
