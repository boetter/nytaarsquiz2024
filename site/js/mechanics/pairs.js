// ============================================================================
// "Serpentinerne" (pairs) — fire papirbrikker til venstre (q.left, fast rækkefølge) og fire
// til højre (q.right, seedet blandet). Forbind dem med krøllede serpentiner: tryk på én i
// hver kolonne, eller træk fra den ene til den anden. Tryk på en forbundet brik løsner den;
// forbinder man en brik, der allerede er bundet, flyttes serpentinen.
// value = [indeks i q.right | null, …] pr. plads i q.left (facit: value[i] === i).
// ============================================================================

import { html, useState, useEffect, useLayoutEffect, useRef, useMemo } from '../vendor/preact-htm.js';
import { defineMechanic } from './contract.js';
import { shuffledIndices } from '../lib/rng.js';
import { cx, colorVar } from '../lib/util.js';
import { num } from '../lib/format.js';
import { useTimeline } from '../lib/hooks.js';
import { Avatar } from '../ui/kit.js';
import { PLAYER_COLORS } from '../game/protocol.js';

/** Serpentinernes farver pr. venstre-brik (ikke rød/grøn: de betyder forkert/rigtigt). */
export const PAIR_COLORS = ['pink', 'cyan', 'orange', 'violet'];

// Afsløringens tidslinje (ms)
const T_THREADS = 150;   // alles tråde tegnes
const T_GOLD = 1500;     // første guldserpentine
const T_EACH = 1000;     // pr. par
const T_AVA = 520;       // avatarer efter serpentinen
const T_TAIL = 800;
const finalAt = (n) => T_GOLD + T_EACH * n;

/** Højre kolonnes rækkefølge: rightOrder[pos] = indeks i q.right. Aldrig den rigtige. */
export function rightOrder(q, seed) {
  const o = shuffledIndices(q.right.length, seed + ':' + q.id);
  if (o.every((v, i) => v === i)) o.push(o.shift());
  return o;
}

const emptyLinks = (n) => new Array(n).fill(null);
function cleanLinks(v, n) {
  const out = emptyLinks(n);
  if (!Array.isArray(v)) return out;
  const used = {};
  for (let i = 0; i < n; i += 1) {
    const r = v[i];
    if (Number.isInteger(r) && r >= 0 && r < n && !used[r]) {
      out[i] = r;
      used[r] = true;
    }
  }
  return out;
}

const hexOf = (name) => {
  const c = PLAYER_COLORS.find((p) => p.name === name);
  return c ? c.hex : '#FFC53D';
};

/**
 * En krøllet serpentine fra (x1,y1) til (x2,y2): en trokoide langs linjen, hvor krøllerne
 * vokser ind mod midten (enderne sidder pænt fast i knuderne).
 * @param {number} pitch  ønsket afstand mellem krøllerne i px
 * @param {number} flip   1 / -1: hvilken side krøllerne vender til
 */
export function curlPath(x1, y1, x2, y2, pitch, flip = 1, curl = 1.75) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const L = Math.hypot(dx, dy);
  if (L < 1) return `M ${x1} ${y1}`;
  const ux = dx / L;
  const uy = dy / L;
  const nx = -uy * flip;
  const ny = ux * flip;
  const m = Math.max(2, Math.round(L / pitch) + 1);
  const T = Math.PI * 2 * m;
  const a = L / T;
  const amp = a * curl;
  const steps = m * 26;
  let d = '';
  for (let s = 0; s <= steps; s += 1) {
    const p = s / steps;
    const th = T * p;
    const b = amp * Math.pow(Math.sin(Math.PI * p), 0.75);
    const along = a * th - b * Math.sin(th);
    const perp = -b * Math.cos(th);
    const x = x1 + ux * along + nx * perp;
    const y = y1 + uy * along + ny * perp;
    d += (s ? ' L ' : 'M ') + x.toFixed(1) + ' ' + y.toFixed(1);
  }
  return d;
}

