// ============================================================================
// "Raketten" (slider) — gæt et tal ved at trække en papirraket op ad en lodret skala.
//   Mobil:  træk hvor som helst på fladen = raketten flytter sig RELATIVT med fingeren
//           (langsomt træk = fint, hurtigt træk = groft), tryk på skalaen = hop dertil,
//           − / + = ét trin (hold nede = gentag, accelererende). Tastatur: pile, PgUp/PgDn, Home/End.
//   TV:     skalaen stort, et "?" hvor tallet skal stå, og en række raketter, hvis lunter tændes.
//   Afsløring: alle raketter stiger til deres bud og springer → facit-linjen i guld →
//           "Tættest på" / "Længst væk".
// value = tallet (snappet til q.step, inden for q.min..q.max).
// ============================================================================

import { html, useState, useEffect, useLayoutEffect, useRef, useMemo } from '../vendor/preact-htm.js';
import { defineMechanic } from './contract.js';
import { cx, clamp, colorVar, CONFETTI } from '../lib/util.js';
import { num } from '../lib/format.js';
import { usePointerDrag, useTimeline } from '../lib/hooks.js';
import { rngFrom } from '../lib/rng.js';
import { Avatar } from '../ui/kit.js';
import { PLAYER_COLORS } from '../game/protocol.js';

const SECONDS = 25;

// ---------------------------------------------------------------------------
// Tal og skala
// ---------------------------------------------------------------------------
const decimalsOf = (x) => {
  const s = String(x);
  const i = s.indexOf('.');
  return i === -1 ? 0 : s.length - i - 1;
};

/** Antal decimaler, skalaens værdier har (fx step 0,1 → 1). */
export function scaleDecimals(q) {
  return Math.min(3, Math.max(decimalsOf(q.step), decimalsOf(q.min)));
}

/** Snap til nærmeste gyldige værdi (inden for min–max, på et helt antal step fra min). */
export function snapValue(q, v) {
  const n = Math.round((v - q.min) / q.step);
  const s = clamp(q.min + n * q.step, q.min, q.max);
  return Number(s.toFixed(scaleDecimals(q)));
}

const stepsOf = (q) => Math.max(1, Math.round((q.max - q.min) / q.step));
const posOf = (q, v) => clamp((v - q.min) / (q.max - q.min), 0, 1);

/** Ligner skalaen årstal? (ingen enhed, hele tal mellem 1000 og 2200 → ingen tusindtalspunktum) */
const isYearScale = (q) => !q.unit && q.step >= 1 && q.min >= 1000 && q.max <= 2200;

/**
 * Dansk tal til skalaen: årstal uden punktum, ellers num().
 * @param {Object} q @param {number} v @param {boolean} [fixed] fast antal decimaler (det store tal)
 */
export function fmt(q, v, fixed) {
  if (isYearScale(q)) return String(Math.round(v));
  return fixed ? num(v, scaleDecimals(q)) : num(v);
}

/** Tal + enhed (som withUnit, men med årstal-reglen). */
export function fmtUnit(q, v) {
  const isKr = q.unit && /kr\.?$/.test(q.unit);
  const s = isKr && Math.round(v) !== v ? num(v, 2) : fmt(q, v);
  return q.unit ? s + ' ' + q.unit : s;
}

/** Afstand som "3 fra" (uden enhed, med skalaens decimaler). */
function fmtDiff(q, d) {
  return num(Number(d.toFixed(scaleDecimals(q))));
}

/**
 * Pæne streger til skalaen: store (med tal) og små.
 * @returns {{ major: number[], minor: number[], labels: number[] }}
 */
