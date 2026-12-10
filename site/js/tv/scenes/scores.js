// STILLING — hovedperson: ranglisten. Strimlerne står i rækkefølgen fra FØR runden og bytter
// så plads animeret, mens pointene tæller op.
import { html, useMemo } from '../../vendor/preact-htm.js';
import { Avatar, ConfettiBits } from '../../ui/kit.js';
import { cx, colorVar } from '../../lib/util.js';
import { toast } from '../../game/lines.js';
import { useSince, stepOf, useOnStep, hexOf, ranksFrom, CountUp, ToastLine, MiniClock } from '../ui.js';

const SWAP_AT = 1100;
const AREA_H = 37.4; // rem til listen

function layoutFor(n) {
  if (n <= 10) {
    const gap = n <= 6 ? 0.9 : 0.6;
    const big = n <= 6 ? 5.6 : 0;
    const base = Math.min(4.6, (AREA_H - (n - 1) * gap - (big ? 3 * (big - 4.6) : 0)) / Math.max(1, n));
    const heights = [];
    for (let i = 0; i < n; i += 1) heights.push(big && i < 3 ? big : base);
    const tops = [];
    let y = 0;
    heights.forEach((h) => {
      tops.push(y);
      y += h + gap;
    });
    return { cols: 1, pos: (i) => ({ x: 0, y: tops[i], h: heights[i] }), height: y - gap, size: base >= 4.2 ? 'lg' : 'md' };
  }
  const rows = Math.ceil(n / 2);
  const gap = rows > 12 ? 0.35 : 0.5;
  const h = Math.min(4.2, (AREA_H - (rows - 1) * gap) / rows);
  return { cols: 2, pos: (i) => ({ x: i < rows ? 0 : 1, y: (i % rows) * (h + gap), h }), height: rows * (h + gap) - gap, size: h >= 3.4 ? 'md' : h >= 2.6 ? 'sm' : 'xs' };
}

export function ScoresScene({ st, view, tv }) {
  const el = useSince(tv.now, st.at, 120);
  const r = st.round || { no: 1, of: 1 };
  const players = st.players;
  const n = players.length;

  const data = useMemo(() => {
    const roundPts = {};
    ((view && view.history) || []).forEach((h) => {
      if (h.final || h.round !== r.no) return;
      Object.keys(h.results || {}).forEach((pid) => {
        roundPts[pid] = (roundPts[pid] || 0) + (h.results[pid].pts || 0);
      });
    });
    const pids = players.map((p) => p.pid);
    const before = {};
    players.forEach((p) => {
      before[p.pid] = p.score - (roundPts[p.pid] || 0);
    });
    const b = ranksFrom(before, pids);
    const posBefore = {};
    b.order.forEach((pid, i) => {
      posBefore[pid] = i;
    });
    const posAfter = {};
    pids.forEach((pid, i) => {
      posAfter[pid] = i;
    });
    // Før første runde står alle lige på 0: så er "nr. 1" til alle (og medaljefarver) bare støj.
    const flat = pids.every((pid) => !before[pid]);
    return { before, rankBefore: b.rank, posBefore, posAfter, roundPts, leaderBefore: b.order[0], flat };
  }, [st.step, players]);

  const swapped = el >= SWAP_AT;
  const step = stepOf(el, [SWAP_AT, SWAP_AT + 1300]);
  useOnStep(step, (s) => {
    if (s === 0) {
      for (let i = 0; i < 7; i += 1) setTimeout(() => tv.sfx('tally', { volume: 0.5, pitch: 1 + i * 0.07 }), i * 150);
    }
    if (s === 1 && n) {
      tv.sfx('ding', { volume: 0.7 });
      const lead = players[0];
      tv.back.burst({ x: 0.5, y: 0.26, color: [hexOf(lead.color), '#FFC53D'], size: lead.pid !== data.leaderBefore ? 1.4 : 0.9 });
    }
  });
  const L = layoutFor(n);
  const line = useMemo(() => toast('scores', { state: st, view, seed: st.seed }), [st.step]);
  const last = r.no >= r.of;

  return html`<div class=${cx('tv-scores', `tv-scores--c${L.cols}`)}>
    <${ConfettiBits} seed=${'scores' + r.no} count=${14} zone="corners" scale=${1.6} />
    <header class="tv-head">
      <span class="tv-kicker">Runde ${r.no} af ${r.of} er spillet</span>
      <h1 class="tv-title">Stillingen efter runde ${r.no}</h1>
    </header>
    <${MiniClock} class="tv-scores-clock" />
    <div class="tv-board" style=${{ height: L.height + 'rem' }}>
      ${players.map((p) => {
        const pos = swapped ? data.posAfter[p.pid] : data.posBefore[p.pid];
        const at = L.pos(pos);
        const even = data.flat && !swapped;
        const rank = swapped ? p.rank : even ? '–' : data.rankBefore[p.pid];
        const mv = r.no > 1 ? data.rankBefore[p.pid] - p.rank : 0;
        const lead = swapped && pos === 0 && p.score > 0;
        return html`<div key=${p.pid} class=${cx('tv-strip', `tv-strip--${L.size}`, pos < 3 && !even && `is-p${pos + 1}`, lead && 'is-lead', swapped && 'is-swapped')}
          style=${{ '--pc': colorVar(p.color), transform: `translate(${at.x * 46}rem, ${at.y}rem)`, height: at.h + 'rem', '--i': data.posBefore[p.pid] }}>
          <span class="tv-strip-rank">${rank}</span>
          <${Avatar} emoji=${p.avatar} color=${p.color} size=${L.size === 'lg' ? 'md' : L.size === 'md' ? 'sm' : 'xs'} class="tv-strip-av" />
          ${lead ? html`<span class="tv-strip-crown" aria-hidden="true">👑</span>` : null}
          <span class="tv-strip-name">${p.name}</span>
          ${data.roundPts[p.pid] && L.size !== 'xs' ? html`<span class="tv-strip-gain">+<${CountUp} from=${0} to=${data.roundPts[p.pid]} delay=${SWAP_AT - 200} ms=${1100} /></span>` : null}
          <span class=${cx('tv-strip-move', swapped && mv > 0 && 'is-up', swapped && mv < 0 && 'is-down')}>${swapped && mv ? (mv > 0 ? '▲' + mv : '▼' + -mv) : ''}</span>
          <span class="tv-strip-score"><${CountUp} from=${data.before[p.pid]} to=${p.score} delay=${SWAP_AT} ms=${1200} /></span>
        </div>`;
      })}
    </div>
    <footer class="tv-scores-foot">
      <${ToastLine} text=${line} delay=${2200} />
      <span class="tv-next">${last ? 'Næste: Midnatsfinalen' : 'Næste: afstemning'}</span>
    </footer>
  </div>`;
}
