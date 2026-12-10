// ============================================================================
// Storskærmens egne små byggeklodser (oven på UI-kittet): tidshooks, midnatsuret,
// toastmasterens linje, rumkode-mærket, rangering m.m.
// ============================================================================

import { html, useState, useEffect, useRef, useMemo } from '../vendor/preact-htm.js';
import { cx, clamp } from '../lib/util.js';
import { num } from '../lib/format.js';
import { PLAYER_COLORS } from '../game/protocol.js';
import { midnightText, handAngles } from '../landing/countdown.js';

/** Gentegn hvert `ms` (så længe `active`). */
export function useTick(ms = 100, active = true) {
  const [, set] = useState(0);
  useEffect(() => {
    if (!active) return undefined;
    const id = setInterval(() => set((x) => (x + 1) % 1e9), ms);
    return () => clearInterval(id);
  }, [ms, active]);
}

/** ms siden `at` på serverens ur (gentegner hvert `ms`). */
export function useSince(now, at, ms = 100, active = true) {
  useTick(ms, active);
  return now() - at;
}

/** Højeste indeks i `marks`, hvis tidspunkt er nået (−1 = intet endnu). */
export function stepOf(elapsed, marks) {
  let s = -1;
  for (let i = 0; i < marks.length; i += 1) if (elapsed >= marks[i]) s = i;
  return s;
}

/**
 * Kald fn(step) hver gang `step` vokser, MENS komponenten er monteret — ikke ved montering
 * (så en genindlæsning midt i en scene ikke afspiller alle lydene på én gang).
 */
export function useOnStep(step, fn) {
  const last = useRef(step);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => {
    if (step > last.current) {
      for (let s = last.current + 1; s <= step; s += 1) {
        try {
          fnRef.current(s);
        } catch (e) {
          /* lyd/effekt må aldrig vælte scenen */
        }
      }
    }
    last.current = step;
  }, [step]);
}

/** Spillerens farve som hex (til fyrværkeri). */
export function hexOf(color) {
  const c = PLAYER_COLORS.find((x) => x.name === color);
  return c ? c.hex : '#FFC53D';
}

/** pid → plads ud fra en score-tabel (delte pladser: 1, 1, 3). */
export function ranksFrom(scores, order) {
  const pids = order.slice().sort((a, b) => (scores[b] || 0) - (scores[a] || 0) || order.indexOf(a) - order.indexOf(b));
  const rank = {};
  pids.forEach((pid, i) => {
    rank[pid] = i > 0 && scores[pids[i - 1]] === scores[pid] ? rank[pids[i - 1]] : i + 1;
  });
  return { rank, order: pids };
}