export function niceTicks(q, target = 5) {
  const range = q.max - q.min;
  const raw = range / target;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const cands = [1, 2, 5, 10].map((c) => c * p);
  if (p >= 10) cands.push(2.5 * p);
  let major = cands[0];
  for (const c of cands) if (Math.abs(Math.log(c / raw)) < Math.abs(Math.log(major / raw))) major = c;
  // Det store interval skal kunne rammes med step (ellers står der tal, man ikke kan vælge).
  if (Math.abs(major / q.step - Math.round(major / q.step)) > 1e-6) major = Math.max(q.step, Math.round(major / q.step) * q.step);
  const lead = Number((major / Math.pow(10, Math.floor(Math.log10(major)))).toFixed(2));
  let minor = major / (lead === 2 ? 4 : 5);
  if (minor < q.step - 1e-9 || Math.abs(minor / q.step - Math.round(minor / q.step)) > 1e-6) minor = major;
  const dec = Math.min(4, scaleDecimals(q) + 2);
  const round = (x) => Number(x.toFixed(dec));
  const majors = [];
  for (let v = Math.ceil(q.min / major - 1e-9) * major; v <= q.max + 1e-9; v += major) majors.push(round(v));
  const minors = [];
  if (minor < major) {
    for (let v = Math.ceil(q.min / minor - 1e-9) * minor; v <= q.max + 1e-9; v += minor) {
      const r = round(v);
      if (!majors.some((m) => Math.abs(m - r) < minor / 2)) minors.push(r);
    }
  }
  // Tal: alle store streger + min og max; drop store streger, der står for tæt på enderne.
  const labels = majors.filter((v) => (v - q.min) >= major * 0.55 - 1e-9 && (q.max - v) >= major * 0.55 - 1e-9);
  labels.unshift(q.min);
  labels.push(q.max);
  const ends = [q.min, q.max];
  for (const e of ends) if (!majors.some((m) => Math.abs(m - e) < 1e-9)) majors.push(e);
  return { major: majors, minor: minors, labels };
}

/** Størrelsesklasse for det store tal ud fra det længste tal på skalaen. */
function lenClass(q) {
  const longest = Math.max(fmt(q, q.min, true).length, fmt(q, q.max, true).length);
  return longest <= 3 ? 'is-len-s' : longest <= 4 ? 'is-len-m' : 'is-len-l';
}

const hexOf = (name) => {
  const c = PLAYER_COLORS.find((x) => x.name === name);
  return c ? c.hex : '#FFC53D';
};

// ---------------------------------------------------------------------------
// Raketten (SVG): kegle i guld, rør i farve med papirbånd, finner, pind og lunte.
// Næsen (spidsen) er aflæsningspunktet: den sidder øverst i SVG'en.
// ---------------------------------------------------------------------------
function Rocket({ color = 'var(--c-red)', lit, short, class: cls }) {
  const h = short ? 86 : 124;
  return html`<svg class=${cx('m-slider-rocket', lit && 'is-lit', cls)} viewBox=${`0 0 44 ${h}`} aria-hidden="true" style=${{ '--rc': color }}>
    <rect x="20.4" y="60" width="3.2" height=${h - 62} rx="1.6" class="m-slider-rk-stick" />
    <path d="M9.5 45 L1.5 63 Q1 67.5 5 66.5 L9.5 62 Z" class="m-slider-rk-fin" />
    <path d="M34.5 45 L42.5 63 Q43 67.5 39 66.5 L34.5 62 Z" class="m-slider-rk-fin" />
    <rect x="9" y="23" width="26" height="41" rx="3" class="m-slider-rk-body" />
    <rect x="9" y="32" width="26" height="8" class="m-slider-rk-band" />
    <circle cx="16" cy="36" r="1.6" class="m-slider-rk-dot" />
    <circle cx="22" cy="36" r="1.6" class="m-slider-rk-dot" />
    <circle cx="28" cy="36" r="1.6" class="m-slider-rk-dot" />
    <rect x="9" y="52" width="26" height="3.4" class="m-slider-rk-band2" />
    <path d="M9 24.5 C 10 14, 16 6, 22 1.5 C 28 6, 34 14, 35 24.5 Z" class="m-slider-rk-cone" />
    <path d="M14 64 q -4.5 3 -1 6.5 q 3 3 -1.4 6.5" class="m-slider-rk-fuse" />
    <circle cx="11.6" cy="77" r="3.8" class="m-slider-rk-spark" />
  </svg>`;
}