/** Et papirbånd: hård skygge, blækkant og farvet bånd (+ evt. tegn-ind-animation). */
function Ribbon({ d, color, cls, style, draw }) {
  const extra = draw ? { pathLength: 1 } : {};
  return html`<g class=${cx('m-pairs-ribbon', draw && 'is-draw', cls)} style=${Object.assign({ '--rc': color }, style || {})}>
    <path d=${d} class="m-pairs-rib-shadow" ...${extra} />
    <path d=${d} class="m-pairs-rib-ink" ...${extra} />
    <path d=${d} class="m-pairs-rib-band" ...${extra} />
  </g>`;
}

/**
 * Mål knudernes placering i brættets koordinater (offset-mål: upåvirket af transform, så
 * stierne også passer, når storskærmen skalerer afsløringen ned). Måler igen ved resize.
 */
function useKnots(boardRef, deps) {
  const [geo, setGeo] = useState(null);
  const measure = () => {
    const b = boardRef.current;
    if (!b) return;
    const g = { w: b.offsetWidth, h: b.offsetHeight, L: [], R: [], rem: parseFloat(getComputedStyle(document.documentElement).fontSize) || 16 };
    b.querySelectorAll('[data-side]').forEach((el) => {
      const side = el.getAttribute('data-side');
      const pos = Number(el.getAttribute('data-pos'));
      // brikken kan ligge i en celle; gå op til brættet
      let x = 0;
      let y = 0;
      let n = el;
      while (n && n !== b) {
        x += n.offsetLeft;
        y += n.offsetTop;
        n = n.offsetParent;
      }
      const cy = y + el.offsetHeight / 2;
      if (side === 'L') g.L[pos] = { x: x + el.offsetWidth, y: cy };
      else g.R[pos] = { x, y: cy };
    });
    setGeo((old) => (old && JSON.stringify(old) === JSON.stringify(g) ? old : g));
  };
  useLayoutEffect(measure, deps);
  useEffect(() => {
    const b = boardRef.current;
    if (!b) return undefined;
    let raf = 0;
    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(measure);
    };
    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(schedule);
      ro.observe(b);
    }
    window.addEventListener('resize', schedule);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedule);
    return () => {
      cancelAnimationFrame(raf);
      if (ro) ro.disconnect();
      window.removeEventListener('resize', schedule);
    };
  }, []);
  return geo;
}

function Titles({ q }) {
  if (!q.leftTitle && !q.rightTitle) return null;
  return html`<div class="m-pairs-titles">
    <span class="m-pairs-title">${q.leftTitle || ''}</span>
    <span class="m-pairs-title">${q.rightTitle || ''}</span>
  </div>`;
}

/** Én papirbrik. side 'L' har knuden til højre, 'R' til venstre. Skriften sættes pr. kolonne (useColumnFit). */
function Tile({ side, pos, text, color, state, children, tilt, onKey, pressed, disabled }) {
  // onKey sat = brikken kan betjenes med tastatur (Tab + Enter/mellemrum), som et tryk
  const kb = onKey ? { tabIndex: disabled ? -1 : 0, role: 'button', 'aria-pressed': pressed ? 'true' : 'false', 'aria-disabled': disabled ? 'true' : null, onKeyDown: onKey } : null;
  return html`<div class=${cx('m-pairs-tile', `is-${side === 'L' ? 'left' : 'right'}`, state)}
      data-side=${side} data-pos=${pos} ...${kb}
      style=${{ '--pc': color ? colorVar(color) : null, '--i': pos, '--tilt': (tilt || 0) + 'deg', gridRow: pos + 1 }}>
    <span class="m-pairs-text">${text}</span>
    ${children}
    <span class="m-pairs-knot" aria-hidden="true"></span>
  </div>`;
}

/**
 * Fælles skriftstørrelse pr. kolonne: den største, hvor ALLE brikker i kolonnen kan være uden
 * at dele ord. Kan selv den mindste ikke, må ordene deles (orddeling/ombrydning) i stedet for,
 * at ét kort krymper alene. Måler igen ved resize og når skrifterne er hentet.
 */
