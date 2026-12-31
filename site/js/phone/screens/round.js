// ============================================================================
// Rundeintro: kategorien fylder skærmen + det store jokerkort (sæt/fortryd).
// ============================================================================

import { html } from '../../vendor/preact-htm.js';
import { TimeBar } from '../../ui/kit.js';
import { cx } from '../../lib/util.js';
import { num } from '../../lib/format.js';
import { CATEGORY_BY_ID } from '../../../data/categories.js';
import { line, JOKER_SUBS } from '../lines.js';

/** Er min joker sat på denne runde? Det, jeg selv har sendt, vinder (øjeblikkelig respons). */
export function jokerOn(state, me, local) {
  const r = state.round;
  if (!r) return false;
  const sent = local.sent && local.sent.joker;
  if (state.phase === 'round' && sent && typeof sent.round === 'number') return sent.round === r.no;
  return (r.jokers || []).indexOf(me.pid) !== -1;
}

export function RoundScreen({ state, me, mePub, local, actions, solo }) {
  const r = state.round;
  const cat = CATEGORY_BY_ID[r.cat];
  const on = jokerOn(state, me, local);
  const has = mePub ? mePub.joker : true;
  const used = !has && !on;
  const others = (r.jokers || []).filter((pid) => pid !== me.pid).length;
  const toggle = () => {
    if (used) return;
    actions.joker(!on);
  };
  return html`<section class="ph-scene ph-round">
    ${state.until ? html`<${TimeBar} startsAt=${state.at} endsAt=${state.until} now=${local.now} class="ph-bar" />` : null}
    <div class="ph-round-head">
      <p class="ph-kicker">${r.of === 1 ? 'Temarunde' : 'Runde ' + r.no + ' af ' + r.of} · ${num(r.qOf)} spørgsmål</p>
      <span class="ph-round-emoji" aria-hidden="true">${cat ? cat.emoji : '?'}</span>
      <h1 class="ph-round-name">${cat ? cat.name : r.cat}</h1>
      <p class="ph-round-tag">${cat ? cat.tagline : ''}</p>
    </div>
    <button type="button" class=${cx('ph-joker', on && 'is-on', used && 'is-used')} aria-pressed=${on} disabled=${used} onClick=${toggle}>
      <span class="ph-joker-card" aria-hidden="true">
        <span class="ph-joker-corner">J</span>
        <span class="ph-joker-face">🃏</span>
        <span class="ph-joker-x2">×2</span>
      </span>
      <span class="ph-joker-text">
        ${used
          ? html`<b>Du har brugt din joker</b><span>Den gjorde sit arbejde. Nu klarer du dig uden.</span>`
          : on
            ? html`<b>Jokeren er sat!</b><span>Dobbelt op i hele runden. Tryk igen for at fortryde.</span>`
            : html`<b>Spil jokeren</b><span>${r.of === 1 ? 'Tryk nu, og få dobbelt point for alle rundens spørgsmål.' : line(JOKER_SUBS, state.seed + ':j' + r.no) + ' Du har kun én.'}</span>`}
      </span>
      ${on ? html`<span class="ph-joker-stamp" aria-hidden="true">SAT</span>` : null}
    </button>
    <p class="ph-foot-line">${solo
      ? used ? 'Gør dig klar – første spørgsmål kommer om lidt.' : on ? 'Modigt! Første spørgsmål kommer om lidt.' : r.of === 1 ? 'Sidste chance inden finalen!' : 'Sæt den i en kategori, du er skarp i.'
      : others ? `${num(others)} ${others === 1 ? 'anden har' : 'andre har'} allerede sat deres joker.` : 'Ingen andre har sat deres joker endnu.'}</p>
  </section>`;
}