/** Lille stjerne-brag (SVG) til afsløringen og den låste mobil. */
function Star({ color = 'var(--gold)', class: cls, style }) {
  const rays = [];
  for (let i = 0; i < 8; i += 1) {
    const a = (i * Math.PI) / 4;
    const r0 = i % 2 ? 7 : 6;
    const r1 = i % 2 ? 15 : 19;
    rays.push(html`<line key=${i} x1=${(Math.cos(a) * r0).toFixed(2)} y1=${(Math.sin(a) * r0).toFixed(2)} x2=${(Math.cos(a) * r1).toFixed(2)} y2=${(Math.sin(a) * r1).toFixed(2)} />`);
  }
  return html`<svg class=${cx('m-slider-star', cls)} viewBox="-20 -20 40 40" aria-hidden="true" style=${Object.assign({ '--sc': color }, style || {})}>
    <g class="m-slider-star-rays">${rays}</g>
  </svg>`;
}

// ---------------------------------------------------------------------------
// Fælles hjælpere til mobil
// ---------------------------------------------------------------------------
function useBoxHeight(ref) {
  const [h, setH] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const read = () => setH(el.clientHeight);
    read();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', read);
      return () => window.removeEventListener('resize', read);
    }
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return h;
}

/** Hold-nede-gentagelse: fn(n) kaldes straks, så efter 380 ms og derefter hurtigere og hurtigere. */
function useRepeat(fn) {
  const timer = useRef(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const stop = () => {
    clearTimeout(timer.current);
    timer.current = 0;
  };
  const start = () => {
    stop();
    let n = 0;
    const tick = () => {
      const go = fnRef.current(n);
      n += 1;
      if (go === false) return stop();
      timer.current = setTimeout(tick, n === 1 ? 380 : Math.max(32, 130 - n * 7));
      return undefined;
    };
    tick();
  };
  useEffect(() => stop, []);
  return { start, stop };
}

/** Under ca. så mange px pr. trin bliver langsomt træk finere end fingeren (præcision). */
const FINE_PX = 7;

// ---------------------------------------------------------------------------
// Mobil: affyringsrampen
// ---------------------------------------------------------------------------
function Input({ q, value, onChange, locked, ctx }) {
  const has = typeof value === 'number' && Number.isFinite(value);
  const [v, setV] = useState(has ? snapValue(q, value) : null);
  const [dragging, setDragging] = useState(false);
  const [launch, setLaunch] = useState(false);
  const wasLocked = useRef(locked);
  const scaleRef = useRef(null);
  const rootRef = useRef(null);
  const tagRef = useRef(null);
  const footRef = useRef(null);
  const H = useBoxHeight(scaleRef);
  const rootH = useBoxHeight(rootRef);
  const drag = useRef(null);
  const lastTick = useRef({ t: 0, k: null });
  const vRef = useRef(v);
  vRef.current = v;

  const ticks = useMemo(() => niceTicks(q), [q.id, q.min, q.max, q.step]);
  const steps = stepsOf(q);
  const range = q.max - q.min;
  const minorStep = ticks.minor.length ? ticks.minor.length > 1 ? Math.abs(ticks.minor[1] - ticks.minor[0]) : range : range / 5;

  // Kladde udefra (fx genindlæsning)
  useEffect(() => {
    if (typeof value === 'number' && value !== vRef.current) setV(snapValue(q, value));
  }, [value]);

  // Låst: raketten fyres af (kun når det sker, mens vi ser på — ikke ved genindlæsning)
  useEffect(() => {
    if (locked && !wasLocked.current && vRef.current !== null) {
      setLaunch(true);
      ctx.sfx('launch');
    }
    wasLocked.current = locked;
  }, [locked]);

  const commit = (next, feel = true) => {
    const s = snapValue(q, next);
    if (s === vRef.current) return false;
    vRef.current = s;
    setV(s);
    onChange(s);
    if (feel) {
      // haptik ved hver lille streg (ikke hvert trin, det bliver en summen ved 2000 trin)
      const k = Math.floor((s - q.min) / minorStep + 1e-9);
      const now = typeof performance !== 'undefined' ? performance.now() : 0;
      if (k !== lastTick.current.k && now - lastTick.current.t > 45) {
        lastTick.current = { t: now, k };
        ctx.buzz(6);
        ctx.sfx('tick');
      }
    }
    return true;
  };

  const nudge = (dir, mult = 1) => {
    if (locked) return false;
    const base = vRef.current === null ? (dir > 0 ? q.min : q.min + q.step) : vRef.current;
    const changed = commit(base + dir * q.step * mult, false);
    if (changed) ctx.buzz(8);
    const cur = vRef.current;
    return changed && !(dir > 0 ? cur >= q.max : cur <= q.min);
  };

  const plus = useRepeat((n) => nudge(1, n < 10 ? 1 : n < 26 ? (steps > 300 ? 5 : steps > 60 ? 2 : 1) : steps > 600 ? 25 : steps > 300 ? 10 : steps > 60 ? 4 : 1));
  const minus = useRepeat((n) => nudge(-1, n < 10 ? 1 : n < 26 ? (steps > 300 ? 5 : steps > 60 ? 2 : 1) : steps > 600 ? 25 : steps > 300 ? 10 : steps > 60 ? 4 : 1));

  const valueAtY = (clientY) => {
    const el = scaleRef.current;
    if (!el) return q.min;
    const r = el.getBoundingClientRect();
    const p = clamp(1 - (clientY - r.top) / Math.max(1, r.height), 0, 1);
    return q.min + p * range;
  };

  const handlers = usePointerDrag({
    disabled: locked,
    onStart: (i, e) => {
      if (e.target && e.target.closest && e.target.closest('.m-slider-btn')) return false;
      drag.current = { acc: vRef.current === null ? q.min : vRef.current, ly: i.y, moved: false };
      return undefined;
    },
    onMove: (i) => {
      const s = drag.current;
      if (!s) return;
      const ddy = i.y - s.ly;
      s.ly = i.y;
      if (!s.moved) {
        if (Math.abs(i.dy) < 5) return;
        s.moved = true;
        setDragging(true);
      }
      const h = Math.max(60, H || 300);
      const pxPerStep = h / steps;
      let g = 1;
      if (pxPerStep < FINE_PX) {
        // langsomt træk: FINE_PX pr. trin; hurtigt træk: fingeren følger skalaen 1:1
        const slow = pxPerStep / FINE_PX;
        const k = clamp((Math.abs(i.vy) - 0.06) / 0.55, 0, 1);
        g = slow + (1 - slow) * k;
      }
      s.acc = clamp(s.acc - ddy * (range / h) * g, q.min, q.max);
      commit(s.acc);
    },
    onEnd: (i) => {
      const s = drag.current;
      drag.current = null;
      setDragging(false);
      if (!s || i.cancelled) return;
      if (!s.moved && i.dt < 600) {
        // tryk = hop dertil
        commit(valueAtY(i.y), false);
        ctx.buzz(10);
        ctx.sfx('pop');
      }
    },
  });

  const onKey = (e) => {
    if (locked) return;
    const big = Math.max(q.step, minorStep);
    const cur = vRef.current === null ? q.min : vRef.current;
    let next = null;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') next = vRef.current === null ? q.min + q.step : cur + q.step;
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') next = cur - q.step;
    else if (e.key === 'PageUp') next = cur + big;
    else if (e.key === 'PageDown') next = cur - big;
    else if (e.key === 'Home') next = q.min;
    else if (e.key === 'End') next = q.max;
    if (next === null) return;
    e.preventDefault();
    if (!commit(next, false) && vRef.current === null) commit(q.min, false);
  };

  const btnProps = (rep, dir) => ({
    onPointerDown: (e) => {
      if (locked) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.stopPropagation();
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) { /* ældre browsere */ }
      rep.start();
    },
    onPointerUp: rep.stop,
    onPointerCancel: rep.stop,
    onLostPointerCapture: rep.stop,
    onContextMenu: (e) => e.preventDefault(),
    // tastatur (Enter/mellemrum) giver et klik uden pointer: ét trin
    onClick: (e) => { if (e.detail === 0) nudge(dir); },
  });

  const pos = v === null ? 0 : posOf(q, v);
  const y = (1 - pos) * H;
  // Tallet følger raketten, men holder sig fri af knapperne og kanterne.
  const tagH = tagRef.current ? tagRef.current.offsetHeight : 80;
  const footH = footRef.current ? footRef.current.offsetHeight + 12 : 70;
  const scaleTop = scaleRef.current && rootRef.current ? scaleRef.current.getBoundingClientRect().top - rootRef.current.getBoundingClientRect().top : 16;
  const tagY = clamp(scaleTop + y - tagH / 2, 0, Math.max(0, rootH - footH - tagH));
  const tagPoint = clamp(scaleTop + y - tagY, 10, tagH - 10);

  return html`<div ref=${rootRef}
      class=${cx('m-slider-in', 'k-drag', lenClass(q), v === null && 'is-empty', dragging && 'is-dragging', locked && 'is-locked', launch && 'is-launched')}
      tabindex=${locked ? -1 : 0} role="slider" aria-label="Dit bud"
      aria-valuemin=${q.min} aria-valuemax=${q.max} aria-valuenow=${v === null ? undefined : v}
      aria-valuetext=${v === null ? 'Intet bud endnu' : fmtUnit(q, v)}
      onKeyDown=${onKey} ...${handlers}>
    <div class="m-slider-ruler" aria-hidden="true">
      <div class="m-slider-scale">
        ${ticks.minor.map((t) => html`<span key=${'n' + t} class="m-slider-tick" style=${{ bottom: posOf(q, t) * 100 + '%' }}></span>`)}
        ${ticks.major.map((t) => html`<span key=${'j' + t} class="m-slider-tick is-major" style=${{ bottom: posOf(q, t) * 100 + '%' }}></span>`)}
        ${ticks.labels.map((t) => html`<span key=${'l' + t} class="m-slider-label" style=${{ bottom: posOf(q, t) * 100 + '%' }}>${fmt(q, t)}</span>`)}
      </div>
    </div>
    <div class="m-slider-track" aria-hidden="true">
      <div class="m-slider-scale" ref=${scaleRef}>
        <span class="m-slider-groove"></span>
        <span class="m-slider-trail" style=${{ transform: `scaleY(${pos})` }}></span>
        ${v !== null ? html`<span class="m-slider-mark" style=${{ transform: `translateY(${y}px)` }}></span>` : null}
        ${launch ? html`<span class="m-slider-burst" style=${{ top: y + 'px' }}>
          <${Star} class="m-slider-lockstar" />
          <span class="m-slider-sparks">${[0, 1, 2, 3, 4, 5].map((k) => html`<i key=${k} style=${{ '--k': k }}></i>`)}</span>
        </span>` : null}
        <div class="m-slider-mover" style=${{ transform: `translateY(${y}px)` }}>
          <${Rocket} short lit=${v !== null && !locked} color="var(--c-red)" />
        </div>
        ${v === null && !locked ? html`<span class="m-slider-hint">↑</span>` : null}
      </div>
    </div>
    <div class="m-slider-side">
      <div class="m-slider-tag" ref=${tagRef} style=${{ transform: `translateY(${tagY}px)`, '--pt': tagPoint + 'px' }} aria-hidden="true">
        ${v === null
          ? html`<span class="m-slider-tag-num is-q">?</span><span class="m-slider-tag-unit">Træk raketten</span>`
          : html`<span class="m-slider-tag-num">${fmt(q, v, true)}</span>${q.unit ? html`<span class="m-slider-tag-unit">${q.unit}</span>` : null}`}
      </div>
      <div class="m-slider-foot" ref=${footRef}>
        <button type="button" class="m-slider-btn is-minus" disabled=${locked || (v !== null && v <= q.min)} aria-label="Ét trin ned" ...${btnProps(minus, -1)}>
          <span aria-hidden="true">−</span>
        </button>
        <button type="button" class="m-slider-btn is-plus" disabled=${locked || (v !== null && v >= q.max)} aria-label="Ét trin op" ...${btnProps(plus, 1)}>
          <span aria-hidden="true">+</span>
        </button>
      </div>
    </div>
  </div>`;
}

