// Pausen: point og plads er gemt, og her står, hvordan man kommer tilbage.
import { html } from '../../vendor/preact-htm.js';
import { num } from '../../lib/format.js';

export function PauseScreen({ state, me, mePub }) {
  const p = state.pause || {};
  const code = String(state.seed || '').split('#')[0];
  return html`<section class="ph-scene ph-notice">
    <div class="ph-notice-disc" aria-hidden="true">⏸️</div>
    <h1 class="ph-title">Pause</h1>
    ${mePub ? html`<p class="ph-pause-score"><b>${num(mePub.score)}</b> point er gemt til dig, ${me.name}.</p>` : null}
    ${p.of ? html`<p class="ph-sub">${num(p.done)} af ${num(p.of)} spørgsmål er spillet.</p>` : null}
    <p class="ph-sub">Luk bare siden. Når I fortsætter, scanner du koden på skærmen igen – eller taster <b class="ph-pause-code">${code}</b>.</p>
  </section>`;
}
