// ============================================================================
// Stillingen efter en runde: min plads stort, afstanden til den foran, top 3.
// Solo: runde-opsummering.
// ============================================================================

import { html } from '../../vendor/preact-htm.js';
import { Avatar, TimeBar } from '../../ui/kit.js';
import { cx } from '../../lib/util.js';
import { num } from '../../lib/format.js';
import { CATEGORY_BY_ID } from '../../../data/categories.js';
import { gapLine } from '../lines.js';

function Strip({ p, me, i }) {
  return html`<li class=${cx('ph-strip', me && 'is-me', p.rank === 1 && 'is-lead')} style=${{ '--i': i }}>
    <span class="ph-strip-rank">${p.rank}.</span>
    <${Avatar} emoji=${p.avatar} color=${p.color} size="xs" />
    <span class="ph-strip-name">${me ? 'Dig' : p.name}${p.rank === 1 ? html` <span aria-hidden="true">👑</span>` : null}</span>
    <span class="ph-strip-score">${num(p.score)}</span>
  </li>`;
}

export function ScoresScreen({ state, me, mePub, local, solo }) {
  const r = state.round;
  const cat = r && CATEGORY_BY_ID[r.cat];
  const players = state.players;
  if (solo) {
    const sr = local.soloRound || null;
    const last = r && r.no >= r.of;
    return html`<section class="ph-scene ph-scores is-solo">
      ${state.until ? html`<${TimeBar} startsAt=${state.at} endsAt=${state.until} now=${local.now} class="ph-bar" />` : null}
      <p class="ph-kicker">${cat ? cat.emoji + ' ' + cat.name : ''}</p>
      <h1 class="ph-title">Runde ${r ? r.no : ''} klaret!</h1>
      <div class="ph-sum">
        ${sr ? html`<div class="ph-sum-cell"><b>${num(sr.right)}<small>/${num(sr.of)}</small></b><span>rigtige</span></div>
          <div class="ph-sum-cell"><b>+${num(sr.pts)}</b><span>point i runden</span></div>` : null}
        <div class="ph-sum-cell is-total"><b>${num(mePub ? mePub.score : 0)}</b><span>point i alt</span></div>
      </div>
      <p class="ph-foot-line">${last ? 'Næste: Midnatsfinalen – sats dine point!' : `Næste: runde ${r ? r.no + 1 : ''} af ${r ? r.of : ''}`}</p>
    </section>`;
  }
  const top = players.slice(0, 3);
  const meIn = top.some((p) => p.pid === me.pid);
  return html`<section class="ph-scene ph-scores">
    ${state.until ? html`<${TimeBar} startsAt=${state.at} endsAt=${state.until} now=${local.now} class="ph-bar" />` : null}
    <p class="ph-kicker">Stillingen efter runde ${r ? r.no : ''}${r ? ' af ' + r.of : ''}</p>
    ${mePub
      ? html`<div class=${cx('ph-myplace', mePub.rank === 1 && 'is-lead')}>
          <span class="ph-myplace-no">${mePub.rank}.</span>
          <span class="ph-myplace-text">
            <b>${mePub.rank === 1 ? 'Du fører!' : 'plads'}</b>
            <span>af ${num(players.length)} · ${num(mePub.score)} point</span>
          </span>
        </div>
        <p class="ph-gap">${gapLine(players, me.pid)}</p>`
      : null}
    <ol class="ph-strips" aria-label="Top 3">
      ${top.map((p, i) => html`<${Strip} key=${p.pid} p=${p} me=${p.pid === me.pid} i=${i} />`)}
      ${!meIn && mePub ? html`<li class="ph-strip-gap" aria-hidden="true">⋯</li><${Strip} p=${mePub} me=${true} i=${3} />` : null}
    </ol>
  </section>`;
}