// ---------------------------------------------------------------------------
// Mobil: "sådan gik det"
// ---------------------------------------------------------------------------
function Mine({ q, value }) {
  const has = typeof value === 'number' && Number.isFinite(value);
  const d = has ? Math.abs(value - q.answer) : 0;
  const exact = typeof q.exact === 'number' ? q.exact : 0;
  const bull = has && d <= exact + 1e-9;
  const verdict = !has ? 'Intet bud' : d < 1e-9 ? 'Plet på!' : bull ? 'Lige i øjet!' : `${fmtDiff(q, d)} fra`;
  const ticks = niceTicks(q, 4);
  return html`<div class=${cx('m-slider-mine', bull && 'is-bull', !has && 'is-none')}>
    <div class="m-slider-mine-scale" aria-hidden="true">
      <span class="m-slider-mine-rail"></span>
      ${ticks.labels.map((t) => html`<span key=${t} class="m-slider-mine-tick" style=${{ bottom: posOf(q, t) * 100 + '%' }}></span>`)}
      ${exact > 0 ? html`<span class="m-slider-mine-zone" style=${{ bottom: posOf(q, q.answer - exact) * 100 + '%', top: (1 - posOf(q, q.answer + exact)) * 100 + '%' }}></span>` : null}
      <span class="m-slider-mine-facit" style=${{ bottom: posOf(q, q.answer) * 100 + '%' }}><${Star} /></span>
      ${has ? html`<span class="m-slider-mine-me" style=${{ bottom: posOf(q, value) * 100 + '%' }}><span class="m-slider-mine-dot"></span></span>` : null}
      <span class="m-slider-mine-end is-max">${fmt(q, q.max)}</span>
      <span class="m-slider-mine-end is-min">${fmt(q, q.min)}</span>
    </div>
    <div class="m-slider-mine-text">
      <span class="m-slider-mine-verdict">${verdict}</span>
      <span class="m-slider-mine-row"><span class="m-slider-mine-key is-me">Dit bud</span><b>${has ? fmtUnit(q, value) : '—'}</b></span>
      <span class="m-slider-mine-row"><span class="m-slider-mine-key is-facit">Facit</span><b>${fmtUnit(q, q.answer)}</b></span>
    </div>
  </div>`;
}

