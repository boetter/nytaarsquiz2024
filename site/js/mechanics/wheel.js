// ============================================================================
// "Årshjulet" (wheel) — drej viseren på en urskive med årets 12 måneder.
// JAN står ved kl. 1 … DEC ved kl. 12 (året slutter ved midnat).
//   Mobil:  træk rundt (viseren følger fingerens vinkel og snapper til måneder med et
//           lille klik), eller tryk direkte på en måned. Tastatur: piletaster.
//   TV:     urskiven stort; viseren tikker roligt rundt måned for måned.
//   Afsløring: avatarer popper frem ud for deres måned → viseren snurrer og lander på
//           facit med "bong" → måneden lyser guld, nabomånederne får et svagt skær.
// value = måned 1–12 (heltal).
// ============================================================================

import { html, useState, useEffect, useLayoutEffect, useRef, useMemo } from '../vendor/preact-htm.js';
import { defineMechanic } from './contract.js';
import { monthDistance } from '../game/judge.js';
import { cx, clamp } from '../lib/util.js';
import { MONTHS_SHORT, monthName, plural } from '../lib/format.js';
import { usePointerDrag, useTimeline } from '../lib/hooks.js';
import { Avatar, PlayerChip } from '../ui/kit.js';

const MONTH_IDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const isMonth = (v) => Number.isInteger(v) && v >= 1 && v <= 12;

/** Vinkel i grader (med uret fra kl. 12) for en måned: JAN = 30°, DEC = 360°. */
const angleOf = (m) => m * 30;
const polar = (deg, r) => {
  const a = (deg * Math.PI) / 180;
  return [Math.sin(a) * r, -Math.cos(a) * r];
};
/** Måned ud fra en vinkel (grader med uret fra kl. 12). */
function monthAt(deg) {
  const m = Math.round((((deg % 360) + 360) % 360) / 30) % 12;
  return m === 0 ? 12 : m;
}

// Urskivens geometri i viewBox-enheder (-100…100)
const R_FACE = 96;
const R_LABEL = 69;
const R_HUB = 30;

/** Størrelsen på en kvadratisk flade, der passer i beholderen. */
function useBox(ref) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const read = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    read();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', read);
      return () => window.removeEventListener('resize', read);
    }
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return box;
}

/** Hold styr på viserens vinkel uden at den drejer "den lange vej" rundt. */
function useUnwrapped(month, rest = 360) {
  const cur = useRef(month ? angleOf(month) : rest);
  const target = month ? angleOf(month) : rest;
  const delta = ((((target - cur.current) % 360) + 540) % 360) - 180;
  cur.current += delta;
  return cur.current;
}

// ---------------------------------------------------------------------------
// Urskiven (SVG + viser + nav). Bruges af alle visninger.
// ---------------------------------------------------------------------------
/**
 * @param {Object} p
 * @param {number} p.size              px
 * @param {number|null} [p.pick]       valgt måned (blæk-markering)
 * @param {number|null} [p.facit]      facit (guld) — kun i afsløringen og Mine
 * @param {boolean} [p.glow]           nabomåneder får svagt skær
 * @param {number|null} [p.mine]       min måned i Mine (rød)
 * @param {number} p.angle             viserens vinkel i grader
 * @param {string} [p.handClass]
 * @param {*} [p.center]               indhold i navet
 * @param {boolean} [p.idle]           ingen viser valgt endnu (blå-grå viser)
 */
