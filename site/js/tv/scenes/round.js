// RUNDEINTRO — hovedperson: kategorien. Jokerkort flyver ind for hver, der spiller sin joker.
import { html, useMemo } from '../../vendor/preact-htm.js';
import { Avatar, ConfettiBits, catStyle, categoryOf } from '../../ui/kit.js';
import { cx, clamp } from '../../lib/util.js';
import { plural } from '../../lib/format.js';
import { questionById } from '../../game/bank.js';
import { MECHANICS } from '../../mechanics/index.js';
import { toast } from '../../game/lines.js';
import { useSince, ToastLine, RoomTag } from '../ui.js';

export function RoundScene({ st, view, tv }) {
  const el = useSince(tv.now, st.at, 200);
  const r = st.round || { no: 1, of: 1, cat: null, qOf: 0, jokers: [] };
  const c = categoryOf(r.cat);
  const n = st.players.length;
  const byPid = useMemo(() => {
    const m = {};
    st.players.forEach((p) => {
      m[p.pid] = p;
    });
    return m;
  }, [st.players]);
  const jokers = (r.jokers || []).filter((pid) => byPid[pid]);
  const left = st.players.filter((p) => p.joker && jokers.indexOf(p.pid) === -1).length;
  const line = useMemo(() => toast('round', { state: st, view, seed: st.seed }), [st.step, r.cat]);
  const types = useMemo(() => {
    const ids = (view && view.roundIds) || [];
    return ids.map((id) => questionById(id)).filter(Boolean).map((q) => MECHANICS[q.type]).filter(Boolean);
  }, [r.cat, st.step]);
  const total = st.until ? st.until - st.at : 0;
  const fuse = total ? clamp(1 - el / total, 0, 1) : 1;

  return html`<div class=${cx('tv-round', !n && 'is-solo')} style=${catStyle(c)}>
    <div class="tv-round-glow" aria-hidden="true"></div>
    <${ConfettiBits} seed=${'round' + r.no} count=${22} zone="edges" scale=${2} />
    <${RoomTag} rt=${tv.rt} class="tv-roomtag--tr" />
    <div class="tv-round-main">
      <div class="tv-round-disc" aria-hidden="true">${c ? c.emoji : '⭐'}</div>
      <div class="tv-round-text">
        <span class="tv-round-kicker">Runde ${r.no} af ${r.of}</span>
        <h1 class="tv-round-name">${c ? c.name : 'Næste runde'}</h1>
        <p class="tv-round-tag">${c ? c.tagline : ''}</p>
        <div class="tv-round-meta">
          <span class="tv-round-count">${plural(r.qOf || types.length, 'spørgsmål', 'spørgsmål')}</span>
          <span class="tv-round-types" aria-label="Svarformer i runden">
            ${types.map((m, i) => html`<span key=${i} class="tv-round-type" style=${{ '--i': i }} title=${m.name}>${m.icon}</span>`)}
          </span>
        </div>
      </div>
    </div>
    ${n
      ? html`<div class="tv-jokerbar">
          <div class="tv-jokerbar-card" aria-hidden="true"><span>🃏</span><b>×2</b></div>
          <div class="tv-jokerbar-text">
            <span class="tv-jokerbar-title">Jokeren: dobbelt op i hele runden</span>
            <span class="tv-jokerbar-sub">${left ? `Sæt den nu på mobilen. ${left} ${left === 1 ? 'har' : 'har'} stadig sin joker.` : jokers.length ? 'Ingen flere jokere tilbage.' : 'Alle jokere er brugt.'}</span>
          </div>
          <div class="tv-jokers">
            ${jokers.map((pid, i) => html`<span key=${pid} class="tv-joker" style=${{ '--i': i % 8 }}>
              <span class="tv-joker-face" aria-hidden="true">🃏</span>
              <${Avatar} emoji=${byPid[pid].avatar} color=${byPid[pid].color} size=${jokers.length > 8 ? 'sm' : 'md'} />
              ${jokers.length <= 8 ? html`<span class="tv-joker-name">${byPid[pid].name}</span>` : null}
            </span>`)}
          </div>
        </div>`
      : html`<div class="tv-round-foot"><${ToastLine} text=${line} /></div>`}
    <div class="tv-fuse" aria-hidden="true"><span style=${{ transform: `scaleX(${fuse})` }}></span></div>
  </div>`;
}
