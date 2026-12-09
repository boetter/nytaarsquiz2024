// Fælles Preact-hooks til kittet, skallerne og svarformerne.
import { useState, useEffect, useLayoutEffect, useRef, useCallback } from '../vendor/preact-htm.js';

const sysNow = () => Date.now();

/**
 * Gentegn med et fast interval og returnér "nu".
 * @param {number} [intervalMs=250]
 * @param {() => number} [nowFn=Date.now]  fx clock.now (server-tid)
 * @returns {number} ms
 */
export function useNow(intervalMs = 250, nowFn = sysNow) {
  const [now, setNow] = useState(() => nowFn());
  const fnRef = useRef(nowFn);
  fnRef.current = nowFn;
  useEffect(() => {
    const id = setInterval(() => setNow(fnRef.current()), intervalMs);
    setNow(fnRef.current());
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/**
 * Nedtælling til `endsAt`.
 * @param {number} endsAt  ms (samme ur som nowFn)
 * @param {() => number} [nowFn=Date.now]
 * @param {number} [intervalMs=250]
 * @returns {{ left: number, secs: number, done: boolean }}  left = ms tilbage (≥ 0), secs = hele sekunder rundet op
 */
export function useCountdown(endsAt, nowFn = sysNow, intervalMs = 250) {
  const now = useNow(intervalMs, nowFn);
  const left = Math.max(0, (endsAt || 0) - now);
  return { left, secs: Math.ceil(left / 1000), done: left <= 0 };
}

/**
 * Kald `fn(now)` på hver animationsramme, så længe `active` er sand. Ingen gentegning af sig selv.
 * @param {(t:number)=>void} fn
 * @param {boolean} [active=true]
 */
export function useFrame(fn, active = true) {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => {
    if (!active) return undefined;
    let id = 0;
    const loop = (t) => {
      fnRef.current(t);
      id = requestAnimationFrame(loop);
    };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  }, [active]);
}

const rootPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

/**
 * Skrump skriftstørrelsen, til teksten passer i sin beholder. Læg ref'en på det element,
 * der indeholder teksten. Elementet skal have en begrænset højde (height/max-height/flex)
 * og overflow: hidden. Måler ved ændring af deps, ved ændret størrelse og når skrifterne er hentet.
 *
 * @param {Array} deps                       fx [text]
 * @param {{ max?: number, min?: number, tol?: number }} [opts]  størrelser i rem (standard 3.3 → 1);
 *   tol = tilladt overløb i em (standard 0.25). Sæt den lavt, når boksen er så lav, at selv
 *   et lille overløb ville klippe bogstavernes underlængder.
 * @returns {import('preact').RefObject<HTMLElement>}
 */
export function useFitText(deps = [], opts = {}) {
  const ref = useRef(null);
  const max = opts.max || 3.3;
  const min = opts.min || 1;
  const tolEm = typeof opts.tol === 'number' ? opts.tol : 0.25;
  const fit = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const px = rootPx();
    // Tolerance: kursiv og store skrifter har blæk, der stikker lidt ud af linjen. Et rigtigt
    // overløb er som regel mindst en hel linje (eller et for langt ord), så en kvart em er sikker.
    const fits = () => {
      const tol = Math.max(1, parseFloat(el.style.fontSize) * tolEm);
      return el.scrollHeight <= el.clientHeight + tol && el.scrollWidth <= el.clientWidth + tol;
    };
    let lo = min * px;
    let hi = max * px;
    el.style.fontSize = hi + 'px';
    if (fits()) return;
    el.style.fontSize = lo + 'px';
    if (!fits()) return;
    for (let i = 0; i < 9; i += 1) {
      const mid = (lo + hi) / 2;
      el.style.fontSize = mid + 'px';
      if (fits()) lo = mid;
      else hi = mid;
    }
    // En anelse under grænsen: så får en brøkdel af en pixel (afrunding, en overgang, der lige
    // er ved at falde til ro) ikke teksten til at knække om på en ekstra linje bagefter.
    el.style.fontSize = Math.max(min * px, Math.floor(lo * 0.985 * 10) / 10) + 'px';
  }, [max, min, tolEm]);

  useLayoutEffect(fit, deps.concat([fit]));

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    let raf = 0;
    let lastW = 0;
    let lastH = 0;
    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(fit);
    };
    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      // Observer forælderen: vores egen størrelse ændres jo af fit() selv.
      const target = el.parentElement || el;
      ro = new ResizeObserver((list) => {
        const r = list[0] && list[0].contentRect;
        if (r && Math.abs(r.width - lastW) < 0.1 && Math.abs(r.height - lastH) < 0.1) return;
        if (r) {
          lastW = r.width;
          lastH = r.height;
        }
        schedule();
      });
      ro.observe(target);
    } else {
      window.addEventListener('resize', schedule);
    }
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedule);
    return () => {
      cancelAnimationFrame(raf);
      if (ro) ro.disconnect();
      else window.removeEventListener('resize', schedule);
    };
  }, [fit]);
  return ref;
}