function Dial({ size, pick = null, facit = null, glow, mine = null, angle, handClass, handStyle, center, idle, small, class: cls, faceRef }) {
  const minor = [];
  for (let i = 0; i < 60; i += 1) {
    if (i % 5 === 0) continue;
    minor.push(i);
  }
  const sector = (m, kind) => {
    const a0 = angleOf(m) - 15;
    const a1 = angleOf(m) + 15;
    const [x0, y0] = polar(a0, R_HUB);
    const [x1, y1] = polar(a0, R_FACE - 1.5);
    const [x2, y2] = polar(a1, R_FACE - 1.5);
    const [x3, y3] = polar(a1, R_HUB);
    return html`<path key=${kind + m} class=${'m-wheel-sector is-' + kind}
      d=${`M${x0.toFixed(2)} ${y0.toFixed(2)} L${x1.toFixed(2)} ${y1.toFixed(2)} A${R_FACE - 1.5} ${R_FACE - 1.5} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)} L${x3.toFixed(2)} ${y3.toFixed(2)} A${R_HUB} ${R_HUB} 0 0 0 ${x0.toFixed(2)} ${y0.toFixed(2)} Z`} />`;
  };
  const neighbours = facit && glow ? [((facit + 10) % 12) + 1, (facit % 12) + 1] : [];
  const dim = size > 0 ? { width: size + 'px', height: size + 'px', '--d': size + 'px' } : null;
  return html`<div class=${cx('m-wheel-dial', small && 'is-small', idle && 'is-idle', cls)} style=${dim}>
    <svg class="m-wheel-face" viewBox="-100 -100 200 200" aria-hidden="true" ref=${faceRef}>
      <circle cx="0" cy="5" r=${R_FACE} class="m-wheel-shadow" />
      <circle cx="0" cy="0" r=${R_FACE} class="m-wheel-paper" />
      <circle cx="0" cy="0" r=${R_FACE - 8} class="m-wheel-ring" />
      ${pick ? sector(pick, 'pick') : null}
      ${neighbours.map((m) => sector(m, 'near'))}
      ${facit ? sector(facit, 'facit') : null}
      ${minor.map((i) => {
        const [x0, y0] = polar(i * 6, R_FACE - 9);
        const [x1, y1] = polar(i * 6, R_FACE - 4);
        return html`<line key=${'t' + i} x1=${x0.toFixed(2)} y1=${y0.toFixed(2)} x2=${x1.toFixed(2)} y2=${y1.toFixed(2)} class="m-wheel-tick" />`;
      })}
      ${MONTH_IDS.map((m) => {
        const [x0, y0] = polar(angleOf(m), R_FACE - 9.5);
        const [x1, y1] = polar(angleOf(m), R_FACE - 2.5);
        return html`<line key=${'M' + m} x1=${x0.toFixed(2)} y1=${y0.toFixed(2)} x2=${x1.toFixed(2)} y2=${y1.toFixed(2)} class=${cx('m-wheel-tick is-major', m === 12 && 'is-midnight')} />`;
      })}
      ${MONTH_IDS.map((m) => {
        const [x, y] = polar(angleOf(m), R_LABEL);
        const on = m === pick;
        const isF = m === facit;
        const isMine = m === mine;
        if (small && !on && !isF && !isMine) {
          const [dx, dy] = polar(angleOf(m), R_LABEL + 6);
          return html`<circle key=${'L' + m} cx=${dx.toFixed(2)} cy=${dy.toFixed(2)} r="3.6" class="m-wheel-dot" />`;
        }
        return html`<g key=${'L' + m} class=${cx('m-wheel-month', on && 'is-pick', isF && 'is-facit', isMine && 'is-mine', neighbours.indexOf(m) !== -1 && 'is-near')} transform=${`translate(${x.toFixed(2)} ${y.toFixed(2)})`}>
          <circle r="14.5" class="m-wheel-month-disc" />
          <text class="m-wheel-month-text" text-anchor="middle" dominant-baseline="central" y="0.6">${MONTHS_SHORT[m - 1]}</text>
        </g>`;
      })}
    </svg>
    <div class="m-wheel-handwrap" aria-hidden="true">
      <div class=${cx('m-wheel-hand', handClass)} style=${Object.assign({ transform: `rotate(${angle}deg)`, '--a': angle + 'deg' }, handStyle || {})}>
        <svg viewBox="-100 -100 200 200">
          <path d="M-3 22 L-5.5 -20 L-2.6 -47 L0 -53.5 L2.6 -47 L5.5 -20 L3 22 Z" class="m-wheel-hand-body" />
          <circle cx="0" cy="18" r="7.5" class="m-wheel-hand-tail" />
          <circle cx="0" cy="0" r="6.5" class="m-wheel-hand-pivot" />
          <circle cx="0" cy="-47" r="3.4" class="m-wheel-hand-dot" />
        </svg>
      </div>
    </div>
    <div class="m-wheel-hub">${center}</div>
  </div>`;
}

