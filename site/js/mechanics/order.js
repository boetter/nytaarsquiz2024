// ============================================================================
// "Kransekagen" (order) — 3–5 ringe stables i rigtig rækkefølge i et kransekagetårn.
// Tårnets form ligger fast (smal top, bred bund); ringene bærer teksterne og flyttes
// ved at trække dem op/ned (de andre glider fjedrende til side) eller med ▲▼.
// value = indeks i q.items i spillerens rækkefølge fra TOP til BUND (q.items står i facit-
// rækkefølge, så det rigtige svar er [0, 1, 2, …]). Startrækkefølgen er seedet og aldrig rigtig.
// ============================================================================

import { html, useState, useEffect, useLayoutEffect, useRef, useMemo } from '../vendor/preact-htm.js';
import { defineMechanic } from './contract.js';
import { shuffledIndices } from '../lib/rng.js';
import { cx, clamp } from '../lib/util.js';
import { num } from '../lib/format.js';
import { useTimeline } from '../lib/hooks.js';
import { Avatar, FitText } from '../ui/kit.js';
import { PLAYER_COLORS } from '../game/protocol.js';

// Afsløringens tidslinje (ms)
const T_LEAD = 900;     // tårnet står blandet, så stuen kan nå at se det
const T_EACH = 980;     // pr. ring: byt plads …
const T_SETTLE = 440;   // … og så popper noten og avatarerne
const T_TAIL = 900;     // guldflaget og "Hele kagen rigtig"

const finalAt = (n) => T_LEAD + T_EACH * n + 150;

// Mobil: under denne ringhøjde (rem pr. ring) eller tårnbredde bruges den stramme udgave af ringene
const TIGHT_PITCH_REM = 3.8;   // under 3,8 rem kan to linjer ikke stå under den brede glasur
const TIGHT_WIDTH_REM = 19.5;

/** Startrækkefølgen (top → bund): seedet blanding, men aldrig den rigtige. */
export function startOrder(q, seed) {
  const o = shuffledIndices(q.items.length, seed + ':' + q.id);
  if (o.every((v, i) => v === i)) o.push(o.shift());
  return o;
}

/** Er v en gyldig permutation af 0..n-1? */
export function validOrder(v, n) {
  if (!Array.isArray(v) || v.length !== n) return false;
  const seen = new Array(n).fill(false);
  for (const x of v) {
    if (!Number.isInteger(x) || x < 0 || x >= n || seen[x]) return false;
    seen[x] = true;
  }
  return true;
}

function move(arr, from, to) {
  const out = arr.slice();
  const [x] = out.splice(from, 1);
  out.splice(to, 0, x);
  return out;
}

const hexOf = (name) => {
  const c = PLAYER_COLORS.find((p) => p.name === name);
  return c ? c.hex : '#FFC53D';
};

// ---------------------------------------------------------------------------
// Fælles dele
// ---------------------------------------------------------------------------
/** Lille dannebrog på en pind (papirflag). gold = sejrsflaget. */
function Flag({ gold, wave = true, class: cls }) {
  return html`<span class=${cx('m-order-flag', gold && 'is-gold', wave && 'is-wave', cls)} aria-hidden="true">
    <span class="m-order-flag-pole"></span>
    <span class="m-order-flag-cloth"></span>
  </span>`;
}

/** Etiket for tårnets ende (q.top / q.bottom). */
function EndLabel({ dir, children }) {
  return html`<span class=${cx('m-order-end', `is-${dir}`)}>
    <span class="m-order-end-arrow" aria-hidden="true">${dir === 'top' ? '▲' : '▼'}</span>${children}
  </span>`;
}

/**
 * Én ring i tårnet. Ligger i en "plads" (slot), der bestemmer højde, bredde og position;
 * selve ringen (papirbåndet med glasur) bor indeni, så løft/skala ikke kæmper med flytningen.
 */
