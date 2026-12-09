// SPØRGSMÅL og AFSLØRING — skallerne TvAsk/TvReveal + pointstriben / finalens indsatser.
import { html, useEffect, useMemo, useRef } from '../../vendor/preact-htm.js';
import { TvAsk, TvReveal, revealMsOf } from '../../ui/shells.js';
import { Avatar, Stamp } from '../../ui/kit.js';
import { cx, colorVar, clamp } from '../../lib/util.js';
import { num, signed } from '../../lib/format.js';
import { questionById } from '../../game/bank.js';
import { toast } from '../../game/lines.js';
import { useSince, stepOf, useOnStep, hexOf, ranksFrom, CountUp, ToastLine } from '../ui.js';

const toChip = (p) => ({ pid: p.pid, name: p.name, avatar: p.avatar, color: p.color, away: p.away });

function leaderOf(players) {
  if (!players.length || players[0].score <= 0) return null;
  if (players.length > 1 && players[1].score === players[0].score) return null;
  return players[0].pid;
}

// ----------------------------------------------------------------------------
// Spørgsmål
// ----------------------------------------------------------------------------
export function AskScene({ st, view, tv }) {
  const a = st.ask;
  const q = (view && view.question) || (a && questionById(a.id));
  const aRef = useRef(a);
  aRef.current = a;

  // Ur-lyde: 3-2-1 i optakten, tik/tak de sidste 5 sekunder, klokkeslag ved 0.
  useEffect(() => {
    let last = null;
    const id = setInterval(() => {
      const cur = aRef.current;
      if (!cur) return;
      const t = tv.now();
      let key;
      if (t < cur.startsAt) {
        const s = Math.ceil((cur.startsAt - t) / 1000);
        key = 'pre' + s;
        if (last !== null && key !== last && s <= 3) tv.sfx('tick', { volume: 0.8, pitch: 1.15 });
      } else if (t < cur.endsAt) {
        const s = Math.ceil((cur.endsAt - t) / 1000);
        key = 'run' + s;
        if (last !== null && key !== last && s <= 5) tv.sfx(s % 2 ? 'tick' : 'tock', { volume: 0.9 });
        if (last !== null && last.indexOf('pre') === 0) tv.sfx('whoosh', { volume: 0.5 });
      } else {
        key = 'end';
        if (last !== null && last !== 'end') tv.sfx('bong');
      }
      last = key;
    }, 100);
    return () => clearInterval(id);
  }, [a && a.step]);

  const players = useMemo(() => st.players.map(toChip), [st.players]);
  if (!q || !a) return html`<div class="tv-missing">Spørgsmålet mangler i banken – trykker videre …</div>`;
  const final = !!(st.round && st.round.final);
  return html`<div class=${cx('tv-ask', final && 'is-final')}>
    <${TvAsk} key=${a.id} q=${q} seed=${st.seed} startsAt=${a.startsAt} endsAt=${a.endsAt} now=${tv.now}
      round=${st.round} players=${players} answered=${view.answered} leader=${leaderOf(st.players)} ctx=${tv.ctx} />
    ${final ? html`<div class="tv-final-frame" aria-hidden="true"></div>` : null}
  </div>`;
}

// ----------------------------------------------------------------------------
// Afsløring
// ----------------------------------------------------------------------------
const STRIPE_AFTER = 2400; // ms efter faktakortet
const FINAL_AFTER = 1400;

function chipSize(n) {
  if (n <= 4) return 'xl';
  if (n <= 8) return 'lg';
  if (n <= 12) return 'md';
  if (n <= 18) return 'sm';
  return 'xs';
}