function useColumnFit(boardRef, maxRem, minRem, minPx, deps) {
  const fit = () => {
    const b = boardRef.current;
    if (!b || typeof document === 'undefined') return;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const hi0 = maxRem * rem;
    const lo0 = Math.min(hi0, Math.max(minRem * rem, minPx || 0));
    ['L', 'R'].forEach((side) => {
      const els = Array.prototype.slice.call(b.querySelectorAll(`[data-side="${side}"] .m-pairs-text`));
      if (!els.length) return;
      const set = (px) => els.forEach((e) => { e.style.fontSize = px.toFixed(1) + 'px'; });
      // Bredden måles uden slør: selv 1-2 px for bred tekst bliver skåret af kortets kant
      const fits = () => els.every((e) => e.scrollHeight <= e.clientHeight + 1 && e.scrollWidth <= e.clientWidth);
      els.forEach((e) => e.classList.remove('is-break'));
      set(hi0);
      if (fits()) return;
      set(lo0);
      if (!fits()) {
        els.forEach((e) => e.classList.add('is-break'));
        if (!fits()) set(lo0 * 0.86);
        return;
      }
      let lo = lo0;
      let hi = hi0;
      for (let i = 0; i < 8; i += 1) {
        const mid = (lo + hi) / 2;
        set(mid);
        if (fits()) lo = mid;
        else hi = mid;
      }
      set(Math.floor(lo * 10) / 10);
    });
  };
  useLayoutEffect(fit, deps);
  useEffect(() => {
    const b = boardRef.current;
    if (!b) return undefined;
    let raf = 0;
    let lw = 0;
    let lh = 0;
    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(fit);
    };
    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        if (Math.abs(b.offsetWidth - lw) < 1 && Math.abs(b.offsetHeight - lh) < 1) return;
        lw = b.offsetWidth;
        lh = b.offsetHeight;
        schedule();
      });
      ro.observe(b);
    } else window.addEventListener('resize', schedule);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedule);
    return () => {
      cancelAnimationFrame(raf);
      if (ro) ro.disconnect();
      else window.removeEventListener('resize', schedule);
    };
  }, []);
}