/** Månedsnavn, der skrumper til at passe i navet (målt, ikke gættet på tegnantal). */
function HubName({ name }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const hub = el && el.parentElement;
    if (!hub) return undefined;
    const fit = () => {
      el.style.fontSize = '';
      const cs = getComputedStyle(hub);
      const avail = (hub.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) * 0.9;
      const w = el.offsetWidth;
      const px = parseFloat(getComputedStyle(el).fontSize);
      if (avail > 0 && w > avail) el.style.fontSize = Math.floor(px * (avail / w) * 10) / 10 + 'px';
    };
    fit();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(fit);
    ro.observe(hub);
    return () => ro.disconnect();
  }, [name]);
  return html`<span ref=${ref} class="m-wheel-hub-name">${name}</span>`;
}

/** Navets tekst: måned stort, evt. en undertekst. */
function HubText({ month, sub, q: qmark }) {
  if (qmark) return html`<span class="m-wheel-hub-q">?</span>`;
  if (!month) return html`<span class="m-wheel-hub-hint">${sub}</span>`;
  const name = cap(monthName(month));
  return html`<${HubName} name=${name} />
    ${sub ? html`<span class="m-wheel-hub-sub">${sub}</span>` : null}`;
}

// ---------------------------------------------------------------------------
// Mobil
// ---------------------------------------------------------------------------
function Input({ q, value, onChange, locked, ctx }) {
  const [m, setM] = useState(isMonth(value) ? value : null);
  const [dragging, setDragging] = useState(false);
  const boxRef = useRef(null);
  const faceRef = useRef(null);
  const box = useBox(boxRef);
  const size = Math.max(0, Math.floor(Math.min(box.w, box.h)));
  const mRef = useRef(m);
  mRef.current = m;
  const angle = useUnwrapped(m);

  useEffect(() => {
    if (isMonth(value) && value !== mRef.current) setM(value);
  }, [value]);

  const choose = (next, feel = true) => {
    if (!isMonth(next) || next === mRef.current) return;
    mRef.current = next;
    setM(next);
    onChange(next);
    if (feel) {
      ctx.buzz(8);
      ctx.sfx('tick');
    }
  };

  // vinkel og afstand (0..1 af skivens radius) fra fingeren til midten
  const polarOf = (x, y) => {
    const el = faceRef.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const cx0 = r.left + r.width / 2;
    const cy0 = r.top + r.height / 2;
    const dx = x - cx0;
    const dy = y - cy0;
    const dist = Math.sqrt(dx * dx + dy * dy) / (r.width / 2);
    const deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
    return { deg, dist };
  };

  const handlers = usePointerDrag({
    disabled: locked,
    onStart: (i) => {
      const p = polarOf(i.x, i.y);
      if (!p) return false;
      setDragging(true);
      if (p.dist > R_HUB / 100) choose(monthAt(p.deg));
      return undefined;
    },
    onMove: (i) => {
      const p = polarOf(i.x, i.y);
      if (p && p.dist > (R_HUB * 0.7) / 100) choose(monthAt(p.deg));
    },
    onEnd: () => setDragging(false),
  });

  const onKey = (e) => {
    if (locked) return;
    const cur = mRef.current;
    let next = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = cur ? (cur % 12) + 1 : 1;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = cur ? ((cur + 10) % 12) + 1 : 12;
    else if (e.key === 'Home') next = 1;
    else if (e.key === 'End') next = 12;
    if (next === null) return;
    e.preventDefault();
    choose(next);
  };

  return html`<div class=${cx('m-wheel-in', locked && 'is-locked', dragging && 'is-dragging', !m && 'is-empty')} ref=${boxRef}>
    ${size > 0 ? html`<div class="m-wheel-touch k-drag" tabindex=${locked ? -1 : 0} role="slider" aria-label="Måned"
        aria-valuemin="1" aria-valuemax="12" aria-valuenow=${m || undefined} aria-valuetext=${m ? cap(monthName(m)) : 'Ingen måned valgt'}
        onKeyDown=${onKey} ...${handlers}>
      <${Dial} size=${size} pick=${m} angle=${angle} idle=${!m} faceRef=${faceRef}
        center=${html`<${HubText} month=${m} sub=${m ? null : 'Drej viseren'} />`} />
    </div>` : null}
  </div>`;
}