function PointChip({ p, r, before, i, size, top }) {
  const kind = r.value === null || r.value === undefined ? 'none' : r.correct ? 'right' : r.pts > 0 ? 'close' : 'wrong';
  return html`<div class=${cx('tv-pchip', `tv-pchip--${size}`, `is-${kind}`, top && 'is-top')} style=${{ '--pc': colorVar(p.color), '--i': i }}>
    <${Avatar} emoji=${p.avatar} color=${p.color} size=${size === 'xs' ? 'xs' : size === 'sm' ? 'sm' : size === 'md' ? 'md' : 'lg'} class="tv-pchip-av" />
    <span class="tv-pchip-body">
      <span class="tv-pchip-name">${p.name}</span>
      ${size !== 'xs' ? html`<span class="tv-pchip-total"><${CountUp} from=${before} to=${r.score} delay=${700 + i * 50} ms=${900} /> point</span>` : null}
    </span>
    <span class="tv-pchip-side">
      <span class=${cx('tv-pchip-pts', r.pts === 0 && 'is-zero')}>${r.pts > 0 ? '+' : ''}<${CountUp} from=${0} to=${r.pts} delay=${250 + i * 50} ms=${700} /></span>
      <span class="tv-pchip-badges">
        ${r.joker ? html`<span class="tv-badge tv-badge--joker">×2</span>` : null}
        ${r.streak >= 3 ? html`<span class="tv-badge tv-badge--streak"><span aria-hidden="true">🔥</span>${r.streak}</span>` : null}
        ${r.move > 0 ? html`<span class="tv-badge tv-badge--up">▲${r.move}</span>` : r.move < 0 ? html`<span class="tv-badge tv-badge--down">▼${-r.move}</span>` : null}
      </span>
    </span>
  </div>`;
}

function Stripe({ st, results, line }) {
  const list = useMemo(() => {
    const order = st.players.map((p) => p.pid);
    return st.players
      .filter((p) => results[p.pid])
      .slice()
      .sort((a, b) => results[b.pid].pts - results[a.pid].pts || order.indexOf(a.pid) - order.indexOf(b.pid));
  }, [results]);
  const size = chipSize(list.length);
  const topPts = list.length ? results[list[0].pid].pts : 0;
  return html`<div class=${cx('tv-stripe', `tv-stripe--${size}`)}>
    <div class="tv-stripe-chips">
      ${list.map((p, i) => {
        const r = results[p.pid];
        return html`<${PointChip} key=${p.pid} p=${p} r=${r} before=${r.score - r.pts} i=${i} size=${size} top=${topPts > 0 && r.pts === topPts} />`;
      })}
    </div>
    <${ToastLine} text=${line} class="tv-stripe-toast" delay=${900} />
  </div>`;
}

function FinalBoard({ st, view, results, el, start, tv, line }) {
  // Rækkefølgen FØR finalen (fører øverst); afsløres nedefra.
  const data = useMemo(() => {
    const pids = st.players.filter((p) => results[p.pid]).map((p) => p.pid);
    const before = {};
    pids.forEach((pid) => {
      before[pid] = results[pid].score - results[pid].pts;
    });
    const rk = ranksFrom(before, pids);
    return { order: rk.order, rank: rk.rank, before };
  }, [results]);
  const n = data.order.length;
  const gap = clamp(Math.round(5200 / Math.max(1, n)), 320, 1150);
  const revealAt = (k) => start + 700 + k * gap; // k = 0 er den nederste
  const marks = [];
  for (let k = 0; k < n; k += 1) {
    marks.push(revealAt(k) - 360);
    marks.push(revealAt(k));
  }
  const step = stepOf(el, marks);
  const shown = Math.floor((step + 1) / 2);
  const byPid = {};
  st.players.forEach((p) => {
    byPid[p.pid] = p;
  });
  useOnStep(step, (s) => {
    if (s % 2 === 0) {
      tv.sfx('drum', { volume: 0.55 });
      return;
    }
    const k = (s - 1) / 2;
    const pid = data.order[n - 1 - k];
    const r = pid && results[pid];
    if (!r) return;
    if (r.pts > 0) {
      tv.sfx('ding');
      tv.back.burst({ x: 0.2 + Math.random() * 0.6, y: 0.25 + Math.random() * 0.15, color: [hexOf(byPid[pid].color), '#FFC53D'], size: 1.1 });
    } else if (r.pts < 0) tv.sfx('buzz', { volume: 0.45 });
    else tv.sfx('pop');
  });
  // Tavlen har 25 rem i højden (minus afslutningslinjen): højst 6 store eller 8 små rækker pr. kolonne.
  const cols = n <= 6 ? 1 : n <= 12 ? 2 : n <= 24 ? 3 : 4;
  const rows = Math.ceil(n / cols);
  const wagers = (view && view.wagers) || {};
  return html`<div class=${cx('tv-finalboard', `tv-finalboard--c${cols}`)} style=${{ '--rows': rows }}>
    <div class="tv-finalboard-list">
      ${data.order.map((pid, idx) => {
        const p = byPid[pid];
        const r = results[pid];
        const k = n - 1 - idx;
        const open = k < shown;
        const bet = typeof wagers[pid] === 'number' ? wagers[pid] : Math.abs(r.pts);
        return html`<div key=${pid} class=${cx('tv-frow', open && (r.pts > 0 ? 'is-won' : r.pts < 0 ? 'is-lost' : 'is-even'), open && 'is-open')} style=${{ '--pc': colorVar(p.color) }}>
          <span class="tv-frow-rank">${data.rank[pid]}</span>
          <${Avatar} emoji=${p.avatar} color=${p.color} size=${cols > 2 ? 'xs' : 'sm'} />
          <span class="tv-frow-name">${p.name}</span>
          <span class="tv-frow-bet">${open ? (bet ? `satsede ${num(bet)}` : 'satsede intet') : ''}</span>
          <span class="tv-frow-res">${open ? (r.pts === 0 ? '±0' : signed(r.pts)) : '?'}</span>
          <span class="tv-frow-score">${num(open ? r.score : data.before[pid])}</span>
        </div>`;
      })}
    </div>
    ${shown >= n ? html`<${ToastLine} text=${line} class="tv-stripe-toast" />` : null}
  </div>`;
}