function Ring({ item, text, slot, n, dy = 0, lifted, dim, set, maxRem, minRem, tol, children, before, ...rest }) {
  const f = n > 1 ? slot / (n - 1) : 1;
  return html`<div class=${cx('m-order-slot', lifted && 'is-lifted', dim && 'is-dim', set && 'is-set')}
      data-item=${item}
      style=${{ '--slot': slot, '--f': f.toFixed(4), '--dy': dy + 'px', zIndex: lifted ? 40 : 20 - slot }} ...${rest}>
    <div class="m-order-ring">
      <span class="m-order-skin" aria-hidden="true"><span class="m-order-icing"></span></span>
      ${before}
      <${FitText} max=${maxRem} min=${minRem} tol=${tol} class="m-order-text">${text}<//>
      ${children}
    </div>
  </div>`;
}

// ---------------------------------------------------------------------------
// Mobil
// ---------------------------------------------------------------------------
function Input({ q, seed, value, onChange, locked, ctx }) {
  const n = q.items.length;
  const init = useMemo(() => startOrder(q, seed), [q.id, seed]);
  const [order, setOrder] = useState(() => (validOrder(value, n) ? value.slice() : init));
  const [drag, setDrag] = useState(null); // { item, from, to, dy }
  const touched = useRef(validOrder(value, n));
  const stackRef = useRef(null);
  const st = useRef(null);
  const orderRef = useRef(order);
  orderRef.current = order;

  // Kladde udefra (fx genindlæsning eller låst svar)
  useEffect(() => {
    if (validOrder(value, n) && value.join() !== orderRef.current.join()) {
      setOrder(value.slice());
      touched.current = true;
    }
  }, [value ? value.join() : '']);

  const commit = (next) => {
    setOrder(next);
    touched.current = true;
    onChange(next.slice());
  };
  // Første berøring melder rækkefølgen som kladde (så man kan låse startrækkefølgen).
  const touch = () => {
    if (touched.current) return;
    touched.current = true;
    onChange(orderRef.current.slice());
  };

  const nudge = (item, dir) => {
    if (locked) return;
    const cur = orderRef.current;
    const from = cur.indexOf(item);
    const to = from + dir;
    if (to < 0 || to >= n) return;
    ctx.buzz(10);
    commit(move(cur, from, to));
  };

  const onPointerDown = (e) => {
    if (locked || st.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.target.closest('button')) return;
    const slotEl = e.target.closest('[data-item]');
    const stack = stackRef.current;
    if (!slotEl || !stack) return;
    const item = Number(slotEl.getAttribute('data-item'));
    const from = orderRef.current.indexOf(item);
    st.current = { id: e.pointerId, y0: e.clientY, item, from, to: from, pitch: stack.clientHeight / n };
    try {
      stack.setPointerCapture(e.pointerId);
    } catch (err) {
      /* ældre browsere */
    }
    touch();
    ctx.buzz(8);
    setDrag({ item, from, to: from, dy: 0 });
  };
  const onPointerMove = (e) => {
    const s = st.current;
    if (!s || e.pointerId !== s.id) return;
    const lo = -s.from * s.pitch - s.pitch * 0.35;
    const hi = (n - 1 - s.from) * s.pitch + s.pitch * 0.35;
    const dy = clamp(e.clientY - s.y0, lo, hi);
    const to = clamp(Math.round(s.from + dy / s.pitch), 0, n - 1);
    if (to !== s.to) {
      s.to = to;
      ctx.buzz(6);
    }
    setDrag({ item: s.item, from: s.from, to, dy });
  };
  const onPointerEnd = (e) => {
    const s = st.current;
    if (!s || e.pointerId !== s.id) return;
    st.current = null;
    try {
      const stack = stackRef.current;
      if (stack && stack.hasPointerCapture && stack.hasPointerCapture(e.pointerId)) stack.releasePointerCapture(e.pointerId);
    } catch (err) {
      /* ignorér */
    }
    if (s.to !== s.from) {
      ctx.buzz(12);
      commit(move(orderRef.current, s.from, s.to));
    }
    setDrag(null);
  };

  const onKey = (item) => (e) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      touch();
      nudge(item, -1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      touch();
      nudge(item, 1);
    } else if (e.key === ' ' || e.key === 'Enter') {
      touch();
    }
  };

  // Lav eller meget smal skærm (fx en lille telefon med browserens bjælker fremme): ringene
  // bliver lave. Så strammes glasur og luft, så selv de længste tekster kan stå der i to linjer.
  const [tight, setTight] = useState(false);
  useLayoutEffect(() => {
    const el = stackRef.current;
    if (!el) return undefined;
    const measure = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      if (el.clientHeight > 0) setTight(el.clientHeight / n < TIGHT_PITCH_REM * rem || el.clientWidth < TIGHT_WIDTH_REM * rem);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [n]);

  const shown = drag ? move(order, drag.from, drag.to) : order;
  const pitch = st.current ? st.current.pitch : 0;
  const longest = Math.max(...q.items.map((it) => it.t.length));

  return html`<div class=${cx('m-order-in', locked && 'is-locked', drag && 'is-dragging', longest > (tight ? 24 : 34) && 'is-long', tight && 'is-tight')} style=${{ '--n': n }}>
    <div class="m-order-head">
      <${EndLabel} dir="top">${q.top}<//>
      <${Flag} />
    </div>
    <div class="m-order-stack k-drag" ref=${stackRef}
        onPointerDown=${onPointerDown} onPointerMove=${onPointerMove} onPointerUp=${onPointerEnd} onPointerCancel=${onPointerEnd}>
      ${q.items.map((it, item) => {
        const slot = shown.indexOf(item);
        const isDrag = drag && drag.item === item;
        const dy = isDrag ? drag.dy - (drag.to - drag.from) * pitch : 0;
        return html`<${Ring} key=${item} item=${item} text=${it.t} slot=${slot} n=${n} dy=${dy} lifted=${isDrag}
            maxRem=${1.3} minRem=${tight ? 0.72 : 0.82} tol=${0.04} tabIndex=${locked ? -1 : 0} onKeyDown=${onKey(item)}
            aria-label=${`${it.t}, plads ${slot + 1} af ${n}`}>
          <span class="m-order-btns">
            <button type="button" class="m-order-btn" aria-label="Flyt op" disabled=${locked || slot === 0}
              onClick=${() => { touch(); nudge(item, -1); }}>▲</button>
            <button type="button" class="m-order-btn" aria-label="Flyt ned" disabled=${locked || slot === n - 1}
              onClick=${() => { touch(); nudge(item, 1); }}>▼</button>
          </span>
        <//>`;
      })}
    </div>
    <div class="m-order-plate"><${EndLabel} dir="bottom">${q.bottom}<//></div>
  </div>`;
}

/** Mit tårn i lille format (ringene bærer deres rigtige nummer, ✓/✗) ud for facit med noter. */
function Mine({ q, value }) {
  const n = q.items.length;
  const mine = validOrder(value, n) ? value : null;
  return html`<div class=${cx('m-order-mine', n > 4 && 'is-many')}>
    <span class="m-order-mine-label">Dit tårn</span>
    <span class="m-order-mine-label">Rigtig rækkefølge</span>
    ${q.items.map((it, k) => {
      const mi = mine ? mine[k] : null;
      const ok = mi === k;
      const f = n > 1 ? k / (n - 1) : 1;
      return [
        html`<div key=${'m' + k} class="m-order-mini-cell">
          <div class=${cx('m-order-mini-ring', mine ? (ok ? 'is-ok' : 'is-bad') : 'is-none')} style=${{ '--f': f }}>
            <span class="m-order-mini-num">${mine ? mi + 1 : '?'}</span>
            ${mine ? html`<span class="m-order-mini-mark" aria-hidden="true">${ok ? '✓' : '✗'}</span>` : null}
          </div>
        </div>`,
        html`<div key=${'f' + k} class=${cx('m-order-facit-row', mine && (ok ? 'is-ok' : 'is-bad'))}>
          <span class="m-order-facit-num">${k + 1}</span>
          <span class="m-order-facit-text">${it.t}${it.note ? html` <span class="m-order-facit-note">${it.note}</span>` : null}</span>
        </div>`,
      ];
    })}
  </div>`;
}

// ---------------------------------------------------------------------------
// TV
// ---------------------------------------------------------------------------
function Stage({ q, seed }) {
  const n = q.items.length;
  const order = useMemo(() => startOrder(q, seed), [q.id, seed]);
  const longest = Math.max(...q.items.map((it) => it.t.length));
  // Storskærmen har bredden, men ikke højden: enderne står ud for top- og bundringen.
  return html`<div class=${cx('m-order-board', 'is-stage', longest > 34 && 'is-long')} style=${{ '--n': n }}>
    <div class="m-order-tower">
      <div class="m-order-head"><${Flag} /></div>
      <div class="m-order-stack">
        <span class="m-order-side is-top"><${EndLabel} dir="top">${q.top}<//></span>
        <span class="m-order-side is-bottom"><${EndLabel} dir="bottom">${q.bottom}<//></span>
        ${q.items.map((it, item) => html`<${Ring} key=${item} item=${item} text=${it.t} slot=${order.indexOf(item)} n=${n}
          maxRem=${2.6} minRem=${1.15} />`)}
      </div>
      <div class="m-order-plate"></div>
    </div>
  </div>`;
}

function Reveal({ q, seed, entries, ctx }) {
  const n = q.items.length;
  const start = useMemo(() => startOrder(q, seed), [q.id, seed]);
  // Trin: [byt 0, sæt 0, byt 1, sæt 1, …, finale]
  const marks = useMemo(() => {
    const m = [];
    for (let k = 0; k < n; k += 1) {
      m.push(T_LEAD + k * T_EACH);
      m.push(T_LEAD + k * T_EACH + T_SETTLE);
    }
    m.push(finalAt(n));
    return m;
  }, [n]);
  const tl = useTimeline(marks);
  const last = marks.length - 1;
  const step = ctx.reducedMotion ? last : tl;
  const flagRef = useRef(null);

  // Rækkefølgen efter de byt, der er sket indtil nu (fra toppen og ned)
  const { order, moved } = useMemo(() => {
    let o = start.slice();
    const mv = [];
    for (let k = 0; k < n; k += 1) {
      if (step < 2 * k) break;
      const j = o.indexOf(k);
      mv.push(j !== k);
      if (j !== k) {
        const tmp = o[k];
        o[k] = k;
        o[j] = tmp;
      }
    }
    return { order: o, moved: mv };
  }, [step, start.join()]);
  const settled = (k) => step >= 2 * k + 1;
  const final = step >= last;

  const answered = entries.filter((e) => validOrder(e.value, n));
  const missing = entries.filter((e) => e.value === null || e.value === undefined);
  const perfect = answered.filter((e) => e.value.every((v, k) => v === k));
  const dense = answered.length > 10;

  useEffect(() => {
    if (step < 0) return;
    if (step === last) {
      if (perfect.length) {
        ctx.sfx('fanfare');
        const el = flagRef.current;
        if (el && typeof window !== 'undefined') {
          const r = el.getBoundingClientRect();
          const x = (r.left + r.width / 2) / window.innerWidth;
          const y = (r.top + r.height / 2) / window.innerHeight;
          ctx.fx.burst({ x, y, color: ['#FFC53D', '#FFE08F', '#FF4F6D'], size: 1.2, shape: 'peony' });
          ctx.fx.confetti({ x, y, count: Math.min(220, 80 + perfect.length * 14), colors: perfect.map((e) => hexOf(e.player.color)) });
        }
      } else ctx.sfx('drum');
      return;
    }
    const k = step >> 1;
    if (step % 2 === 0) {
      if (moved[k]) ctx.sfx('swipe');
    } else ctx.sfx(k === n - 1 ? 'ding' : 'pop');
  }, [step]);

  const longest = Math.max(...q.items.map((it) => it.t.length));
  return html`<div class=${cx('m-order-board', 'is-reveal', final && 'is-final', longest > 34 && 'is-long', dense && 'is-dense')} style=${{ '--n': n }}>
    <div class="m-order-tower">
      <div class="m-order-head">
        <${EndLabel} dir="top">${q.top}<//>
        <span ref=${flagRef} class="m-order-flag-wrap"><${Flag} gold=${final} /></span>
      </div>
      <div class="m-order-stack">
        ${q.items.map((it, item) => {
          const slot = order.indexOf(item);
          const set = settled(item) && slot === item;
          const lifting = step === 2 * item && moved[item];
          return html`<${Ring} key=${item} item=${item} text=${it.t} slot=${slot} n=${n} set=${set} dim=${!set && !lifting} lifted=${lifting}
              maxRem=${2.3} minRem=${1.3}
              before=${it.note ? html`<span class=${cx('m-order-note', set && 'is-in')}><span class="m-order-note-pick"></span><span class="m-order-note-tag">${it.note}</span></span>` : null} />`;
        })}
        ${answered.length ? html`<span class=${cx('m-order-tray-head', settled(0) && 'is-in')}>Havde den på plads</span>` : null}
        ${q.items.map((it, k) => {
          const who = answered.filter((e) => e.value[k] === k);
          const show = settled(k);
          const cap = dense ? 14 : 8;
          return html`<div key=${'t' + k} class=${cx('m-order-tray', show && 'is-in')} style=${{ '--slot': k }}>
            ${show ? html`
              ${who.slice(0, cap).map((e, i) => html`<${Avatar} key=${e.player.pid} emoji=${e.player.avatar} color=${e.player.color}
                size=${dense ? 'xs' : answered.length > 6 ? 'sm' : 'md'} class="m-order-ava" style=${{ animationDelay: Math.round(i * Math.min(60, 420 / Math.max(1, who.length))) + 'ms' }} title=${e.player.name} />`)}
              ${who.length > cap ? html`<span class="m-order-more">+${who.length - cap}</span>` : null}
              ${answered.length ? html`<span class=${cx('m-order-count', !who.length && 'is-zero')}>${who.length ? num(who.length) : 'Ingen'}</span>` : null}
            ` : null}
          </div>`;
        })}
      </div>
      <div class="m-order-plate"><${EndLabel} dir="bottom">${q.bottom}<//></div>
    </div>
    <div class=${cx('m-order-verdict', final && 'is-in')}>
      ${perfect.length
        ? html`<span class="m-order-verdict-label">Hele kagen rigtig:</span>
            ${perfect.slice(0, perfect.length > 8 ? 18 : 8).map((e) => html`<span key=${e.player.pid} class="m-order-verdict-p">
              <${Avatar} emoji=${e.player.avatar} color=${e.player.color} size=${perfect.length > 8 ? 'xs' : 'sm'} title=${e.player.name} />
              ${perfect.length <= 8 ? html`<span>${e.player.name}</span>` : null}
            </span>`)}
            ${perfect.length > 18 ? html`<span class="m-order-more">+${perfect.length - 18}</span>` : null}`
        : html`<span class="m-order-verdict-label">${answered.length ? 'Ingen havde hele kagen rigtig. Den smager lige godt.' : 'Sådan skal kransekagen stå.'}</span>`}
      ${missing.length ? html`<span class="m-order-missing"><span>Intet svar:</span>
        ${missing.map((e) => html`<${Avatar} key=${e.player.pid} emoji=${e.player.avatar} color=${e.player.color} size="xs" title=${e.player.name} />`)}
      </span>` : null}
    </div>
  </div>`;
}

export default defineMechanic({
  type: 'order',
  name: 'Kransekagen',
  icon: '🍰',
  verb: 'Stabl ringene i rigtig rækkefølge',
  seconds: 35,
  secondsFor: (q) => 20 + 3 * q.items.length,
  autoLock: false,
  lockLabel: 'Lås kransekagen',
  revealMs: finalAt(5) + T_TAIL,
  revealMsFor: (q) => finalAt(q.items.length) + T_TAIL,
  Input,
  Stage,
  Reveal,
  Mine,
});
