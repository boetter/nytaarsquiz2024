// ============================================================================
// Afstemningen: tre kategorikort (tryk = stem, kan ændres) → "Det blev …".
// I solo vælger spilleren selv (afgøres straks).
// ============================================================================

import { html } from '../../vendor/preact-htm.js';
import { TimeBar, Avatar, Stamp } from '../../ui/kit.js';
import { cx, colorVar } from '../../lib/util.js';
import { num } from '../../lib/format.js';
import { CATEGORY_BY_ID } from '../../../data/categories.js';
import { line, VOTE_WAIT } from '../lines.js';

function catVars(cat) {
  return { '--cat': colorVar(cat ? cat.color : 'gold') };
}

export function VoteScreen({ state, me, local, actions, solo }) {
  const v = state.vote;
  const round = state.round;
  const sent = local.sent && local.sent.vote;
  const mine = sent && sent.step === v.step ? sent.cat : null;
  const byPid = {};
  state.players.forEach((p) => {
    byPid[p.pid] = p;
  });

  if (v.winner) {
    const cat = CATEGORY_BY_ID[v.winner];
    const ballots = v.ballots || {};
    const counts = v.options.map((c) => (ballots[c] || []).length);
    const top = Math.max.apply(null, counts.concat([0]));
    const tie = !solo && counts.filter((n) => n === top && n > 0).length > 1;
    const voters = (ballots[v.winner] || []).map((pid) => byPid[pid]).filter(Boolean);
    return html`<section class="ph-scene ph-vote is-result" style=${catVars(cat)}>
      <p class="ph-kicker">${solo ? 'Du valgte' : tie ? 'Stemmelighed – sidstepladsen afgjorde!' : 'Det blev'}</p>
      <div class="ph-vote-win">
        <span class="ph-vote-win-emoji" aria-hidden="true">${cat ? cat.emoji : '?'}</span>
        <h1 class="ph-vote-win-name">${cat ? cat.name : v.winner}</h1>
        <p class="ph-vote-win-tag">${cat ? cat.tagline : ''}</p>
        ${!solo && mine ? html`<${Stamp} tone=${mine === v.winner ? 'ok' : 'ink'} size="sm" tilt=${-6} class="ph-vote-stamp">${mine === v.winner ? 'Din stemme vandt' : 'Du blev stemt ned'}<//>` : null}
      </div>
      ${!solo && voters.length ? html`<div class="ph-vote-ballots" aria-label="Stemte på den">
        ${voters.slice(0, 12).map((p, i) => html`<${Avatar} key=${p.pid} emoji=${p.avatar} color=${p.color} size="xs" class="ph-vote-ballot" style=${{ '--i': i }} />`)}
        <span class="ph-vote-n">${num(voters.length)} ${voters.length === 1 ? 'stemme' : 'stemmer'}</span>
      </div>` : null}
    </section>`;
  }

  const voted = !!mine;
  return html`<section class="ph-scene ph-vote">
    ${state.until ? html`<${TimeBar} startsAt=${state.at} endsAt=${state.until} now=${local.now} class="ph-bar" />` : null}
    <div class="ph-vote-head">
      <p class="ph-kicker">${round ? `Runde ${round.no} af ${round.of}` : 'Næste runde'}</p>
      <h1 class="ph-title">${solo ? 'Hvad vil du dyste i?' : 'Hvad skal vi dyste i?'}</h1>
    </div>
    <div class=${cx('ph-vote-list', voted && 'has-vote')} role="radiogroup" aria-label="Kategorier">
      ${v.options.map((c, i) => {
        const cat = CATEGORY_BY_ID[c];
        const on = mine === c;
        return html`<button key=${c} type="button" role="radio" aria-checked=${on}
            class=${cx('ph-vcard', on && 'is-on')} style=${Object.assign(catVars(cat), { '--i': i })}
            onClick=${() => actions.vote(c)}>
          <span class="ph-vcard-emoji" aria-hidden="true">${cat ? cat.emoji : '?'}</span>
          <span class="ph-vcard-text">
            <b class="ph-vcard-name">${cat ? cat.name : c}</b>
            <span class="ph-vcard-tag">${cat ? cat.tagline : ''}</span>
          </span>
          ${on ? html`<span class="ph-vcard-check" aria-hidden="true">✓</span>` : null}
        </button>`;
      })}
    </div>
    <p class="ph-foot-line" role="status">${solo
      ? 'Tryk på en kategori for at gå i gang.'
      : voted ? line(VOTE_WAIT, state.seed + ':' + v.step) : 'Tryk for at stemme – du kan nå at skifte.'}</p>
  </section>`;
}
