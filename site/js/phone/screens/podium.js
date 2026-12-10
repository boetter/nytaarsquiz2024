// ============================================================================
// Podiet / slut: min slutplacering, mini-podie, del resultat, spil solo.
// ============================================================================

import { html, useState } from '../../vendor/preact-htm.js';
import { Avatar, Button, ConfettiBits } from '../../ui/kit.js';
import { cx } from '../../lib/util.js';
import { num, plural } from '../../lib/format.js';
import { line, PODIUM_LINES } from '../lines.js';
import { shareText, soloUrl } from '../share.js';

const MEDAL = { 1: '🥇', 2: '🥈', 3: '🥉' };

export function useShare() {
  const [msg, setMsg] = useState('');
  const share = (text, url) => {
    shareText(text, url).then((r) => {
      setMsg(r === 'copied' ? 'Kopieret – sæt den ind, hvor du vil.' : r === 'failed' ? 'Kunne ikke dele herfra.' : '');
      if (r === 'copied' || r === 'failed') setTimeout(() => setMsg(''), 3500);
    });
  };
  return [msg, share];
}

export function PodiumScreen({ state, me, mePub, demo }) {
  const [msg, share] = useShare();
  const n = state.players.length;
  const byPid = {};
  state.players.forEach((p) => {
    byPid[p.pid] = p;
  });
  const podium = (state.podium || []).map((pid) => byPid[pid]).filter(Boolean);
  const rank = mePub ? mePub.rank : null;
  const key = rank === 1 ? 1 : rank === 2 ? 2 : rank === 3 ? 3 : rank === n && n > 3 ? 'last' : 'mid';
  const myAwards = (state.awards || []).filter((a) => a.pid === me.pid);
  const text = rank
    ? `Jeg blev nr. ${rank} af ${n} til Nytårsquiz 2026 med ${num(mePub.score)} point${myAwards.length ? ' – og vandt ' + myAwards[0].title : ''}! Prøv selv:`
    : 'Jeg var med til Nytårsquiz 2026! Prøv selv:';
  // Rækkefølge på podiet: 2 · 1 · 3
  const order = [podium[1], podium[0], podium[2]];
  return html`<section class=${cx('ph-scene ph-podium', rank === 1 && 'is-champ')}>
    ${rank && rank <= 3 ? html`<${ConfettiBits} seed=${'pod' + me.pid} count=${16} zone="edges" />` : null}
    <p class="ph-kicker">Godt nytår!</p>
    ${rank
      ? html`<div class="ph-final">
          <div class="ph-final-head">
            ${MEDAL[rank] ? html`<span class="ph-final-medal" aria-hidden="true">${MEDAL[rank]}</span>` : null}
            <div class="ph-final-txt">
              <h1 class="ph-final-place">${rank === 1 ? 'Du vandt!' : html`Du blev nr. ${rank}`}</h1>
              <p class="ph-final-score"><b>${num(mePub.score)}</b> point · ${rank === 1 ? `af ${plural(n, 'spiller', 'spillere')}` : `af ${num(n)}`}</p>
            </div>
          </div>
          <p class="ph-final-line">${line(PODIUM_LINES[key], state.seed + ':pod' + me.pid)}</p>
        </div>`
      : html`<h1 class="ph-title">Tak for i aften!</h1>`}
    <div class="ph-mini" aria-label="Podiet">
      ${order.map((p, i) => {
        if (!p) return html`<span key=${i} class="ph-mini-col is-empty"></span>`;
        const place = i === 1 ? 1 : i === 0 ? 2 : 3;
        return html`<div key=${p.pid} class=${cx('ph-mini-col', 'is-' + place, p.pid === me.pid && 'is-me')} style=${{ '--i': 3 - place }}>
          <${Avatar} emoji=${p.avatar} color=${p.color} size=${place === 1 ? 'md' : 'sm'} />
          <span class="ph-mini-name">${p.pid === me.pid ? 'Dig' : p.name}</span>
          <span class="ph-mini-block"><b>${place}</b><small>${num(p.score)}</small></span>
        </div>`;
      })}
    </div>
    <div class="ph-podium-actions">
      <${Button} variant="paper" size="md" icon="📣" onClick=${() => share(text, demo ? '' : soloUrl())}>Del resultat<//>
      <a class="k-btn k-btn--ghost k-btn--md ph-solo-link" href="/solo"><span class="k-btn-icon" aria-hidden="true">🎲</span><span class="k-btn-label">Spil solo</span></a>
    </div>
    <p class="ph-foot-line" role="status">${msg || 'Én gang til? Det bestemmer værten.'}</p>
  </section>`;
}