/** Tal der tæller op fra `from` til `to` (starter efter `delay` ms). */
export function CountUp({ from = 0, to, ms = 900, delay = 0, class: cls }) {
  const [v, setV] = useState(from);
  useEffect(() => {
    let raf = 0;
    let t0 = 0;
    if (from === to) {
      setV(to);
      return undefined;
    }
    setV(from);
    const timer = setTimeout(() => {
      const step = (t) => {
        if (!t0) t0 = t;
        const k = clamp((t - t0) / ms, 0, 1);
        const e = 1 - Math.pow(1 - k, 3);
        setV(Math.round(from + (to - from) * e));
        if (k < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    }, delay);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(raf);
    };
  }, [from, to, ms, delay]);
  return html`<span class=${cx('tv-num', cls)}>${num(v)}</span>`;
}

/** Et lille rigtigt ur med "X dage til nytår" / "X t Y min til midnat". */
export function MiniClock({ class: cls }) {
  useTick(15000);
  const d = new Date();
  const a = handAngles(d);
  const txt = midnightText(d);
  return html`<div class=${cx('tv-miniclock', txt.mode === 'eve' && 'is-eve', cls)}>
    <svg viewBox="-50 -50 100 100" class="tv-miniclock-face" aria-hidden="true">
      <circle r="46" class="tv-mc-face" />
      ${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => html`<line key=${i} x1="0" y1="-38" x2="0" y2=${i % 3 === 0 ? -30 : -34} transform=${`rotate(${i * 30})`} class="tv-mc-tick" />`)}
      <line x1="0" y1="4" x2="0" y2="-22" class="tv-mc-hour" transform=${`rotate(${a.hour})`} />
      <line x1="0" y1="6" x2="0" y2="-33" class="tv-mc-min" transform=${`rotate(${a.minute})`} />
      <circle r="4" class="tv-mc-dot" />
    </svg>
    <span class="tv-miniclock-text">${txt.text}</span>
  </div>`;
}

/** Toastmasterens replik — Fraunces kursiv, popper ind. */
export function ToastLine({ text, class: cls, delay = 0 }) {
  if (!text) return null;
  return html`<p class=${cx('tv-toast', cls)} style=${{ animationDelay: delay + 'ms' }}>
    <span class="tv-toast-mark" aria-hidden="true">“</span>${text}<span class="tv-toast-mark" aria-hidden="true">”</span>
  </p>`;
}

/** Rumkode + adresse (så nye gæster kan komme ind undervejs). */
export function RoomTag({ rt, class: cls }) {
  if (!rt || !rt.online) return null;
  return html`<div class=${cx('tv-roomtag', cls)}>
    <span class="tv-roomtag-url">${rt.displayUrl}</span>
    <span class="tv-roomtag-code">${rt.code}</span>
  </div>`;
}

/** Bogstavbrikker til rumkoden. */
export function CodeTiles({ code, size = 'lg' }) {
  const letters = Array.from(String(code || ''));
  return html`<div class=${cx('tv-tiles', `tv-tiles--${size}`)} aria-label=${'Rumkode ' + code}>
    ${letters.map((ch, i) => html`<span key=${i} class="tv-tile" style=${{ '--i': i, '--r': ((i % 2 ? 1 : -1) * (1 + (i % 3))) + 'deg' }}>${ch}<small>${i + 1}</small></span>`)}
  </div>`;
}

/** Midnatsuret (finalen): papirskive, viserne tæt på 12. `f` = 0..1 (0 = 11.55, 1 = 12.00). */
export function MidnightDial({ f = 0, class: cls }) {
  const k = clamp(f, 0, 1);
  const minute = -30 + 30 * k; // 55 min → 60 min
  const hour = -2.5 + 2.5 * k;
  const sec = (k * 300 * 6) % 360;
  return html`<div class=${cx('tv-dial', k >= 1 && 'is-twelve', cls)}>
    <svg viewBox="-110 -110 220 230" aria-hidden="true">
      <circle cx="0" cy="10" r="100" class="tv-dial-shadow" />
      <circle r="100" class="tv-dial-face" />
      <circle r="88" class="tv-dial-ring" />
      ${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => html`<text key=${i} x=${Math.sin((i * Math.PI) / 6) * 72} y=${-Math.cos((i * Math.PI) / 6) * 72}
        class=${cx('tv-dial-num', i === 0 && 'is-xii')} text-anchor="middle" dominant-baseline="central">${['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'][i]}</text>`)}
      ${Array.from({ length: 60 }, (_, i) => (i % 5 ? html`<line key=${'m' + i} x1="0" y1="-93" x2="0" y2="-89" transform=${`rotate(${i * 6})`} class="tv-dial-tick" />` : null))}
      <path d="M -5 8 L 0 -50 L 5 8 Z" class="tv-dial-hour" transform=${`rotate(${hour})`} />
      <path d="M -3.5 10 L 0 -80 L 3.5 10 Z" class="tv-dial-min" transform=${`rotate(${minute})`} />
      <line x1="0" y1="16" x2="0" y2="-84" class="tv-dial-sec" transform=${`rotate(${sec})`} />
      <circle r="7" class="tv-dial-pin" />
    </svg>
  </div>`;
}

/** Huskeseddel for et objekt, der kun skal regnes én gang pr. nøgle. */
export function useOnce(fn, key) {
  return useMemo(fn, [key]);
}