function Mine({ q, value }) {
  const has = isMonth(value);
  const d = has ? monthDistance(value, q.answer) : null;
  const verdict = !has ? 'Ingen måned' : d === 0 ? 'Præcis!' : d === 1 ? 'Én måned ved siden af' : `${d} måneder fra`;
  return html`<div class=${cx('m-wheel-mine', d === 0 && 'is-right', !has && 'is-none')}>
    <${Dial} size=${0} small facit=${q.answer} mine=${has && d !== 0 ? value : null} angle=${angleOf(has ? value : q.answer)}
      handClass=${d === 0 ? 'is-gold' : 'is-mine'} center=${null} class="m-wheel-mine-dial" />
    <div class="m-wheel-mine-text">
      <span class="m-wheel-mine-verdict">${verdict}</span>
      <span class="m-wheel-mine-row"><span class="m-wheel-mine-key is-me">Dit svar</span><b>${has ? cap(monthName(value)) : '—'}</b></span>
      <span class="m-wheel-mine-row"><span class="m-wheel-mine-key is-facit">Facit</span><b>${cap(monthName(q.answer))}</b></span>
    </div>
  </div>`;
}

// ---------------------------------------------------------------------------
// TV
// ---------------------------------------------------------------------------
const TICK_MS = 1500;

function Stage({ q }) {
  const boxRef = useRef(null);
  const box = useBox(boxRef);
  const size = Math.floor(Math.min(box.h, box.w * 0.6));
  const [k, setK] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setK((x) => x + 1), TICK_MS);
    return () => clearInterval(id);
  }, []);
  const angle = (k + 1) * 30; // starter ved JAN og tikker videre (uden at vende om)
  return html`<div class="m-wheel-board is-stage" ref=${boxRef}>
    ${size > 0 ? html`<${Dial} size=${size} angle=${angle} handClass="is-tick" center=${html`<${HubText} q />`} />` : null}
    <p class="m-wheel-cap is-left">Hvilken<br />måned?</p>
    <p class="m-wheel-cap is-right">JAN ved kl. 1<br />DEC ved midnat</p>
  </div>`;
}

const T_AVAS = 150;
const T_SPIN = 1500;
const SPIN_MS = 2200;
const T_LAND = T_SPIN + SPIN_MS;
const T_VERDICT = T_LAND + 600;
const REVEAL_MS = 5600;

const remPx = () => (typeof document !== 'undefined' ? parseFloat(getComputedStyle(document.documentElement).fontSize) || 20 : 20);

/**
 * "Ur-histogram": avatarerne ligger i buer langs randen ud for deres måned –
 * inderste bue fyldes først (centreret), derefter stables der radialt udad.
 * Returnerer pr. måned { list: [{e,x,y,more}], count, cx, cy } (cx/cy = tællerens plads).
 */
function placeAvatars(byMonth, W, H, D, av, side) {
  const cx0 = W / 2;
  const cy0 = H / 2;
  const s = av * 1.16;
  const r0 = D / 2 + av * 0.78;
  const half = (13 * Math.PI) / 180;
  const ok = (x, y) => x >= side + av * 0.6 && x <= W - side - av * 0.6 && y >= av * 0.6 && y <= H - av * 0.6;
  const out = {};
  for (const m of MONTH_IDS) {
    const list = byMonth[m] || [];
    if (!list.length) continue;
    const a0 = (angleOf(m) * Math.PI) / 180;
    const at = (r, da) => [cx0 + Math.sin(a0 + da) * r, cy0 - Math.cos(a0 + da) * r];
    const placed = [];
    let left = list.length;
    let idx = 0;
    let row = 0;
    let lastR = r0;
    while (left > 0 && row < 12) {
      const r = r0 + row * s * 0.9;
      const cap = Math.max(1, Math.min(5, Math.floor((2 * half * r) / s)));
      const take = Math.min(cap, left);
      const pos = [];
      for (let j = 0; j < take; j += 1) {
        const da = ((j - (take - 1) / 2) * s) / r;
        pos.push(at(r, da));
      }
      if (!pos.every(([x, y]) => ok(x, y))) break;
      pos.forEach(([x, y]) => { placed.push({ e: list[idx], x, y, more: 0 }); idx += 1; });
      left -= take;
      lastR = r;
      row += 1;
    }
    if (left > 0 && placed.length) placed[placed.length - 1].more = left + 1;
    if (left > 0 && !placed.length) {
      const [x, y] = at(r0, 0);
      placed.push({ e: list[0], x, y, more: list.length });
    }
    const [tx, ty] = at(lastR + s * 0.95, 0);
    out[m] = { list: placed, count: list.length, cx: tx, cy: ty, countOk: ok(tx, ty) };
  }
  return out;
}