/**
 * Fælles træk-hjælper med Pointer Events + setPointerCapture. Returnerer handlers, der
 * spredes på trækfladen: <div ...${drag}>. Fladen skal have `touch-action: none` (klassen .k-drag).
 *
 * @param {Object} h
 * @param {(info: DragInfo, e: PointerEvent) => (void|false)} [h.onStart]  returnér false for at afvise trækket
 * @param {(info: DragInfo, e: PointerEvent) => void} [h.onMove]
 * @param {(info: DragInfo, e: PointerEvent) => void} [h.onEnd]          også ved pointercancel (info.cancelled)
 * @param {boolean} [h.disabled]
 * @returns {{ onPointerDown: Function, onPointerMove: Function, onPointerUp: Function, onPointerCancel: Function }}
 *
 * @typedef {Object} DragInfo
 * @property {number} x  @property {number} y      nuværende klientkoordinater
 * @property {number} x0 @property {number} y0     startpunkt
 * @property {number} dx @property {number} dy     flytning siden start
 * @property {number} vx @property {number} vy     hastighed i px/ms (glattet)
 * @property {number} dt                          ms siden start
 * @property {boolean} [cancelled]
 * @property {HTMLElement} el                     elementet med handlerne
 */
export function usePointerDrag(h) {
  const hRef = useRef(h);
  hRef.current = h;
  const st = useRef(null);

  const info = (e, s) => {
    const now = performance.now();
    const dtStep = Math.max(1, now - s.lt);
    const vx = (e.clientX - s.lx) / dtStep;
    const vy = (e.clientY - s.ly) / dtStep;
    s.vx = s.vx * 0.6 + vx * 0.4;
    s.vy = s.vy * 0.6 + vy * 0.4;
    s.lx = e.clientX;
    s.ly = e.clientY;
    s.lt = now;
    return {
      x: e.clientX, y: e.clientY, x0: s.x0, y0: s.y0,
      dx: e.clientX - s.x0, dy: e.clientY - s.y0,
      vx: s.vx, vy: s.vy, dt: now - s.t0, el: s.el,
    };
  };

  const onPointerDown = useCallback((e) => {
    const cur = hRef.current;
    if (cur.disabled || st.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const now = performance.now();
    const s = { id: e.pointerId, x0: e.clientX, y0: e.clientY, lx: e.clientX, ly: e.clientY, t0: now, lt: now, vx: 0, vy: 0, el: e.currentTarget };
    const i = { x: e.clientX, y: e.clientY, x0: s.x0, y0: s.y0, dx: 0, dy: 0, vx: 0, vy: 0, dt: 0, el: s.el };
    if (cur.onStart && cur.onStart(i, e) === false) return;
    st.current = s;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch (err) {
      /* ældre browsere */
    }
  }, []);

  const onPointerMove = useCallback((e) => {
    const s = st.current;
    if (!s || e.pointerId !== s.id) return;
    const i = info(e, s);
    if (hRef.current.onMove) hRef.current.onMove(i, e);
  }, []);

  const end = (cancelled) => (e) => {
    const s = st.current;
    if (!s || e.pointerId !== s.id) return;
    const i = info(e, s);
    i.cancelled = cancelled;
    st.current = null;
    try {
      if (s.el.hasPointerCapture && s.el.hasPointerCapture(e.pointerId)) s.el.releasePointerCapture(e.pointerId);
    } catch (err) {
      /* ignorér */
    }
    if (hRef.current.onEnd) hRef.current.onEnd(i, e);
  };
  const onPointerUp = useCallback(end(false), []);
  const onPointerCancel = useCallback(end(true), []);

  return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel };
}

/** true hvis brugeren har bedt om mindre bevægelse. Følger ændringer. */
export function useReducedMotion() {
  const get = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [rm, setRm] = useState(get);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return undefined;
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setRm(mq.matches);
    if (mq.addEventListener) mq.addEventListener('change', on);
    else if (mq.addListener) mq.addListener(on);
    return () => {
      if (mq.removeEventListener) mq.removeEventListener('change', on);
      else if (mq.removeListener) mq.removeListener(on);
    };
  }, []);
  return rm;
}

/**
 * Tid (ms) siden komponenten blev monteret, opdateret på hver ramme indtil `untilMs`.
 * Praktisk til Reveal-tidslinjer: const t = useElapsed(5000); if (t > 1200) …
 * @param {number} untilMs
 * @returns {number}
 */
export function useElapsed(untilMs) {
  const t0 = useRef(0);
  const [t, setT] = useState(0);
  useEffect(() => {
    t0.current = performance.now();
    let id = 0;
    const loop = () => {
      const e = performance.now() - t0.current;
      setT(e);
      if (e < untilMs) id = requestAnimationFrame(loop);
    };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  }, [untilMs]);
  return t;
}

/**
 * Tidslinje i trin: returnerer det højeste trin-indeks, hvis tidspunkt (ms efter montering) er nået.
 * useTimeline([0, 600, 2200]) → 0, så 1 efter 600 ms, så 2 efter 2200 ms. Billig: kun én timer ad gangen.
 * @param {number[]} marks stigende ms
 * @returns {number}
 */
export function useTimeline(marks) {
  const [step, setStep] = useState(-1);
  const key = marks.join(',');
  useEffect(() => {
    const ids = marks.map((ms, i) => setTimeout(() => setStep((s) => (i > s ? i : s)), ms));
    return () => ids.forEach(clearTimeout);
  }, [key]);
  return step;
}