// ---------------------------------------------------------------------------
// Mobil
// ---------------------------------------------------------------------------
function Input({ q, seed, value, onChange, locked, timeLeft, ctx }) {
  const n = q.left.length;
  const ro = useMemo(() => rightOrder(q, seed), [q.id, seed]);
  const [links, setLinks] = useState(() => cleanLinks(value, n));
  const [sel, setSel] = useState(null); // { side, pos }
  const [drag, setDrag] = useState(null); // { side, pos, x, y, over }
  const boardRef = useRef(null);
  const st = useRef(null);
  const linksRef = useRef(links);
  linksRef.current = links;
  const geo = useKnots(boardRef, [q.id]);
  useColumnFit(boardRef, 1.2, 0.9, 15, [q.id]);
  const [gone, setGone] = useState([]); // serpentiner, der netop er løsnet (animeres væk)
  const [shake, setShake] = useState(null);
  const partialSent = useRef(false);

  useEffect(() => {
    if (Array.isArray(value)) {
      const v = cleanLinks(value, n);
      if (v.join() !== linksRef.current.join()) setLinks(v);
    }
  }, [Array.isArray(value) ? value.join() : '']);

  // "Lås parrene" tændes først, når alle fire er bundet. Løber tiden ud før, sendes det
  // halve svar alligevel i sidste sekund (så de bundne par stadig giver point).
  const full = (ls) => ls.every((r) => r !== null);
  const emit = (next) => {
    setLinks(next);
    partialSent.current = false;
    onChange(full(next) ? next.slice() : null);
  };
  useEffect(() => {
    if (locked || partialSent.current || timeLeft === undefined || timeLeft > 1300) return;
    const ls = linksRef.current;
    if (!full(ls) && ls.some((r) => r !== null)) {
      partialSent.current = true;
      onChange(ls.slice());
    }
  }, [timeLeft, locked]);
  // pos i højre kolonne → indeks i q.right og omvendt
  const rightIdx = (pos) => ro[pos];
  const rightPos = (ri) => ro.indexOf(ri);
  const leftOfRight = (ri, ls) => ls.indexOf(ri);
  const isLinked = (side, pos, ls) => (side === 'L' ? ls[pos] !== null : leftOfRight(rightIdx(pos), ls) !== -1);

  const connect = (a, b) => {
    const l = a.side === 'L' ? a.pos : b.pos;
    const ri = rightIdx(a.side === 'R' ? a.pos : b.pos);
    const next = linksRef.current.slice();
    const prev = next.indexOf(ri);
    if (prev !== -1) next[prev] = null; // flyt serpentinen
    next[l] = ri;
    ctx.buzz([10, 30, 14]);
    ctx.sfx('pop');
    emit(next);
    setSel(null);
  };
  const loosen = (side, pos, animate) => {
    const next = linksRef.current.slice();
    const l = side === 'L' ? pos : leftOfRight(rightIdx(pos), next);
    if (l === -1 || next[l] === null) return;
    if (animate && geo) {
      const a = geo.L[l];
      const b = geo.R[rightPos(next[l])];
      if (a && b) {
        const g = { key: 'g' + Date.now(), d: curlPath(a.x, a.y, b.x, b.y, 40, l % 2 ? -1 : 1, 1.55), c: colorVar(PAIR_COLORS[l]) };
        setGone((x) => x.concat([g]));
        setTimeout(() => setGone((x) => x.filter((y) => y !== g)), 520);
      }
      const sh = { side, pos };
      setShake(sh);
      setTimeout(() => setShake((x) => (x === sh ? null : x)), 480);
      ctx.sfx('whoosh');
    }
    next[l] = null;
    emit(next);
  };

  const tap = (t) => {
    const ls = linksRef.current;
    if (sel && sel.side !== t.side) {
      connect(sel, t);
      return;
    }
    if (sel && sel.side === t.side && sel.pos === t.pos) {
      setSel(null);
      ctx.buzz(6);
      return;
    }
    if (!sel && isLinked(t.side, t.pos, ls)) {
      // løsn serpentinen – brikken bliver valgt, så den kan bindes et andet sted
      loosen(t.side, t.pos, true);
      ctx.buzz([6, 40, 6]);
      setSel(t);
      return;
    }
    ctx.buzz(8);
    setSel(t);
  };

  const local = (e) => {
    const b = boardRef.current;
    const r = b.getBoundingClientRect();
    const k = b.offsetWidth / (r.width || 1);
    return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k };
  };
  const tileAt = (e) => {
    if (typeof document === 'undefined') return null;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const t = el && el.closest ? el.closest('[data-side]') : null;
    if (!t || !boardRef.current.contains(t)) return null;
    return { side: t.getAttribute('data-side'), pos: Number(t.getAttribute('data-pos')) };
  };

  const onTileKey = (side, pos) => (e) => {
    if (locked || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
    e.preventDefault();
    tap({ side, pos });
  };

  const onPointerDown = (e) => {
    if (locked || st.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const t = tileAt(e);
    if (!t) return;
    st.current = { id: e.pointerId, t, x0: e.clientX, y0: e.clientY, moving: false };
    try {
      boardRef.current.setPointerCapture(e.pointerId);
    } catch (err) {
      /* ældre browsere */
    }
  };
  const onPointerMove = (e) => {
    const s = st.current;
    if (!s || e.pointerId !== s.id) return;
    if (!s.moving) {
      if (Math.hypot(e.clientX - s.x0, e.clientY - s.y0) < 9) return;
      s.moving = true;
      // tag fat i serpentinen: en bundet brik løsnes og følger fingeren
      if (isLinked(s.t.side, s.t.pos, linksRef.current)) loosen(s.t.side, s.t.pos);
      setSel(null);
      ctx.buzz(8);
    }
    const p = local(e);
    const over = tileAt(e);
    setDrag({ side: s.t.side, pos: s.t.pos, x: p.x, y: p.y, over: over && over.side !== s.t.side ? over : null });
  };
  const onPointerEnd = (e) => {
    const s = st.current;
    if (!s || e.pointerId !== s.id) return;
    st.current = null;
    try {
      const b = boardRef.current;
      if (b && b.hasPointerCapture && b.hasPointerCapture(e.pointerId)) b.releasePointerCapture(e.pointerId);
    } catch (err) {
      /* ignorér */
    }
    if (!s.moving) {
      if (e.type !== 'pointercancel') tap(s.t);
      return;
    }
    const over = e.type === 'pointercancel' ? null : tileAt(e);
    setDrag(null);
    if (over && over.side !== s.t.side) connect(s.t, over);
    else ctx.buzz(4);
  };

  // Hvilken venstre-brik bestemmer farven på en løs serpentine?
  const dragColor = drag
    ? drag.side === 'L' ? PAIR_COLORS[drag.pos] : drag.over ? PAIR_COLORS[drag.over.pos] : null
    : null;

  const lit = (side, pos) => {
    if (drag && drag.over && drag.over.side === side && drag.over.pos === pos) return 'is-target';
    const loosed = shake && shake.side === side && shake.pos === pos && 'is-loosed';
    if ((sel && sel.side === side && sel.pos === pos) || (drag && drag.side === side && drag.pos === pos)) return cx('is-picked', loosed);
    return loosed || null;
  };
  const longest = Math.max(...q.left.concat(q.right).map((t) => t.length));
  const any = sel || drag;
  const missing = links.filter((r) => r === null).length;
  // Anden halvdel af første vink skjules i en lav ramme (.k-pa.is-short), så vinket kan stå på én linje
  const hint = missing === n ? html`Tryk på en brik i hver side<span class="m-pairs-hint-more"> – eller træk en serpentine</span>`
    : missing ? `Mangler ${missing} ${missing === 1 ? 'forbindelse' : 'forbindelser'}, før du kan låse`
      : 'Alle fire er bundet. Lås parrene!';

  return html`<div class=${cx('m-pairs-in', locked && 'is-locked', any && 'is-choosing', longest > 22 && 'is-long')}>
    <${Titles} q=${q} />
    <div class="m-pairs-board k-drag" ref=${boardRef}
        onPointerDown=${onPointerDown} onPointerMove=${onPointerMove} onPointerUp=${onPointerEnd} onPointerCancel=${onPointerEnd}>
      ${q.left.map((t, i) => html`<${Tile} key=${'L' + i} side="L" pos=${i} text=${t}
          onKey=${onTileKey('L', i)} disabled=${locked} pressed=${!!(sel && sel.side === 'L' && sel.pos === i)}
          color=${links[i] !== null || (sel && sel.side === 'L' && sel.pos === i) || (drag && drag.side === 'L' && drag.pos === i) ? PAIR_COLORS[i] : null}
          state=${cx(links[i] !== null && 'is-linked', lit('L', i), sel && sel.side === 'R' && 'is-goal')} />`)}
      ${ro.map((ri, p) => {
        const l = links.indexOf(ri);
        return html`<${Tile} key=${'R' + p} side="R" pos=${p} text=${q.right[ri]}
          onKey=${onTileKey('R', p)} disabled=${locked} pressed=${!!(sel && sel.side === 'R' && sel.pos === p)}
          color=${l !== -1 ? PAIR_COLORS[l] : drag && drag.over && drag.over.side === 'R' && drag.over.pos === p && drag.side === 'L' ? PAIR_COLORS[drag.pos] : null}
          state=${cx(l !== -1 && 'is-linked', lit('R', p), sel && sel.side === 'L' && 'is-goal')} />`;
      })}
      ${geo ? html`<svg class="m-pairs-svg" width=${geo.w} height=${geo.h} viewBox=${`0 0 ${geo.w} ${geo.h}`} aria-hidden="true">
        ${links.map((ri, i) => {
          if (ri === null) return null;
          const a = geo.L[i];
          const b = geo.R[rightPos(ri)];
          if (!a || !b) return null;
          const c = colorVar(PAIR_COLORS[i]);
          return html`<g key=${'s' + i + '-' + ri}>
            <${Ribbon} d=${curlPath(a.x, a.y, b.x, b.y, 40, i % 2 ? -1 : 1, 1.55)} color=${c} draw cls="is-snap" />
            <circle class="m-pairs-pin" cx=${a.x} cy=${a.y} r=${geo.rem * 0.48} style=${{ '--rc': c }} />
            <circle class="m-pairs-pin" cx=${b.x} cy=${b.y} r=${geo.rem * 0.48} style=${{ '--rc': c }} />
          </g>`;
        })}
        ${gone.map((g) => html`<${Ribbon} key=${g.key} d=${g.d} color=${g.c} draw cls="is-unsnap" />`)}
        ${drag ? (() => {
          const a = drag.side === 'L' ? geo.L[drag.pos] : geo.R[drag.pos];
          if (!a) return null;
          return html`<${Ribbon} d=${curlPath(a.x, a.y, drag.x, drag.y, 40, 1, 1.55)} color=${dragColor ? colorVar(dragColor) : 'var(--snow)'} cls="is-loose" />`;
        })() : null}
      </svg>` : null}
    </div>
    <div class=${cx('m-pairs-hint', missing === 0 && 'is-done')} aria-live="polite">${locked ? '' : hint}</div>
  </div>`;
}

/** Mine forbindelser med ✓/✗ ud for de rigtige par. */
function Mine({ q, value }) {
  const n = q.left.length;
  const links = cleanLinks(value, n);
  return html`<div class="m-pairs-mine">
    ${q.left.map((l, i) => {
      const mineR = links[i];
      const ok = mineR === i;
      return html`<div key=${i} class=${cx('m-pairs-mrow', ok ? 'is-ok' : 'is-bad')}>
        <span class="m-pairs-mchip is-left">${l}</span>
        <svg class="m-pairs-mserp" viewBox="0 0 60 24" preserveAspectRatio="none" aria-hidden="true">
          <path d=${curlPath(2, 12, 58, 12, 26, 1, 1.6)} class="m-pairs-mserp-ink" />
          <path d=${curlPath(2, 12, 58, 12, 26, 1, 1.6)} class="m-pairs-mserp-band" />
        </svg>
        <span class="m-pairs-mchip is-right">${q.right[i]}
          ${!ok ? html`<span class="m-pairs-mine-you">${mineR === null ? 'Du forbandt den ikke' : 'Du valgte: ' + q.right[mineR]}</span>` : null}
        </span>
        <span class="m-pairs-mmark" aria-hidden="true">${ok ? '✓' : '✗'}</span>
      </div>`;
    })}
  </div>`;
}

// ---------------------------------------------------------------------------
// TV
// ---------------------------------------------------------------------------
const TILTS = [-0.6, 0.5, -0.3, 0.7];

function Stage({ q, seed }) {
  const ro = useMemo(() => rightOrder(q, seed), [q.id, seed]);
  const boardRef = useRef(null);
  const geo = useKnots(boardRef, [q.id]);
  useColumnFit(boardRef, 2.5, 1.4, 0, [q.id]);
  return html`<div class=${cx('m-pairs-tv', 'is-stage')}>
    <${Titles} q=${q} />
    <div class="m-pairs-board" ref=${boardRef}>
      ${q.left.map((t, i) => html`<${Tile} key=${'L' + i} side="L" pos=${i} text=${t} color=${PAIR_COLORS[i]} tilt=${TILTS[i]} />`)}
      ${ro.map((ri, p) => html`<${Tile} key=${'R' + p} side="R" pos=${p} text=${q.right[ri]} tilt=${-TILTS[p]} />`)}
      ${geo ? html`<svg class="m-pairs-svg" width=${geo.w} height=${geo.h} viewBox=${`0 0 ${geo.w} ${geo.h}`} aria-hidden="true">
        ${q.left.map((_, i) => {
          const a = geo.L[i];
          const b = geo.R[0];
          if (!a || !b) return null;
          const len = (b.x - a.x) * 0.36;
          return html`<${Ribbon} key=${'e' + i} d=${curlPath(a.x, a.y, a.x + len, a.y + len * 0.28, 70, i % 2 ? -1 : 1)}
            color=${colorVar(PAIR_COLORS[i])} cls="is-wave" style=${{ transformOrigin: `${a.x}px ${a.y}px`, animationDelay: i * -0.7 + 's' }} />`;
        })}
      </svg>` : null}
    </div>
  </div>`;
}

function Reveal({ q, seed, entries, ctx }) {
  const n = q.left.length;
  const ro = useMemo(() => rightOrder(q, seed), [q.id, seed]);
  const boardRef = useRef(null);
  const geo = useKnots(boardRef, [q.id]);
  useColumnFit(boardRef, 2.3, 1.3, 0, [q.id]);
  // Trin: [tråde, guld 0, avatarer 0, guld 1, avatarer 1, …, finale]
  const marks = useMemo(() => {
    const m = [T_THREADS];
    for (let i = 0; i < n; i += 1) {
      m.push(T_GOLD + i * T_EACH);
      m.push(T_GOLD + i * T_EACH + T_AVA);
    }
    m.push(finalAt(n));
    return m;
  }, [n]);
  const tl = useTimeline(marks);
  const last = marks.length - 1;
  const step = ctx.reducedMotion ? last : tl;
  const gold = (i) => step >= 1 + 2 * i;
  const shown = (i) => step >= 2 + 2 * i;
  const final = step >= last;

  const answered = entries.filter((e) => Array.isArray(e.value) && e.value.some((v) => v !== null && v !== undefined));
  const missing = entries.filter((e) => !answered.includes(e));
  const perfect = answered.filter((e) => q.left.every((_, i) => e.value[i] === i));
  const dense = answered.length > 10;

  useEffect(() => {
    if (step < 1) return;
    if (step === last) {
      if (perfect.length) {
        ctx.sfx('fanfare');
        const b = boardRef.current;
        if (b && typeof window !== 'undefined') {
          const r = b.getBoundingClientRect();
          ctx.fx.confetti({
            x: (r.left + r.width / 2) / window.innerWidth,
            y: (r.top + r.height * 0.4) / window.innerHeight,
            count: Math.min(220, 80 + perfect.length * 14),
            colors: perfect.map((e) => hexOf(e.player.color)),
          });
        }
      } else ctx.sfx('ding');
      return;
    }
    if (step % 2 === 1) ctx.sfx('whoosh');
    else ctx.sfx('pop');
  }, [step]);

  const cap = dense ? 12 : 6;

  // Alles tråde: let buede streger i spillernes farver (bundter viser, hvad stuen troede)
  const threads = [];
  if (geo) {
    answered.forEach((e, k) => {
      const spread = (k - (answered.length - 1) / 2) * (dense ? 1.6 : 3.2);
      for (let i = 0; i < n; i += 1) {
        const ri = e.value[i];
        if (!Number.isInteger(ri)) continue;
        const a = geo.L[i];
        const b = geo.R[ro.indexOf(ri)];
        if (!a || !b) continue;
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2 + spread * 2.2;
        threads.push(html`<path key=${e.player.pid + i} class="m-pairs-thread" d=${`M ${a.x} ${a.y} Q ${mx} ${my} ${b.x} ${b.y}`}
          pathLength="1" style=${{ '--tc': colorVar(e.player.color), animationDelay: Math.round(k * Math.min(40, 900 / answered.length)) + 'ms' }} />`);
      }
    });
  }

  return html`<div class=${cx('m-pairs-tv', 'is-reveal', final && 'is-final', dense && 'is-dense', answered.length > 0 && 'has-trays')}>
    <${Titles} q=${q} />
    <div class=${cx('m-pairs-board', step >= 1 && 'is-golden')} ref=${boardRef}>
      ${q.left.map((t, i) => html`<${Tile} key=${'L' + i} side="L" pos=${i} text=${t} tilt=${TILTS[i]}
        state=${cx(gold(i) ? 'is-hit' : step >= 1 && 'is-wait')} />`)}
      ${ro.map((ri, p) => {
        const who = answered.filter((e) => e.value[ri] === ri);
        return html`<${Tile} key=${'R' + p} side="R" pos=${p} text=${q.right[ri]} tilt=${-TILTS[p]}
          state=${cx(gold(ri) ? 'is-hit' : step >= 1 && 'is-wait')}>
          <span class=${cx('m-pairs-tray', shown(ri) && 'is-in')}>
            ${shown(ri) ? html`
              ${who.slice(0, cap).map((e, k) => html`<${Avatar} key=${e.player.pid} emoji=${e.player.avatar} color=${e.player.color}
                size=${dense ? 'xs' : answered.length > 5 ? 'sm' : 'md'} class="m-pairs-ava" style=${{ animationDelay: Math.round(k * Math.min(60, 420 / Math.max(1, who.length))) + 'ms' }} title=${e.player.name} />`)}
              ${who.length > cap ? html`<span class="m-pairs-more">+${who.length - cap}</span>` : null}
              ${answered.length ? html`<span class=${cx('m-pairs-count', !who.length && 'is-zero')}>${who.length ? num(who.length) : 'Ingen'}</span>` : null}
            ` : null}
          </span>
        <//>`;
      })}
      ${geo ? html`<svg class="m-pairs-svg" width=${geo.w} height=${geo.h} viewBox=${`0 0 ${geo.w} ${geo.h}`} aria-hidden="true">
        <g class=${cx('m-pairs-threads', step >= 1 && 'is-faded')}>${threads}</g>
        ${q.left.map((_, i) => {
          if (!gold(i)) return null;
          const a = geo.L[i];
          const b = geo.R[ro.indexOf(i)];
          if (!a || !b) return null;
          return html`<g key=${'g' + i}>
            <${Ribbon} d=${curlPath(a.x, a.y, b.x, b.y, 170, i % 2 ? -1 : 1, 1.3)} color="var(--gold)" draw cls="is-gold" />
            <circle class="m-pairs-pin is-gold" cx=${a.x} cy=${a.y} r=${geo.rem * 0.82} />
            <circle class="m-pairs-pin is-gold is-late" cx=${b.x} cy=${b.y} r=${geo.rem * 0.82} />
          </g>`;
        })}
      </svg>` : null}
    </div>
    <div class=${cx('m-pairs-verdict', final && 'is-in')}>
      ${perfect.length
        ? html`<span class="m-pairs-verdict-label">Alle fire:</span>
            ${perfect.slice(0, perfect.length > 8 ? 18 : 8).map((e) => html`<span key=${e.player.pid} class="m-pairs-verdict-p">
              <${Avatar} emoji=${e.player.avatar} color=${e.player.color} size=${perfect.length > 8 ? 'xs' : 'sm'} title=${e.player.name} />
              ${perfect.length <= 8 ? html`<span>${e.player.name}</span>` : null}
            </span>`)}
            ${perfect.length > 18 ? html`<span class="m-pairs-more">+${perfect.length - 18}</span>` : null}`
        : html`<span class="m-pairs-verdict-label">${answered.length ? 'Ingen fik alle fire. Serpentinerne snørede jer.' : 'Sådan hænger de sammen.'}</span>`}
      ${missing.length ? html`<span class="m-pairs-missing"><span>Intet svar:</span>
        ${missing.map((e) => html`<${Avatar} key=${e.player.pid} emoji=${e.player.avatar} color=${e.player.color} size="xs" title=${e.player.name} />`)}
      </span>` : null}
    </div>
  </div>`;
}

export default defineMechanic({
  type: 'pairs',
  name: 'Serpentinerne',
  icon: '🎉',
  verb: 'Forbind dem, der hører sammen',
  seconds: 35,
  autoLock: false,
  lockLabel: 'Lås parrene',
  revealMs: finalAt(4) + T_TAIL,
  revealMsFor: (q) => finalAt(q.left.length) + T_TAIL,
  Input,
  Stage,
  Reveal,
  Mine,
});