export function RevealScene({ st, view, tv }) {
  const rv = st.reveal;
  const q = (view && view.question) || (rv && questionById(rv.id));
  const el = useSince(tv.now, st.at, 100);
  const R = useMemo(() => (q ? revealMsOf(q) : 3000), [q && q.id]);
  const final = !!(st.round && st.round.final);
  const results = (rv && rv.results) || {};
  const n = Object.keys(results).length;

  // Alle spillere (også dem uden svar) — samme reference, så svarformens Reveal ikke genstarter.
  const entries = useMemo(
    () =>
      st.players
        .filter((p) => results[p.pid])
        .map((p) => {
          const r = results[p.pid];
          return { player: toChip(p), value: r.value, result: { acc: r.acc, correct: r.correct, label: r.label }, pts: r.pts, t: r.t };
        }),
    [rv],
  );
  const showFact = el >= R;
  const stripeAt = R + STRIPE_AFTER;
  const finalAt = R + FINAL_AFTER;
  const showStripe = n > 0 && !final && el >= stripeAt;
  const showFinal = n > 0 && final && el >= finalAt;
  const step = stepOf(el, [R, stripeAt]);
  useOnStep(step, (s) => {
    if (s === 0) tv.sfx('ding', { volume: 0.6 });
    if (s === 1 && showStripe) tv.sfx('tally');
  });
  const line = useMemo(() => (q ? toast(final ? 'final' : 'reveal', { state: st, view, q, seed: st.seed }) : ''), [rv && rv.step]);

  if (!q || !rv) return html`<div class="tv-missing">Spørgsmålet mangler i banken – trykker videre …</div>`;
  return html`<div class=${cx('tv-reveal', (showStripe || showFinal) && 'is-board', final && 'is-final')}>
    <${TvReveal} key=${rv.id} q=${q} seed=${st.seed} entries=${entries} round=${st.round} showFact=${showFact} ctx=${tv.ctx} />
    ${showStripe ? html`<${Stripe} st=${st} results=${results} line=${line} />` : null}
    ${showFinal ? html`<${FinalBoard} st=${st} view=${view} results=${results} el=${el} start=${finalAt} tv=${tv} line=${line} />` : null}
    ${final ? html`<div class="tv-final-frame" aria-hidden="true"></div>` : null}
    ${final && showFact && !showFinal && n ? html`<div class="tv-final-stamp"><${Stamp} tone="gold" size="lg" tilt=${-6}>Indsatserne!<//></div>` : null}
  </div>`;
}