/** Sidepanel i afsløringen: "Præcis!" / "Én måned fra" med bordkort (eller kun avatarer ved mange). */
function SideList({ title, kind, list, show, empty }) {
  if (!list.length && !empty) return null;
  const many = list.length > 6;
  const shown = list.slice(0, many ? 15 : 6);
  return html`<div class=${cx('m-wheel-side', 'is-' + kind, show && 'is-in')}>
    <span class="m-wheel-side-title">${title}</span>
    ${list.length
      ? html`<div class=${cx('m-wheel-side-list', many && 'is-many')}>
          ${shown.map((e, i) => (many
            ? html`<${Avatar} key=${e.player.pid} emoji=${e.player.avatar} color=${e.player.color} size="sm" title=${e.player.name} class="m-wheel-side-ava" style=${{ animationDelay: i * 50 + 'ms' }} />`
            : html`<${PlayerChip} key=${e.player.pid} player=${e.player} size="md" index=${i} class="m-wheel-side-chip" />`))}
          ${list.length > shown.length ? html`<span class="m-wheel-side-more">+${list.length - shown.length}</span>` : null}
        </div>`
      : html`<p class="m-wheel-side-empty">${empty}</p>`}
  </div>`;
}

function Reveal({ q, entries, ctx }) {
  const rm = !!ctx.reducedMotion;
  const step = useTimeline(rm ? [0, 0, 0, 0] : [T_AVAS, T_SPIN, T_LAND, T_VERDICT]);
  const boxRef = useRef(null);
  const faceRef = useRef(null);
  const box = useBox(boxRef);
  const answered = entries.filter((e) => isMonth(e.value));
  const missing = entries.filter((e) => !isMonth(e.value));
  const n = answered.length;
  const hits = answered.filter((e) => e.value === q.answer);
  const near = answered.filter((e) => monthDistance(e.value, q.answer) === 1);
  const D = Math.floor(Math.min(box.h * 0.64, box.w * 0.34));
  const sideW = box.w ? Math.min(box.w * 0.24, 20 * remPx()) : 0;
  const avName = n <= 10 ? 'md' : n <= 18 ? 'sm' : 'xs';
  const avRem = { md: 2.8, sm: 2.3, xs: 1.9 }[avName];
  const av = avRem * (box.w ? remPx() : 20);

  // Viseren tikker sig frem måned for måned (en runde + frem til facit), langsommere og langsommere.
  const [tickA, setTickA] = useState({ a: 0, ms: 300 });
  useEffect(() => {
    if (rm || step !== 1) return undefined;
    const N = 12 + q.answer;
    const span = SPIN_MS - 180;
    const tAt = (i) => span * Math.pow(i / N, 1.9);
    const ids = [];
    for (let i = 1; i <= N; i += 1) {
      const gap = tAt(i) - tAt(i - 1);
      ids.push(setTimeout(() => {
        setTickA({ a: i * 30, ms: Math.round(Math.min(420, Math.max(70, gap * 0.85))) });
        ctx.sfx('tick');
      }, tAt(i - 1)));
    }
    return () => ids.forEach(clearTimeout);
  }, [step]);

  const placed = useMemo(() => {
    if (!box.w) return {};
    const byMonth = {};
    answered.slice().sort((a, b) => (a.t == null ? 1e12 : a.t) - (b.t == null ? 1e12 : b.t)).forEach((e) => {
      (byMonth[e.value] = byMonth[e.value] || []).push(e);
    });
    return placeAvatars(byMonth, box.w, box.h, D, av, sideW);
  }, [entries, box.w, box.h]);

  useEffect(() => {
    if (step === 0 && n) ctx.sfx('pop');
    if (step === 2) {
      ctx.sfx('bong');
      const el = faceRef.current;
      if (!el || typeof window === 'undefined') return;
      const r = el.getBoundingClientRect();
      const [px, py] = polar(angleOf(q.answer), R_LABEL);
      const x = (r.left + r.width / 2 + (px / 100) * (r.width / 2)) / (window.innerWidth || 1);
      const y = (r.top + r.height / 2 + (py / 100) * (r.height / 2)) / (window.innerHeight || 1);
      ctx.fx.burst({ x, y, color: ['#FFC53D', '#FFE08F', '#FFF9EC'], size: hits.length ? 1.3 : 0.8, shape: 'peony' });
      if (hits.length) setTimeout(() => ctx.fx.confetti({ x, y, count: Math.min(200, 60 + hits.length * 16) }), 180);
    }
    if (step === 3 && hits.length) ctx.sfx('ding');
  }, [step]);

  const landed = step >= 2;
  const spinning = step >= 1;
  const finalAngle = angleOf(q.answer);
  const sub = n === 0 ? 'Ingen bud' : hits.length === 0 ? 'Ingen ramte' : hits.length === n && n > 1 ? 'Alle ramte!' : `${plural(hits.length, 'ramte', 'ramte')}`;
  let k = 0;

  return html`<div class=${cx('m-wheel-board', 'is-reveal', rm && 'is-rm', landed && 'is-landed', step >= 3 && 'is-verdict')} ref=${boxRef}>
    ${D > 0 ? html`<${Dial} size=${D} facit=${landed ? q.answer : null} glow=${landed} faceRef=${faceRef}
        angle=${rm ? finalAngle : landed ? 360 + finalAngle : tickA.a}
        handClass=${cx(spinning && !rm && 'is-stepping', landed && 'is-gold')}
        handStyle=${spinning && !rm ? { transitionDuration: tickA.ms + 'ms' } : null}
        center=${landed ? html`<${HubText} month=${q.answer} sub=${sub} />` : html`<${HubText} q />`} />` : null}
    <div class="m-wheel-avas">
      ${MONTH_IDS.map((m) => ((placed[m] && placed[m].list) || []).map((p) => {
        const i = k++;
        const d = monthDistance(m, q.answer);
        return html`<span key=${p.e.player.pid} class=${cx('m-wheel-ava', step >= 0 && 'is-in', step >= 3 && (d === 0 ? 'is-hit' : d === 1 ? 'is-near' : d >= 3 ? 'is-off' : ''))}
            style=${{ left: p.x + 'px', top: p.y + 'px', animationDelay: rm ? '0ms' : Math.min(1200, i * Math.max(25, 900 / Math.max(1, n))) + 'ms' }}>
          <${Avatar} emoji=${p.e.player.avatar} color=${p.e.player.color} size=${avName} title=${p.e.player.name} />
          ${p.more ? html`<span class="m-wheel-more">+${p.more}</span>` : null}
        </span>`;
      }))}
      ${n >= 6 ? MONTH_IDS.map((m) => (placed[m] && placed[m].count >= 2 && placed[m].countOk
        ? html`<span key=${'c' + m} class=${cx('m-wheel-count', step >= 0 && 'is-in', step >= 3 && m === q.answer && 'is-hit')}
            style=${{ left: placed[m].cx + 'px', top: placed[m].cy + 'px' }}>${placed[m].count}</span>`
        : null)) : null}
    </div>
    <${SideList} title="Præcis!" kind="hit" list=${hits} show=${step >= 3} empty="Ingen ramte præcis. Der er altid næste år." />
    <${SideList} title="Én måned fra" kind="near" list=${near} show=${step >= 3} empty=${null} />
    ${missing.length ? html`<div class=${cx('m-wheel-missing', step >= 0 && 'is-in')}>
      <span>Intet svar:</span>
      ${missing.map((e) => html`<${Avatar} key=${e.player.pid} emoji=${e.player.avatar} color=${e.player.color} size="xs" title=${e.player.name} />`)}
    </div>` : null}
  </div>`;
}

export default defineMechanic({
  type: 'wheel',
  name: 'Årshjulet',
  icon: '🕛',
  verb: 'Drej viseren til den rigtige måned',
  seconds: 20,
  autoLock: false,
  lockLabel: 'Lås måneden',
  revealMs: REVEAL_MS,
  Input,
  Stage,
  Reveal,
  Mine,
});
