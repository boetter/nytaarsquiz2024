// ============================================================================
// "Champagneproppen" (pop) — svarene gemmer sig i flasken. Ryst mobilen (DeviceMotion)
// eller hamr løs på flasken, til trykket når 100 % og proppen springer; så vælter de
// fire svarstrimler ud (samme seedede rækkefølge som Klassikeren), og et tryk låser.
//
// value = { choice, popMs }: choice = indeks i q.options (ikke den blandede position),
// popMs = ms fra spørgsmålets start, til proppen sprang. Sprang proppen aldrig — eller
// blev der ikke valgt — meldes INGEN kladde (det tæller som intet svar).
//
// Kalibrering: ca. 15 hurtige tryk eller ca. 3 sekunders energisk rysten. Trykket siver
// langsomt, når man holder pause. iOS kræver tilladelse til bevægelsessensoren, og den
// kan kun bedes om i et tryk → knappen "Slå ryst til".
// ============================================================================

import { html, useState, useEffect, useRef, useMemo } from '../vendor/preact-htm.js';
import { defineMechanic } from './contract.js';
import { mcOrder, LETTERS, LETTER_COLORS } from './mc.js';
import { cx, colorVar, clamp, CONFETTI } from '../lib/util.js';
import { seconds, num } from '../lib/format.js';
import { useFrame, useTimeline } from '../lib/hooks.js';
import { Avatar, Stamp, FitText } from '../ui/kit.js';

const SECONDS = 25;
/** Tryk pr. hammerslag (≈ 15 hurtige tryk med lidt udsivning). */
export const TAP = 1 / 14;
/** Rysten: acceleration (m/s², uden tyngdekraft) over tærsklen giver tryk. */
export const SHAKE_THRESHOLD = 4.5;
export const SHAKE_GAIN = 1 / 28;           // (m/s² over tærskel) · s → tryk; energisk rysten ≈ 8–10 m/s² over i snit → ca. 3 s
const SHAKE_MAX = 32;
/** Udsivning (andel pr. sekund), når der ikke er rystet/trykket i LEAK_AFTER ms. */
const LEAK = 0.1;
const LEAK_AFTER = 400;

const TILTS = [-0.7, 0.5, -0.4, 0.8];
const totalMs = (q) => (q.secs || SECONDS) * 1000;

/** choice/popMs ud fra et svar (tåler også et rent indeks). */
export function choiceOf(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'object') return Number.isInteger(v.choice) ? v.choice : null;
  return Number.isInteger(v) ? v : null;
}
export function popMsOf(v) {
  return v && typeof v === 'object' && typeof v.popMs === 'number' && Number.isFinite(v.popMs) ? v.popMs : null;
}

/**
 * Trykmodellen (ren logik — testbar uden browser).
 * @returns {{ p:number, tap:()=>number, shake:(m:number, dt:number)=>number, tick:(now:number, dt:number)=>number, last:number }}
 */
export function createPressure() {
  const s = {
    p: 0,
    last: -1e9,
    tap(now = 0) {
      s.p = Math.min(1, s.p + TAP);
      s.last = now;
      return s.p;
    },
    shake(m, dt, now = 0) {
      const over = Math.min(SHAKE_MAX, m) - SHAKE_THRESHOLD;
      if (over > 0) {
        s.p = Math.min(1, s.p + over * clamp(dt, 0, 0.1) * SHAKE_GAIN);
        s.last = now;
      }
      return s.p;
    },
    tick(now, dt) {
      if (s.p < 1 && now - s.last > LEAK_AFTER) s.p = Math.max(0, s.p - LEAK * dt);
      return s.p;
    },
  };
  return s;
}

// ---------------------------------------------------------------------------
// Flasken (SVG, flad plakatgrafik)
// ---------------------------------------------------------------------------
const BODY = 'M78 64 L78 215 C78 262 28 282 28 338 L28 578 Q28 606 56 606 L144 606 Q172 606 172 578 L172 338 C172 282 122 262 122 215 L122 64 Z';
const FOIL = 'M73 52 L127 52 L127 212 C127 228 134 240 144 252 L132 246 L122 257 L111 247 L100 258 L89 247 L78 257 L68 246 L56 252 C66 240 73 228 73 212 Z';
const LIQ_TOP = 288;
const LIQ_BOTTOM = 600;
let uid = 0;

const BUBBLES = Array.from({ length: 16 }, (_, i) => ({
  x: 40 + ((i * 53) % 122),
  r: 3 + ((i * 7) % 6),
  y0: 600 - ((i * 97) % 520),
  v: 0.55 + ((i * 13) % 10) / 14,
}));
const SPRAY = Array.from({ length: 22 }, (_, i) => {
  const a = (-90 + (i % 2 ? 1 : -1) * (8 + ((i * 37) % 70))) * (Math.PI / 180);
  const d = 160 + ((i * 61) % 220);
  return { dx: Math.cos(a) * d, dy: Math.sin(a) * d, r: (i * 97) % 720 - 360, c: CONFETTI[i % CONFETTI.length], w: i % 3 ? 14 : 9, h: i % 3 ? 8 : 9, delay: (i % 5) * 25 };
});

