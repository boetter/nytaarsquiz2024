// ============================================================================
// Priserne: én ad gangen — et diplom. "Du vandt Årets …!", når det er mig.
// ============================================================================

import { html } from '../../vendor/preact-htm.js';
import { Avatar, ConfettiBits } from '../../ui/kit.js';
import { cx } from '../../lib/util.js';

export function AwardsScreen({ state, me }) {
  const list = state.awards || [];
  const no = Math.max(1, Math.min(list.length, state.awardNo || 1));
  const a = list[no - 1];
  if (!a) return null;
  const byPid = {};
  state.players.forEach((p) => {
    byPid[p.pid] = p;
  });
  const winner = byPid[a.pid];
  const mine = a.pid === me.pid;
  const earlier = list.slice(0, no - 1).filter((x) => x.pid === me.pid)[0];
  return html`<section class=${cx('ph-scene ph-awards', mine && 'is-mine')}>
    ${mine ? html`<${ConfettiBits} seed=${'award' + a.id} count=${16} zone="edges" />` : null}
    <p class="ph-kicker">Årets priser · ${no} af ${list.length}</p>
    ${mine ? html`<h1 class="ph-award-me">Du vandt!</h1>` : null}
    <div class="ph-diploma" key=${a.id}>
      <span class="ph-rosette" aria-hidden="true"><span>${a.emoji}</span></span>
      <h2 class="ph-diploma-title">${a.title}</h2>
      ${winner
        ? html`<p class="ph-diploma-who"><${Avatar} emoji=${winner.avatar} color=${winner.color} size="sm" /> <b>${mine ? 'Dig, ' + winner.name : winner.name}</b></p>`
        : null}
      <p class="ph-diploma-text">${a.text}</p>
    </div>
    <p class="ph-foot-line">${mine
      ? 'Rejs dig og tag imod klapsalverne!'
      : earlier ? `Du har allerede vundet ${earlier.title}.` : 'Kig op – måske er den næste din.'}</p>
  </section>`;
}
