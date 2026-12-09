// PRISER — hovedperson: diplomet. Én pris ad gangen: diplomet flipper ind, tromme, så vinderen.
import { html, useMemo, useRef } from '../../vendor/preact-htm.js';
import { Avatar, ConfettiBits } from '../../ui/kit.js';
import { cx, colorVar } from '../../lib/util.js';
import { TIMING } from '../../game/protocol.js';
import { toast } from '../../game/lines.js';
import { useSince, stepOf, useOnStep, hexOf, ToastLine } from '../ui.js';

const WINNER_AT = 1700;

export function AwardsScene({ st, view, tv }) {
  const awards = st.awards || [];
  const no = Math.max(1, Math.min(awards.length, st.awardNo || 1));
  const aw = awards[no - 1];
  // Hvornår blev denne pris afsløret? Med auto kan det regnes ud af `until`; ellers: da vi så den.
  const seen = useRef({ no: -1, at: 0 });
  if (seen.current.no !== no) seen.current = { no, at: tv.now() };
  const startAt = st.until ? st.until - (awards.length - no + 1) * TIMING.AWARD_EACH : no === 1 ? st.at : seen.current.at;
  const el = useSince(tv.now, startAt, 120);
  const step = stepOf(el, [0, WINNER_AT]);
  const byPid = useMemo(() => {
    const m = {};
    st.players.forEach((p) => {
      m[p.pid] = p;
    });
    return m;
  }, [st.players]);
  const winner = aw ? byPid[aw.pid] : null;
  useOnStep(step + no * 10, (s) => {
    const k = s % 10;
    if (k === 0) tv.sfx('drum', { volume: 0.8 });
    if (k === 1) {
      tv.sfx('ding');
      if (winner) tv.back.burst({ x: 0.5, y: 0.3, color: [hexOf(winner.color), '#FFC53D'], size: 1.2, shape: 'ring' });
      tv.front.confetti({ x: 0.12, y: 0.22, count: 40, power: 0.8 });
      tv.front.confetti({ x: 0.88, y: 0.22, count: 40, power: 0.8 });
    }
  });
  const line = useMemo(() => toast('awards', { state: st, view, seed: st.seed }), [st.seed]);
  if (!aw) return html`<div class="tv-awards"></div>`;
  const shown = step >= 1;

  return html`<div class="tv-awards">
    <${ConfettiBits} seed="awards" count=${16} zone="corners" scale=${1.6} />
    <header class="tv-head tv-head--center">
      <span class="tv-kicker">Pris ${no} af ${awards.length}</span>
      <h1 class="tv-title tv-title--sm">Årets priser</h1>
    </header>
    <div class="tv-diploma-wrap">
      <div key=${'aw' + no} class=${cx('tv-diploma', shown && 'is-shown')}>
        <div class="tv-rosette" aria-hidden="true">
          <span class="tv-rosette-emoji">${aw.emoji}</span>
          <span class="tv-rosette-tail tv-rosette-tail--l"></span>
          <span class="tv-rosette-tail tv-rosette-tail--r"></span>
        </div>
        <h2 class="tv-diploma-title">${aw.title}</h2>
        <div class="tv-diploma-rule" aria-hidden="true"></div>
        ${shown && winner
          ? html`<div class="tv-diploma-winner" style=${{ '--pc': colorVar(winner.color) }}>
              <${Avatar} emoji=${winner.avatar} color=${winner.color} size="xl" />
              <div class="tv-diploma-who">
                <span class="tv-diploma-name">${winner.name}</span>
                <span class="tv-diploma-text">${aw.text}</span>
              </div>
            </div>`
          : html`<div class="tv-diploma-wait">Og prisen går til <span class="tv-dots"><i>.</i><i>.</i><i>.</i></span></div>`}
      </div>
    </div>
    <footer class="tv-awards-foot">
      ${awards.slice(0, no - 1).map((a, i) => {
        const w = byPid[a.pid];
        return html`<span key=${a.id} class="tv-awmini" style=${{ '--i': i }}>
          <span class="tv-awmini-emoji" aria-hidden="true">${a.emoji}</span>
          ${w ? html`<${Avatar} emoji=${w.avatar} color=${w.color} size="sm" />` : null}
          <span class="tv-awmini-text"><b>${w ? w.name : ''}</b> ${a.title}</span>
        </span>`;
      })}
      ${no === 1 ? html`<${ToastLine} text=${line} />` : null}
    </footer>
  </div>`;
}