/**
 * @param {Object} p
 * @param {() => number} p.getP        tryk 0..1 (læses på hvert billede)
 * @param {{current:number}} [p.kick]  hammerslag-impuls (sættes til 1 ved tryk; flasken hopper)
 * @param {boolean} p.popped
 * @param {boolean} [p.reduced]
 * @param {number} [p.wild=1]          hvor voldsomt den dirrer
 */
function Bottle({ getP, kick, popped, reduced, wild = 1 }) {
  const id = useMemo(() => 'm-pop-' + (uid += 1), []);
  const shake = useRef(null);
  const liquid = useRef(null);
  const foam = useRef(null);
  const bubs = useRef([]);
  const st = useRef({ t: 0, ys: BUBBLES.map((b) => b.y0) });

  useFrame((t) => {
    const s = st.current;
    const dt = s.t ? Math.min(0.05, (t - s.t) / 1000) : 0.016;
    s.t = t;
    const p = clamp(getP(), 0, 1);
    const level = LIQ_BOTTOM - (0.06 + 0.94 * p) * (LIQ_BOTTOM - LIQ_TOP);
    if (liquid.current) liquid.current.setAttribute('y', level.toFixed(1));
    if (foam.current) foam.current.setAttribute('y', (level - 6).toFixed(1));
    const shown = 3 + Math.round(p * (BUBBLES.length - 3));
    const speed = 50 + 300 * p;
    BUBBLES.forEach((b, i) => {
      const el = bubs.current[i];
      if (!el) return;
      let y = s.ys[i] - speed * b.v * dt;
      if (y < level + b.r + 4) y = 600 + ((i * 29 + Math.round(t)) % 40);
      s.ys[i] = y;
      el.setAttribute('cy', y.toFixed(1));
      el.style.opacity = i < shown ? '1' : '0';
    });
    const k = kick ? kick.current : 0;
    if (kick) kick.current *= 0.8;
    if (shake.current) {
      const amp = reduced ? 0 : (0.3 + 7.5 * Math.pow(p, 1.7)) * wild;
      const rot = (Math.random() * 2 - 1) * amp + (reduced ? 0 : k * (Math.random() < 0.5 ? -3 : 3));
      const tx = (Math.random() * 2 - 1) * amp * 0.7;
      const ty = reduced ? 0 : -k * 16;
      const sx = 1 + (reduced ? 0 : k * 0.035);
      const sy = 1 - (reduced ? 0 : k * 0.03);
      shake.current.setAttribute('transform', `translate(${(100 + tx).toFixed(2)} ${(610 + ty).toFixed(2)}) rotate(${rot.toFixed(2)}) scale(${sx.toFixed(3)} ${sy.toFixed(3)}) translate(-100 -610)`);
    }
  }, !popped);

  useEffect(() => {
    if (popped && shake.current) shake.current.setAttribute('transform', '');
  }, [popped]);

  return html`<svg class=${cx('m-pop-svg', popped && 'is-popped')} viewBox="0 -30 200 650" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
    <defs><clipPath id=${id}><path d=${BODY} /></clipPath></defs>
    <g ref=${shake}>
      <path d=${BODY} class="m-pop-shadow" transform="translate(7 9)" />
      <path d=${BODY} class="m-pop-glass" />
      <g clip-path=${`url(#${id})`}>
        <rect ref=${liquid} class="m-pop-liquid" x="0" y="520" width="200" height="140" />
        <rect ref=${foam} class="m-pop-foamline" x="0" y="514" width="200" height="9" rx="4" />
        ${BUBBLES.map((b, i) => html`<circle key=${i} ref=${(el) => { bubs.current[i] = el; }} class="m-pop-bubble" cx=${b.x} cy=${b.y0} r=${b.r} />`)}
      </g>
      <path d=${BODY} class="m-pop-outline" />
      <rect class="m-pop-shine" x="40" y="345" width="11" height="96" rx="5.5" />
      <rect class="m-pop-shine" x="40" y="566" width="11" height="22" rx="5.5" />
      <path class="m-pop-shine-line" d="M50 322 C54 300 68 284 84 272" />
      <rect class="m-pop-shine is-soft" x="152" y="372" width="6" height="56" rx="3" />
      <g class="m-pop-label">
        <rect x="40" y="452" width="120" height="104" rx="10" class="m-pop-label-paper" />
        <path d="M40 472 L40 462 Q40 452 50 452 L150 452 Q160 452 160 462 L160 472 Z" class="m-pop-label-band" />
        <text x="100" y="491" class="m-pop-label-small" text-anchor="middle">CUVÉE MIDNAT</text>
        <text x="100" y="532" class="m-pop-label-year" text-anchor="middle">2026</text>
        <text x="100" y="549" class="m-pop-label-stars" text-anchor="middle">★ ★ ★</text>
      </g>
      <circle cx="100" cy="292" r="15" class="m-pop-medal" />
      <text x="100" y="298" class="m-pop-medal-star" text-anchor="middle">★</text>
      <path d=${FOIL} class="m-pop-foil" />
      <path d="M88 62 L88 236 M112 62 L112 236" class="m-pop-foil-fold" />
      <rect x="79" y="64" width="5" height="160" rx="2.5" class="m-pop-foil-shine" />
      ${popped ? html`<g class="m-pop-foam">
        <g class="m-pop-foam-ink">
          <circle cx="78" cy="50" r="22" /><circle cx="101" cy="30" r="28" /><circle cx="125" cy="48" r="21" />
          <circle cx="86" cy="4" r="17" /><circle cx="117" cy="2" r="15" /><circle cx="101" cy="-22" r="14" />
          <rect x="68" y="50" width="16" height="96" rx="8" /><rect x="113" y="50" width="15" height="64" rx="7.5" /><rect x="92" y="60" width="12" height="40" rx="6" />
        </g>
        <g class="m-pop-foam-fill">
          <circle cx="78" cy="50" r="22" /><circle cx="101" cy="30" r="28" /><circle cx="125" cy="48" r="21" />
          <circle cx="86" cy="4" r="17" /><circle cx="117" cy="2" r="15" /><circle cx="101" cy="-22" r="14" />
          <rect x="68" y="50" width="16" height="96" rx="8" /><rect x="113" y="50" width="15" height="64" rx="7.5" /><rect x="92" y="60" width="12" height="40" rx="6" />
        </g>
      </g>` : null}
      <g class=${cx('m-pop-cork', popped && 'is-flying')}>
        <path d="M71 58 L71 26 Q71 4 100 4 Q129 4 129 26 L129 58 Z" class="m-pop-cap" />
        <path d="M81 58 L87 10 M119 58 L113 10 M71 44 L129 44" class="m-pop-wire" />
        <ellipse cx="100" cy="6" rx="21" ry="7" class="m-pop-plaque" />
      </g>
      ${popped ? html`<g class="m-pop-spray">
        ${SPRAY.map((s, i) => html`<rect key=${i} x=${100 - s.w / 2} y=${30 - s.h / 2} width=${s.w} height=${s.h} rx="2"
          style=${{ '--dx': s.dx + 'px', '--dy': s.dy + 'px', '--r': s.r + 'deg', fill: colorVar(s.c), animationDelay: s.delay + 'ms' }} />`)}
      </g>
      <g class="m-pop-boom" transform="translate(100 -40)">
        <polygon points="0,-62 13,-27 46,-44 30,-10 66,0 30,12 46,44 13,28 0,62 -13,28 -46,44 -30,12 -66,0 -30,-10 -46,-44 -13,-27" />
        <text y="13" text-anchor="middle">POP!</text>
      </g>` : null}
    </g>
  </svg>`;
}

/** Trykmåleren: en lille manometer-skive med viser og rød zone. */
function Dial({ getP, big }) {
  const needle = useRef(null);
  const label = useRef(null);
  const root = useRef(null);
  const last = useRef(-1);
  useFrame(() => {
    const p = clamp(getP(), 0, 1);
    const jit = p > 0.85 ? (Math.random() - 0.5) * 6 * p : 0;
    if (needle.current) needle.current.setAttribute('transform', `rotate(${(-120 + 240 * p + jit).toFixed(1)})`);
    const pct = Math.floor(p * 100);
    if (pct !== last.current) {
      last.current = pct;
      if (label.current) label.current.textContent = pct + ' %';
      if (root.current) root.current.classList.toggle('is-hot', p >= 0.8);
    }
  });
  const arc = (a0, a1, r) => {
    const rad = (d) => (d * Math.PI) / 180;
    const x0 = r * Math.sin(rad(a0));
    const y0 = -r * Math.cos(rad(a0));
    const x1 = r * Math.sin(rad(a1));
    const y1 = -r * Math.cos(rad(a1));
    return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  };
  const ticks = [];
  for (let i = 0; i <= 10; i += 1) {
    const a = -120 + 24 * i;
    ticks.push(html`<line key=${i} x1="0" y1=${i % 5 === 0 ? -34 : -38} x2="0" y2="-44" transform=${`rotate(${a})`} class=${cx('m-pop-dial-tick', i % 5 === 0 && 'is-major')} />`);
  }
  return html`<div class=${cx('m-pop-dial', big && 'is-big')} ref=${root}>
    <svg viewBox="-60 -60 120 120" aria-hidden="true">
      <circle r="54" cy="5" class="m-pop-dial-shadow" />
      <circle r="54" class="m-pop-dial-face" />
      <path d=${arc(-120, 120, 40)} class="m-pop-dial-track" />
      <path d=${arc(72, 120, 40)} class="m-pop-dial-red" />
      ${ticks}
      <g ref=${needle} transform="rotate(-120)">
        <path d="M-4 6 L0 -40 L4 6 Z" class="m-pop-dial-needle" />
      </g>
      <circle r="7" class="m-pop-dial-hub" />
      <text y="30" text-anchor="middle" class="m-pop-dial-word">TRYK</text>
    </svg>
    <span class="m-pop-dial-pct" ref=${label}>0 %</span>
  </div>`;
}

function Letter({ pos }) {
  return html`<span class="m-pop-letter" style=${{ '--lc': colorVar(LETTER_COLORS[pos]) }}>${LETTERS[pos]}</span>`;
}

// ---------------------------------------------------------------------------
// Mobil
// ---------------------------------------------------------------------------
const hasMotionApi = () => typeof window !== 'undefined' && typeof window.DeviceMotionEvent !== 'undefined';
const needsPermission = () => hasMotionApi() && typeof window.DeviceMotionEvent.requestPermission === 'function';
const finePointer = () => typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches && !matchMedia('(any-pointer: coarse)').matches;

/** 'col' (stående) eller 'row' (lav/bred flade: flasken til venstre, teksten til højre). */
function useShape(ref) {
  const [shape, setShape] = useState('col');
  const [tight, setTight] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      setShape(h < 330 || w > h * 1.05 ? 'row' : 'col');
      // Lav flade: efter proppen er der ikke plads til flasken over svarene (strimler skal være ≥ 56 px).
      setTight(h < 420);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [shape, tight];
}

const CUE = {
  shake: ['Ryst mobilen!', '– eller hamr løs på flasken'],
  tap: ['Hamr løs på flasken!', 'Jo hurtigere, jo før springer den'],
  tapFine: ['Hamr løs på flasken!', 'Klik som en gal – eller brug mellemrum'],
};
const PUSH = ['Mere! Den sidder godt fast.', 'Nu, nu, NU!'];

function Input({ q, seed, value, onSubmit, locked, timeLeft, ctx }) {
  const order = useMemo(() => mcOrder(q, seed), [q.id, seed]);
  const pre = choiceOf(value);
  const [popped, setPopped] = useState(pre !== null);
  const [out, setOut] = useState(pre !== null);
  const [picked, setPicked] = useState(pre);
  const [mode, setMode] = useState(() => (finePointer() || !hasMotionApi() ? 'tap' : needsPermission() ? 'ask' : 'detect'));
  const [band, setBand] = useState(0);
  const pressure = useMemo(() => createPressure(), []);
  const kick = useRef(0);
  const poppedRef = useRef(pre !== null);
  const anchor = useRef(Infinity);
  const popMs = useRef(popMsOf(value));
  const stepRef = useRef(0);
  const rootRef = useRef(null);
  const live = !locked && !popped;
  // (poppedRef følger tilstanden; sættes straks i doPop, så to hændelser ikke kan poppe to gange)
  const liveRef = useRef(live);
  liveRef.current = live;

  // Hvornår startede spørgsmålet (i performance.now-tid)? timeLeft er rundet til ~250 ms,
  // så den tidligste vurdering er den bedste.
  const total = totalMs(q);
  if (typeof performance !== 'undefined' && typeof timeLeft === 'number') {
    const est = performance.now() - (total - timeLeft);
    if (est < anchor.current) anchor.current = est;
  }

  const doPop = () => {
    if (poppedRef.current) return;
    poppedRef.current = true;
    liveRef.current = false;
    const now = performance.now();
    popMs.current = clamp(Math.round(now - (Number.isFinite(anchor.current) ? anchor.current : now)), 0, total);
    setPopped(true);
    ctx.sfx('pop');
    ctx.buzz([30, 40, 120]);
    const el = rootRef.current;
    if (el && typeof window !== 'undefined') {
      const svg = el.querySelector('.m-pop-svg');
      const r = (svg || el).getBoundingClientRect();
      ctx.fx.confetti({ x: (r.left + r.width / 2) / window.innerWidth, y: (r.top + r.height * 0.08) / window.innerHeight, count: 90, power: 1.2 });
    }
    setTimeout(() => {
      setOut(true);
      ctx.sfx('whoosh');
    }, ctx.reducedMotion ? 0 : 520);
  };

  const feedback = (p) => {
    const step = Math.floor(p * 10);
    if (step > stepRef.current) {
      stepRef.current = step;
      ctx.sfx('tick');
      if (step >= 7) setBand(2);
      else if (step >= 3) setBand(1);
    } else if (step < stepRef.current) {
      stepRef.current = step;
      setBand(step >= 7 ? 2 : step >= 3 ? 1 : 0);
    }
    if (p >= 1) doPop();
  };

  const hammer = () => {
    if (!liveRef.current) return;
    const p = pressure.tap(performance.now());
    kick.current = 1;
    ctx.buzz(Math.round(8 + p * 26));
    feedback(p);
  };

  // Rysten (DeviceMotion). Lyttes kun, mens proppen sidder i.
  const [granted, setGranted] = useState(false);
  useEffect(() => {
    // Lyt altid (også før en evt. tilladelse): på Android kommer data uden videre, og så
    // forsvinder knappen "Slå ryst til" af sig selv. På iOS kommer der først data efter tilladelsen.
    if (!live || !hasMotionApi()) return undefined;
    const hp = { gx: 0, gy: 0, gz: 0, init: false, t: 0, seen: false };
    const onMotion = (e) => {
      const g = e.accelerationIncludingGravity;
      const a = e.acceleration;
      let m = 0;
      let has = false;
      if (g && g.x !== null && g.x !== undefined) {
        has = true;
        // højpasfilter: træk tyngdekraften (lavpas-estimat) fra
        if (!hp.init) {
          hp.gx = g.x; hp.gy = g.y || 0; hp.gz = g.z || 0; hp.init = true;
        } else {
          hp.gx = hp.gx * 0.9 + g.x * 0.1;
          hp.gy = hp.gy * 0.9 + (g.y || 0) * 0.1;
          hp.gz = hp.gz * 0.9 + (g.z || 0) * 0.1;
        }
        m = Math.hypot(g.x - hp.gx, (g.y || 0) - hp.gy, (g.z || 0) - hp.gz);
      }
      if (a && a.x !== null && a.x !== undefined) {
        has = true;
        m = Math.max(m, Math.hypot(a.x, a.y || 0, a.z || 0));
      }
      if (!has) return;
      if (!hp.seen) {
        hp.seen = true;
        setMode('shake');
      }
      const now = performance.now();
      const dt = hp.t ? (now - hp.t) / 1000 : (e.interval || 16) / 1000;
      hp.t = now;
      if (!liveRef.current) return;
      const before = pressure.p;
      const p = pressure.shake(m, dt, now);
      if (p > before) {
        if (p - before > 0.004) kick.current = Math.max(kick.current, 0.35);
        if (Math.floor(p * 20) > Math.floor(before * 20)) ctx.buzz(Math.round(10 + p * 30));
        feedback(p);
      }
    };
    window.addEventListener('devicemotion', onMotion);
    // Ingen rigtige data efter et øjeblik → ingen sensor: kun tryk.
    const fallback = setTimeout(() => {
      if (!hp.seen) setMode((m) => (m === 'detect' ? 'tap' : m));  // 'ask' bliver stående: knappen kan stadig hjælpe
    }, 1500);
    return () => {
      window.removeEventListener('devicemotion', onMotion);
      clearTimeout(fallback);
    };
  }, [live, granted]);

  const askMotion = () => {
    if (!needsPermission()) return;
    try {
      window.DeviceMotionEvent.requestPermission().then((state) => {
        if (state === 'granted') {
          setGranted(true);
          setMode('detect');
        } else setMode('tap');
      }).catch(() => setMode('tap'));
    } catch (e) {
      setMode('tap');
    }
  };

  // Udsivning + tastatur
  const lastT = useRef(0);
  useFrame((t) => {
    const dt = lastT.current ? Math.min(0.1, (t - lastT.current) / 1000) : 0;
    lastT.current = t;
    const before = pressure.p;
    const p = pressure.tick(performance.now(), dt);
    if (p < before) feedback(p);
  }, live);

  useEffect(() => {
    if (locked || typeof window === 'undefined') return undefined;
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (!out) {
        if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
          e.preventDefault();
          hammer();
        }
        return;
      }
      const k = (e.key || '').toUpperCase();
      let pos = LETTERS.indexOf(k);
      if (pos < 0 && /^[1-4]$/.test(k)) pos = parseInt(k, 10) - 1;
      if (pos >= 0 && pos < order.length) {
        e.preventDefault();
        e.stopPropagation();
        choose(order[pos]);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [locked, out, order]);

  const choose = (oi) => {
    if (locked || picked !== null || !out) return;
    setPicked(oi);
    ctx.buzz(14);
    onSubmit({ choice: oi, popMs: popMs.current });
  };

  const onDown = (e) => {
    if (e.button !== undefined && e.button > 0) return;
    const t = e.target;
    if (t && t.closest && t.closest('button')) return;
    hammer();
  };

  const [shape, tight] = useShape(rootRef);
  const cue = mode === 'shake' || mode === 'detect' || mode === 'ask' ? CUE.shake : finePointer() ? CUE.tapFine : CUE.tap;
  const sub = band > 0 ? PUSH[band - 1] : cue[1];
  const getP = () => pressure.p;

  return html`<div ref=${rootRef} class=${cx('m-pop-in', `is-${shape}`, tight && 'is-tight', popped && 'is-popped', out && 'is-out', locked && 'is-locked', picked !== null && 'has-pick', mode === 'ask' && !locked && 'has-ask')}
      onPointerDown=${live ? onDown : null}>
    <div class="m-pop-scene">
      <div class="m-pop-bottle"><${Bottle} getP=${getP} kick=${kick} popped=${popped} reduced=${ctx.reducedMotion} wild=${locked ? 0 : 1} /></div>
      ${!popped ? html`<${Dial} getP=${getP} />` : null}
    </div>
    ${!popped ? html`<div class=${cx('m-pop-cue', locked && 'is-off')}>
      <span class="m-pop-cue-title" key=${cue[0]}>${locked ? 'Proppen sad fast!' : cue[0]}</span>
      ${locked ? null : html`<span class=${cx('m-pop-cue-sub', band === 2 && 'is-hot')} key=${sub}>${sub}</span>`}
      ${mode === 'ask' && !locked ? html`<button type="button" class="k-btn k-btn--gold k-btn--md m-pop-allow" onClick=${askMotion}>
        <span class="k-btn-icon" aria-hidden="true">📳</span><span class="k-btn-label">Slå ryst til</span>
      </button>` : null}
    </div>` : null}
    ${popped ? html`<div class="m-pop-poptitle" aria-hidden="true">${picked !== null ? '' : 'Vælg dit svar!'}</div>` : null}
    ${out ? html`<div class="m-pop-strips">
      ${order.map((oi, pos) => html`<button key=${oi} type="button"
          class=${cx('m-pop-strip', picked === oi && 'is-picked')} style=${{ '--i': pos, '--tilt': TILTS[pos] * 9 + 'deg' }}
          disabled=${locked || picked !== null} aria-pressed=${picked === oi} onClick=${() => choose(oi)}>
        <${Letter} pos=${pos} />
        <${FitText} as="span" max=${1.4} min=${0.95} class="m-pop-text">${q.options[oi]}<//>
      </button>`)}
    </div>` : null}
  </div>`;
}

function Mine({ q, seed, value }) {
  const order = useMemo(() => mcOrder(q, seed), [q.id, seed]);
  const pos = (oi) => order.indexOf(oi);
  const c = choiceOf(value);
  const ms = popMsOf(value);
  const none = c === null;
  const right = !none && c === q.answer;
  return html`<div class="m-pop-mine">
    <div class="m-pop-mine-cork">
      <span class="m-pop-mine-icon" aria-hidden="true">🍾</span>
      <span>${ms !== null ? `Proppen sprang efter ${seconds(ms)}` : 'Proppen sprang aldrig'}</span>
    </div>
    ${!right ? html`<div class="m-pop-mine-row">
      <span class="m-pop-mine-label">Dit svar</span>
      ${none
        ? html`<div class="m-pop-strip m-pop-strip--mine is-none"><span class="m-pop-text">${ms !== null ? 'Intet valgt' : 'Fik aldrig proppen af'}</span></div>`
        : html`<div class="m-pop-strip m-pop-strip--mine is-wrong"><${Letter} pos=${pos(c)} /><span class="m-pop-text">${q.options[c]}</span><span class="m-pop-mark" aria-hidden="true">✗</span></div>`}
    </div>` : null}
    <div class="m-pop-mine-row">
      <span class="m-pop-mine-label">${right ? 'Dit svar' : 'Rigtigt svar'}</span>
      <div class=${cx('m-pop-strip m-pop-strip--mine', right ? 'is-right' : 'is-facit')}><${Letter} pos=${pos(q.answer)} /><span class="m-pop-text">${q.options[q.answer]}</span><span class="m-pop-mark" aria-hidden="true">✓</span></div>
    </div>
  </div>`;
}

// ---------------------------------------------------------------------------
// TV
// ---------------------------------------------------------------------------
/** Svarstrimlerne på TV (Stage uden spillere og Reveal). */
function TvStrips({ q, seed, entries, step = -1, refs, cols }) {
  const order = useMemo(() => mcOrder(q, seed), [q.id, seed]);
  const reveal = !!entries;
  const answered = reveal ? entries.filter((e) => choiceOf(e.value) !== null) : [];
  const n = Math.max(1, answered.length);
  const stagger = Math.min(110, 1300 / Math.max(1, answered.length));
  const big = answered.length > 12;
  const longest = Math.max(...q.options.map((o) => o.length));
  let k = 0;
  return html`<div class=${cx('m-pop-tvstrips', `is-cols-${cols}`, reveal && 'is-reveal', longest > 28 && 'is-long')}>
    ${order.map((oi, pos) => {
      const who = answered.filter((e) => choiceOf(e.value) === oi);
      const isRight = oi === q.answer;
      return html`<div key=${oi} ref=${refs ? (el) => { refs.current[oi] = el; } : null}
          class=${cx('m-pop-strip m-pop-strip--tv', reveal && step >= 2 && (isRight ? 'is-right' : 'is-dim'))}
          style=${{ '--i': pos, '--tilt': TILTS[pos] + 'deg', '--fall': (pos % 2 ? 7 : -8) + 'deg' }}>
        <${Letter} pos=${pos} />
        <${FitText} as="span" max=${cols === 1 ? 2.3 : 2.5} min=${1.2} class="m-pop-text">${q.options[oi]}<//>
        ${reveal ? html`<span class=${cx('m-pop-tray', big && 'is-dense')}>
          ${who.map((e) => {
            const i = k++;
            return html`<${Avatar} key=${e.player.pid} emoji=${e.player.avatar} color=${e.player.color} size=${big ? 'xs' : 'sm'}
              class=${cx('m-pop-ava', step >= 1 && 'is-in')} style=${{ animationDelay: Math.round(i * stagger) + 'ms' }} title=${e.player.name} />`;
          })}
        </span>` : null}
        ${reveal ? html`<span class=${cx('m-pop-count', step >= 1 && 'is-in')}>${num(who.length)}</span>` : null}
        ${reveal ? html`<span class="m-pop-bar" style=${{ '--share': step >= 1 ? who.length / n : 0, '--lc': colorVar(LETTER_COLORS[pos]) }}></span>` : null}
        ${step >= 2 && isRight && reveal ? html`<${Stamp} tone="ok" size="lg" tilt=${-8} class="m-pop-stamp">Rigtigt<//>` : null}
      </div>`;
    })}
  </div>`;
}

function useAnchor(timeLeft, total) {
  const anchor = useRef(Infinity);
  if (typeof performance !== 'undefined' && typeof timeLeft === 'number') {
    const est = performance.now() - (total - timeLeft);
    if (est < anchor.current) anchor.current = est;
  }
  return anchor;
}

function Stage({ q, seed, timeLeft, playerCount, ctx }) {
  const total = totalMs(q);
  const anchor = useAnchor(timeLeft, total);
  const elapsedFrac = () => (typeof performance === 'undefined' || !Number.isFinite(anchor.current) ? 0 : clamp((performance.now() - anchor.current) / total, 0, 1));
  const solo = playerCount === 0;
  const [popped, setPopped] = useState(false);
  const [out, setOut] = useState(false);
  const rootRef = useRef(null);
  const getP = () => (solo ? Math.min(1, 0.08 + 2.76 * elapsedFrac()) : 0.06 + 0.88 * elapsedFrac());

  // Oplæser-tilstand: proppen springer af sig selv efter en tredjedel af tiden.
  useEffect(() => {
    if (!solo || popped) return undefined;
    const left = Math.max(0, total / 3 - (total - timeLeft));
    const id = setTimeout(() => {
      setPopped(true);
      ctx.sfx('pop');
      const el = rootRef.current;
      if (el && typeof window !== 'undefined') {
        const svg = el.querySelector('.m-pop-svg');
        const r = (svg || el).getBoundingClientRect();
        ctx.fx.confetti({ x: (r.left + r.width / 2) / window.innerWidth, y: (r.top + r.height * 0.1) / window.innerHeight, count: 140, power: 1.3 });
      }
      setTimeout(() => { setOut(true); ctx.sfx('whoosh'); }, ctx.reducedMotion ? 0 : 650);
    }, left);
    return () => clearTimeout(id);
  }, [solo]);

  return html`<div ref=${rootRef} class=${cx('m-pop-tv', popped && 'is-popped', out && 'is-out')}>
    <div class="m-pop-tv-bottle"><${Bottle} getP=${getP} popped=${popped} reduced=${ctx.reducedMotion} wild=${0.7} /></div>
    ${!out ? html`<div class="m-pop-tv-left"><${Dial} getP=${getP} big /></div>` : null}
    ${!out ? html`<div class="m-pop-tv-right">
      <p class="m-pop-tv-cue">${popped ? 'POP!' : 'Svarene gemmer sig i flasken'}</p>
      ${!popped ? html`<p class="m-pop-tv-sub">${solo ? 'Proppen springer snart af sig selv …' : 'Ryst mobilen, til proppen springer!'}</p>` : null}
    </div>` : null}
    ${out ? html`<div class="m-pop-tv-area"><${TvStrips} q=${q} seed=${seed} cols=${2} /></div>` : null}
  </div>`;
}

const T_POP = 1100;
const T_STRIPS = 1500;
const T_AVATARS = 2300;
const T_RIGHT = 3700;
const T_BOARD = 4500;

function Reveal({ q, seed, entries, ctx }) {
  const step = useTimeline([T_POP, T_STRIPS, T_AVATARS, T_RIGHT, T_BOARD]);
  // trin: 0 pop · 1 strimler · 2 avatarer · 3 facit · 4 ranglisten
  const refs = useRef({});
  const rootRef = useRef(null);
  const t0 = useRef(typeof performance !== 'undefined' ? performance.now() : 0);
  const getP = () => (typeof performance === 'undefined' ? 1 : clamp(0.55 + (performance.now() - t0.current) / T_POP * 0.45, 0, 1));
  const popped = step >= 0;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (step === 0) {
      ctx.sfx('pop');
      const el = rootRef.current && rootRef.current.querySelector('.m-pop-svg');
      if (el) {
        const r = el.getBoundingClientRect();
        ctx.fx.confetti({ x: (r.left + r.width / 2) / window.innerWidth, y: (r.top + r.height * 0.06) / window.innerHeight, count: 160, power: 1.4 });
      }
    } else if (step === 1) ctx.sfx('whoosh');
    else if (step === 3) {
      ctx.sfx('ding');
      const hits = entries.filter((e) => choiceOf(e.value) === q.answer).length;
      const el = refs.current[q.answer];
      if (el && hits) {
        const r = el.getBoundingClientRect();
        ctx.fx.confetti({ x: (r.left + r.width / 2) / window.innerWidth, y: (r.top + r.height / 2) / window.innerHeight, count: Math.min(220, 70 + hits * 14) });
      }
    } else if (step === 4) ctx.sfx('tally');
  }, [step]);

  const poppers = entries.filter((e) => popMsOf(e.value) !== null).sort((a, b) => popMsOf(a.value) - popMsOf(b.value));
  const never = entries.filter((e) => choiceOf(e.value) === null);
  const fastest = poppers.slice(0, entries.length > 8 ? 3 : 4);

  return html`<div ref=${rootRef} class=${cx('m-pop-rev', popped && 'is-popped', step >= 1 && 'is-out')}>
    <div class="m-pop-rev-bottle"><${Bottle} getP=${getP} popped=${popped} reduced=${ctx.reducedMotion} wild=${1.4} /></div>
    <div class="m-pop-rev-area">
      ${step >= 1 ? html`<${TvStrips} q=${q} seed=${seed} entries=${entries} step=${step - 1} refs=${refs} cols=${1} />` : null}
    </div>
    <div class=${cx('m-pop-rank', step >= 4 && 'is-in')}>
      ${fastest.length ? html`<div class="m-pop-rank-title">Hurtigste prop</div>
        <ol class="m-pop-rank-list">
          ${fastest.map((e, i) => html`<li key=${e.player.pid} class=${cx('m-pop-rank-p', i === 0 && 'is-first')} style=${{ '--i': i }}>
            <${Avatar} emoji=${e.player.avatar} color=${e.player.color} size="sm" />
            <span class="m-pop-rank-name">${e.player.name}</span>
            <span class="m-pop-rank-t">${seconds(popMsOf(e.value))}</span>
          </li>`)}
        </ol>` : null}
      ${never.length ? html`<div class="m-pop-never">
        <span class="m-pop-never-label">${never.length === 1 ? `${never[0].player.name} fik aldrig proppen af` : 'Fik aldrig proppen af:'}</span>
        ${never.length > 1 ? html`<span class="m-pop-never-avas">
          ${never.slice(0, 14).map((e) => html`<${Avatar} key=${e.player.pid} emoji=${e.player.avatar} color=${e.player.color} size="xs" title=${e.player.name} />`)}
          ${never.length > 14 ? html`<span>+${num(never.length - 14)}</span>` : null}
        </span>` : null}
      </div>` : null}
    </div>
  </div>`;
}

export default defineMechanic({
  type: 'pop',
  name: 'Champagneproppen',
  icon: '🍾',
  verb: 'Ryst, til proppen springer – og vælg',
  seconds: SECONDS,
  autoLock: true,
  revealMs: 6200,
  Input,
  Stage,
  Reveal,
  Mine,
});