// ---------------------------------------------------------------------------
// TV: brættet (deles af Stage og Reveal)
//   [lineal] [billet-kolonne: "?" / facit] [banerne med raketter]
// ---------------------------------------------------------------------------
function Ruler({ q }) {
  const ticks = useMemo(() => niceTicks(q, 6), [q.id]);
  return html`<div class="m-slider-tv-ruler" aria-hidden="true">
    <div class="m-slider-tv-scale">
      ${ticks.minor.map((t) => html`<span key=${'n' + t} class="m-slider-tick" style=${{ bottom: posOf(q, t) * 100 + '%' }}></span>`)}
      ${ticks.major.map((t) => html`<span key=${'j' + t} class="m-slider-tick is-major" style=${{ bottom: posOf(q, t) * 100 + '%' }}></span>`)}
      ${ticks.labels.map((t) => html`<span key=${'l' + t} class="m-slider-label" style=${{ bottom: posOf(q, t) * 100 + '%' }}>${fmt(q, t)}</span>`)}
    </div>
  </div>`;
}

function Gridlines({ q }) {
  const ticks = useMemo(() => niceTicks(q, 6), [q.id]);
  return html`<div class="m-slider-tv-grid" aria-hidden="true">
    ${ticks.major.map((t) => html`<span key=${t} style=${{ bottom: posOf(q, t) * 100 + '%' }}></span>`)}
  </div>`;
}

function Ticket({ q, facit }) {
  const text = facit ? fmt(q, q.answer) : '?';
  const long = facit && text.length > 4;
  return html`<div class=${cx('m-slider-ticket', facit ? 'is-facit' : 'is-q', long && 'is-long')} key=${facit ? 'f' : 'q'}>
    ${facit ? html`<span class="m-slider-ticket-kicker">Facit</span>` : null}
    <span class="m-slider-ticket-num">${text}</span>
    ${q.unit ? html`<span class="m-slider-ticket-unit">${q.unit}</span>` : null}
  </div>`;
}

const densityOf = (n) => (n <= 8 ? 'is-roomy' : n <= 16 ? 'is-mid' : 'is-dense');

function Stage({ q, timeLeft, playerCount }) {
  const total = (q.secs || SECONDS) * 1000;
  const frac = clamp(1 - timeLeft / total, 0, 1);
  const n = playerCount > 0 ? Math.min(30, playerCount) : 6;
  const lanes = [];
  for (let i = 0; i < n; i += 1) lanes.push(i);
  return html`<div class=${cx('m-slider-board', 'is-stage', densityOf(n))}>
    <${Ruler} q=${q} />
    <div class="m-slider-tv-ticketcol">
      <div class="m-slider-ticket-slot is-mid"><${Ticket} q=${q} /></div>
    </div>
    <div class="m-slider-tv-field">
      <${Gridlines} q=${q} />
      <p class="m-slider-tv-caption">Hvem flyver tættest på?</p>
      <div class="m-slider-tv-pad">
        ${lanes.map((i) => {
          const lit = frac >= (i + 1) / (n + 1);
          return html`<div key=${i} class=${cx('m-slider-lane', lit && 'is-lit')} style=${{ left: ((i + 0.5) / n) * 100 + '%', '--i': i }}>
            <div class="m-slider-climb">
              <div class="m-slider-lane-rocket"><${Rocket} lit=${lit} color=${colorVar(CONFETTI[i % CONFETTI.length])} /></div>
            </div>
          </div>`;
        })}
      </div>
    </div>
  </div>`;
}

const T_LAUNCH = 250;
const RISE_MS = 1300;
const T_LANDED = T_LAUNCH + RISE_MS + 350;
const T_LINE = 2350;
const T_FACIT = 2900;
const T_BADGES = 3700;
const REVEAL_MS = 5200;

function Reveal({ q, seed, entries, ctx }) {
  const rm = !!ctx.reducedMotion;
  const step = useTimeline(rm ? [0, 1, 2, 3, 4] : [T_LAUNCH, T_LANDED, T_LINE, T_FACIT, T_BADGES]);
  const fieldRef = useRef(null);
  const pinRefs = useRef({});
  const answered = entries.filter((e) => typeof e.value === 'number' && Number.isFinite(e.value));
  const missing = entries.filter((e) => !(typeof e.value === 'number' && Number.isFinite(e.value)));
  const n = answered.length;
  const exact = typeof q.exact === 'number' ? q.exact : 0;

  const lanes = useMemo(() => {
    const r = rngFrom(seed + ':' + q.id + ':raket');
    return answered.map((e, i) => ({ e, i, delay: rm ? 0 : Math.round(r() * 320), d: Math.abs(e.value - q.answer) }));
  }, [entries, q.id]);

  const dists = lanes.map((l) => l.d);
  const best = n ? Math.min(...dists) : 0;
  const worst = n ? Math.max(...dists) : 0;
  const closest = lanes.filter((l) => Math.abs(l.d - best) < 1e-9);
  // "Længst væk" er drilsk, ikke ond: kun med mindst 3 bud, kun når den længste
  // er markant længere væk end den bedste, og aldrig hvis alle er tæt på.
  const span = Math.abs(q.max - q.min) || 1;
  const teaseFar = n >= 3 && worst > exact + 1e-9 && worst - best >= span * 0.08 && worst >= best * 2;
  const farthest = teaseFar ? lanes.filter((l) => Math.abs(l.d - worst) < 1e-9) : [];
  const hits = lanes.filter((l) => l.d <= exact + 1e-9);
  const showNums = n <= 12;

  useEffect(() => {
    if (step === 0) ctx.sfx('launch');
    if (step === 1 && n) ctx.sfx('crackle');
    if (step === 2) ctx.sfx('whoosh');
    if (step === 3) {
      ctx.sfx('bong');
      if (typeof window === 'undefined') return;
      const W = window.innerWidth || 1;
      const Hh = window.innerHeight || 1;
      const targets = hits.length ? hits.slice(0, 8) : [];
      targets.forEach((l, k) => {
        const el = pinRefs.current[l.e.player.pid];
        if (!el) return;
        const r = el.getBoundingClientRect();
        setTimeout(() => ctx.fx.burst({
          x: (r.left + r.width / 2) / W, y: (r.top + r.height / 2) / Hh,
          color: ['#FFC53D', '#FFE08F', hexOf(l.e.player.color)], size: 1.1, shape: k % 2 ? 'ring' : 'peony',
        }), k * 140);
      });
    }
    if (step === 4 && n) ctx.sfx(hits.length ? 'fanfare' : 'ding');
  }, [step]);

  const isClosest = (l) => closest.indexOf(l) !== -1;
  const isFarthest = (l) => farthest.indexOf(l) !== -1;
  const bullLabel = best < 1e-9 ? 'Plet på!' : 'Lige i øjet!';
  // Én etiket til de(n) nærmeste: flere i samme afstand → "Plet på! ×5"
  let bestText = best <= exact + 1e-9 ? bullLabel : n === 1 ? `${fmtDiff(q, best)} fra` : 'Tættest på';
  if (closest.length > 1) bestText += ` ×${closest.length}`;

  return html`<div class=${cx('m-slider-board', 'is-reveal', densityOf(n), rm && 'is-rm', step >= 0 && 'is-launched', step >= 1 && 'is-landed', step >= 2 && 'is-line', step >= 3 && 'is-facit', step >= 4 && 'is-badges')}>
    <${Ruler} q=${q} />
    <div class="m-slider-tv-ticketcol">
      <div class=${cx('m-slider-ticket-slot', step >= 3 ? 'is-at' : 'is-mid')} style=${{ '--p': posOf(q, q.answer) }}>
        <${Ticket} q=${q} facit=${step >= 3} />
      </div>
    </div>
    <div class="m-slider-tv-field" ref=${fieldRef}>
      <${Gridlines} q=${q} />
      <div class="m-slider-tv-pad">
        ${exact > 0 ? html`<span class="m-slider-zone" style=${{ bottom: posOf(q, q.answer - exact) * 100 + '%', top: (1 - posOf(q, q.answer + exact)) * 100 + '%' }}></span>` : null}
        ${lanes.map((l) => {
          const p = posOf(q, l.e.value);
          const c = colorVar(l.e.player.color);
          const top = isClosest(l);
          const low = isFarthest(l);
          const tagNum = showNums || top || low;
          const badge = step >= 4 ? (l === closest[0] ? bestText : l === farthest[0] ? 'Længst væk' : null) : null;
          const verdictCls = step >= 3 ? (l.d <= exact + 1e-9 ? 'is-hit' : l.e.result && l.e.result.acc > 0 ? 'is-near' : 'is-off') : '';
          return html`<div key=${l.e.player.pid} class=${cx('m-slider-lane', verdictCls, top && 'is-best', low && 'is-worst')}
              style=${{ left: ((l.i + 0.5) / n) * 100 + '%', '--p': p, '--dl': l.delay + 'ms', '--pc': c, zIndex: top || low ? 5 : 1 }}>
            <span class="m-slider-smoke"></span>
            <div class="m-slider-climb">
              <div class="m-slider-lane-rocket"><span class="m-slider-flame"></span><${Rocket} lit color=${c} /></div>
              <div class=${cx('m-slider-pin', p > 0.8 && 'is-high')} ref=${(el) => { pinRefs.current[l.e.player.pid] = el; }}>
                <${Star} color=${c} class="m-slider-pin-star" />
                <${Avatar} emoji=${l.e.player.avatar} color=${l.e.player.color} size=${n <= 8 ? 'lg' : n <= 14 ? 'md' : n <= 20 ? 'sm' : 'xs'} title=${l.e.player.name} class="m-slider-pin-ava" />
                ${tagNum ? html`<span class=${cx('m-slider-pin-num', !showNums && 'is-late')}>${fmt(q, l.e.value)}</span>` : null}
                ${badge ? html`<span class=${cx('m-slider-badge', top ? 'is-best' : 'is-worst')}>${badge}</span>` : null}
              </div>
            </div>
          </div>`;
        })}
      </div>
      ${n === 0 ? html`<div class="m-slider-nobody">Ingen raketter i luften denne gang.</div>` : null}
    </div>
    <div class="m-slider-tv-overlay" aria-hidden="true">
      <span class="m-slider-facit-line" style=${{ bottom: posOf(q, q.answer) * 100 + '%' }}></span>
    </div>
    ${missing.length ? html`<div class=${cx('m-slider-missing', step >= 1 && 'is-in')}>
      <span>Intet svar:</span>
      ${missing.map((e) => html`<${Avatar} key=${e.player.pid} emoji=${e.player.avatar} color=${e.player.color} size="xs" title=${e.player.name} />`)}
    </div>` : null}
  </div>`;
}

export default defineMechanic({
  type: 'slider',
  name: 'Raketten',
  icon: '🚀',
  verb: 'Træk raketten til dit bud – og fyr af',
  seconds: SECONDS,
  autoLock: false,
  lockLabel: 'Fyr af!',
  revealMs: REVEAL_MS,
  Input,
  Stage,
  Reveal,
  Mine,
});
