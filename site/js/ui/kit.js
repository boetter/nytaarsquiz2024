// ============================================================================
// UI-KITTET — "papir på nat". Preact-komponenter med CSS i css/components.css (.k-).
// Importér: import { Button, Paper, … } from '../ui/kit.js';
// Alle størrelser er i rem, så de skalerer med fladen (html.is-tv / html.is-phone).
// ============================================================================

import { html, useState, useEffect, useRef, useMemo } from '../vendor/preact-htm.js';
import { cx, colorVar, clamp, CONFETTI } from '../lib/util.js';
import { num, domain, signed } from '../lib/format.js';
import { rngFrom } from '../lib/rng.js';
import { useFitText, useFrame, useNow } from '../lib/hooks.js';
import { CATEGORY_BY_ID } from '../../data/categories.js';

/** Kategori-objekt ud fra id eller objekt. */
export function categoryOf(cat) {
  if (!cat) return null;
  return typeof cat === 'string' ? CATEGORY_BY_ID[cat] || null : cat;
}

/** Inline-stil, der sætter --cat (og --cat-ink) ud fra en kategori. Læg den på visningens rod. */
export function catStyle(cat) {
  const c = categoryOf(cat);
  return c ? { '--cat': colorVar(c.color), '--cat-ink': 'var(--paper-ink)' } : {};
}

// ----------------------------------------------------------------------------
// Button
// ----------------------------------------------------------------------------
/**
 * Pilleknap, der trykkes fysisk ned.
 * @param {Object} p
 * @param {'gold'|'paper'|'ghost'|'cat'|'danger'} [p.variant='gold']
 * @param {'sm'|'md'|'lg'} [p.size='md']
 * @param {boolean} [p.block]     fuld bredde
 * @param {string} [p.icon]       emoji/tegn foran teksten
 * @param {boolean} [p.disabled]
 * @param {Function} [p.onClick]
 */
export function Button({ variant = 'gold', size = 'md', block, icon, class: cls, children, type = 'button', ...rest }) {
  return html`<button type=${type} class=${cx('k-btn', `k-btn--${variant}`, `k-btn--${size}`, block && 'k-btn--block', cls)} ...${rest}>
    ${icon ? html`<span class="k-btn-icon" aria-hidden="true">${icon}</span>` : null}
    ${children != null && children !== false ? html`<span class="k-btn-label">${children}</span>` : null}
  </button>`;
}

// ----------------------------------------------------------------------------
// Paper
// ----------------------------------------------------------------------------
/**
 * Papirkort med blækstreg og hård skygge.
 * @param {Object} p
 * @param {'plain'|'cat'|'gold'|'ink'} [p.variant='plain']
 * @param {'l'|'r'} [p.tilt]       let skævhed (±1,2°) — kun på pynt/hero-kort
 * @param {boolean} [p.texture]    svag papirstruktur
 * @param {'sm'|'md'|'lg'} [p.pad='md']
 * @param {string} [p.as='div']
 */
export function Paper({ variant = 'plain', tilt, texture, pad = 'md', as = 'div', class: cls, children, ...rest }) {
  const Tag = as;
  return html`<${Tag} class=${cx('k-paper', `k-paper--${variant}`, `k-pad--${pad}`, tilt && `k-tilt-${tilt}`, texture && 'k-paper--texture', cls)} ...${rest}>${children}<//>`;
}

// ----------------------------------------------------------------------------
// Mærker
// ----------------------------------------------------------------------------
/**
 * Pille i kategoriens farve: emoji + navn i versaler.
 * @param {{ cat: string|Object, size?: 'sm'|'md'|'lg', class?: string }} p
 */
export function CategoryBadge({ cat, size = 'md', class: cls }) {
  const c = categoryOf(cat);
  if (!c) return null;
  return html`<span class=${cx('k-catbadge', `k-catbadge--${size}`, cls)} style=${{ '--bc': colorVar(c.color) }}>
    <span class="k-catbadge-emoji" aria-hidden="true">${c.emoji}</span>
    <span class="k-catbadge-name">${c.name}</span>
  </span>`;
}

/**
 * Lille "billet" med hak i enderne: ikon + svarformens navn (+ evt. verbet).
 * @param {{ mechanic: {icon:string,name:string,verb?:string}, verb?: boolean, size?: 'sm'|'md'|'lg', class?: string }} p
 */
export function MechanicBadge({ mechanic, verb, size = 'md', class: cls }) {
  if (!mechanic) return null;
  return html`<span class=${cx('k-ticket', `k-ticket--${size}`, cls)}>
    <span class="k-ticket-icon" aria-hidden="true">${mechanic.icon}</span>
    <span class="k-ticket-name">${mechanic.name}</span>
    ${verb && mechanic.verb ? html`<span class="k-ticket-verb">${mechanic.verb}</span>` : null}
  </span>`;
}

// ----------------------------------------------------------------------------
// Spillere
// ----------------------------------------------------------------------------
/**
 * Emoji på en skive i spillerens farve.
 * @param {{ emoji: string, color?: string, size?: 'xs'|'sm'|'md'|'lg'|'xl', class?: string, title?: string }} p
 *   color: konfetti-navn ('red') eller hex
 */
export function Avatar({ emoji, color, size = 'md', class: cls, title, style }) {
  return html`<span class=${cx('k-avatar', `k-avatar--${size}`, cls)} style=${Object.assign({ '--pc': colorVar(color) }, style || {})} title=${title} aria-hidden=${title ? null : 'true'}>
    <span class="k-avatar-emoji">${emoji}</span>
  </span>`;
}

/**
 * "Bordkort": papir med avatar-skiven hængende ud over venstre kant + navn.
 * @param {Object} p
 * @param {{pid?:string,name:string,avatar:string,color:string}} p.player
 * @param {'lg'|'md'|'sm'|'avatar'} [p.size='md']   'avatar' = kun skiven (mange spillere)
 * @param {boolean} [p.answered]   har svaret: hopper og får farve + flueben
 * @param {boolean} [p.away]       dæmpet
 * @param {boolean} [p.leader]     lille krone
 * @param {number} [p.score]       vis tal
 * @param {number} [p.index]       position i en kaskade (indgangsanimation)
 */
export function PlayerChip({ player, size = 'md', answered, away, leader, score, index = 0, class: cls }) {
  if (!player) return null;
  const style = { '--pc': colorVar(player.color), '--i': index };
  if (size === 'avatar') {
    return html`<span class=${cx('k-chip', 'k-chip--avatar', answered && 'is-answered', away && 'is-away', leader && 'is-leader', cls)} style=${style} title=${player.name}>
      <${Avatar} emoji=${player.avatar} color=${player.color} size="md" />
      ${leader ? html`<span class="k-chip-crown" aria-hidden="true">👑</span>` : null}
      ${answered ? html`<span class="k-chip-check" aria-hidden="true">✓</span>` : null}
    </span>`;
  }
  return html`<span class=${cx('k-chip', `k-chip--${size}`, answered && 'is-answered', away && 'is-away', leader && 'is-leader', cls)} style=${style}>
    <${Avatar} emoji=${player.avatar} color=${player.color} size=${size === 'lg' ? 'lg' : size === 'sm' ? 'sm' : 'md'} class="k-chip-avatar" />
    <span class="k-chip-name">${player.name}</span>
    ${typeof score === 'number' ? html`<span class="k-chip-score">${num(score)}</span>` : null}
    ${leader ? html`<span class="k-chip-crown" aria-hidden="true">👑</span>` : null}
    ${answered ? html`<span class="k-chip-check" aria-hidden="true">✓</span>` : null}
  </span>`;
}

function hasPid(set, pid) {
  if (!set) return false;
  if (Array.isArray(set)) return set.indexOf(pid) !== -1;
  if (typeof set.has === 'function') return set.has(pid);
  return !!set[pid];
}

/** Størrelse til en række bordkort ud fra antal spillere. */
export function rowSizeFor(n) {
  return n <= 8 ? 'lg' : n <= 16 ? 'sm' : 'avatar';
}

/**
 * Række af bordkort, der selv vælger størrelse (≤8 store, ≤16 små, ellers kun avatarer)
 * og altid passer på én-to linjer i sin beholders bredde.
 * @param {Object} p
 * @param {Array} p.players                       PlayerPublic-lignende objekter
 * @param {Array|Set|Object} [p.answered]          pid'er, der har svaret
 * @param {string} [p.leader]                      pid på føreren (krone)
 * @param {boolean} [p.scores]                     vis score
 * @param {'lg'|'sm'|'avatar'} [p.size]            tving størrelse
 */
export function PlayerRow({ players = [], answered, leader, scores, size, class: cls }) {
  const s = size || rowSizeFor(players.length);
  return html`<div class=${cx('k-prow', `k-prow--${s}`, cls)}>
    ${players.map((p, i) => html`<${PlayerChip} key=${p.pid || p.name} player=${p} index=${i} size=${s}
      answered=${hasPid(answered, p.pid)} away=${p.away} leader=${leader ? leader === p.pid : false}
      score=${scores ? p.score : undefined} />`)}
  </div>`;
}

// ----------------------------------------------------------------------------
// Tid
// ----------------------------------------------------------------------------
const TICKS = Array.from({ length: 12 }, (_, i) => i);

/**
 * TV-nedtælling som urskive. Viseren går mod 12, guldbuen løber ud.
 * ≤ 5 s: pulserer og bliver rød. Ved 0: ryster som en klokke.
 * @param {Object} p
 * @param {number} p.startsAt   ms
 * @param {number} p.endsAt     ms
 * @param {() => number} p.now  ur-funktion (fx clock.now)
 * @param {string} [p.class]
 */
export function Clock({ startsAt, endsAt, now, class: cls }) {
  const root = useRef(null);
  const arc = useRef(null);
  const arcInk = useRef(null);
  const hand = useRef(null);
  const label = useRef(null);
  const last = useRef({ secs: -1, state: '' });
  const total = Math.max(1, endsAt - startsAt);

  useFrame(() => {
    const t = now();
    const left = clamp(endsAt - t, 0, total);
    const f = left / total;
    const off = String(-(1 - f) * 100);
    if (arc.current) arc.current.setAttribute('stroke-dashoffset', off);
    if (arcInk.current) arcInk.current.setAttribute('stroke-dashoffset', off);
    if (hand.current) hand.current.setAttribute('transform', `rotate(${(1 - f) * 360})`);
    const secs = Math.ceil(left / 1000);
    const state = t < startsAt ? 'idle' : left <= 0 ? 'zero' : secs <= 5 ? 'warn' : 'run';
    if (secs !== last.current.secs && label.current) label.current.textContent = String(secs);
    if (state !== last.current.state && root.current) {
      root.current.classList.toggle('is-warn', state === 'warn');
      root.current.classList.toggle('is-zero', state === 'zero');
    }
    if (state === 'warn' && secs !== last.current.secs && root.current) {
      // genstart pulsen hvert sekund
      root.current.classList.remove('is-tick');
      void root.current.offsetWidth;
      root.current.classList.add('is-tick');
    }
    last.current = { secs, state };
  }, true);

  return html`<div class=${cx('k-clock', cls)} ref=${root} role="timer" aria-live="off">
    <svg viewBox="-100 -100 200 210" class="k-clock-svg" aria-hidden="true">
      <circle cx="0" cy="8" r="94" class="k-clock-shadow" />
      <circle cx="0" cy="0" r="94" class="k-clock-face" />
      ${TICKS.map((i) => html`<line key=${i} x1="0" y1=${i % 3 === 0 ? -76 : -80} x2="0" y2="-88" transform=${`rotate(${i * 30})`} class=${cx('k-clock-tick', i % 3 === 0 && 'is-major')} />`)}
      <circle r="62" class="k-clock-track" pathLength="100" transform="rotate(-90)" />
      <circle r="62" ref=${arcInk} class="k-clock-arc-ink" pathLength="100" stroke-dasharray="100 100" stroke-dashoffset="0" transform="rotate(-90)" />
      <circle r="62" ref=${arc} class="k-clock-arc" pathLength="100" stroke-dasharray="100 100" stroke-dashoffset="0" transform="rotate(-90)" />
      <g ref=${hand}>
        <path d="M0 -96 L6.5 -50 Q0 -44 -6.5 -50 Z" class="k-clock-hand" />
        <circle cx="0" cy="-62" r="4.5" class="k-clock-hand-dot" />
      </g>
      <text x="0" y="1" class="k-clock-num" ref=${label} text-anchor="middle" dominant-baseline="central">${Math.ceil(total / 1000)}</text>
    </svg>
  </div>`;
}

/**
 * Mobilens tidsbjælke: slank bjælke + sekundtal. Samme props som Clock.
 * @param {{ startsAt:number, endsAt:number, now:()=>number, class?:string }} p
 */
export function TimeBar({ startsAt, endsAt, now, class: cls }) {
  const root = useRef(null);
  const fill = useRef(null);
  const label = useRef(null);
  const last = useRef(-1);
  const total = Math.max(1, endsAt - startsAt);
  useFrame(() => {
    const t = now();
    const left = clamp(endsAt - t, 0, total);
    if (fill.current) fill.current.style.transform = `scaleX(${left / total})`;
    const secs = Math.ceil(left / 1000);
    if (secs !== last.current) {
      last.current = secs;
      if (label.current) label.current.textContent = String(secs);
      if (root.current) {
        root.current.classList.toggle('is-warn', secs <= 5 && secs > 0 && t >= startsAt);
        root.current.classList.toggle('is-zero', left <= 0);
      }
    }
  }, true);
  return html`<div class=${cx('k-timebar', cls)} ref=${root} role="timer">
    <div class="k-timebar-track"><div class="k-timebar-fill" ref=${fill}></div></div>
    <span class="k-timebar-secs" ref=${label}>${Math.ceil(total / 1000)}</span>
  </div>`;
}

/**
 * Stort 3-2-1 i Fraunces, der popper for hvert sekund frem mod `to`.
 * Viser intet, når der er mere end `from` sekunder tilbage, eller tiden er nået.
 * @param {{ to:number, now:()=>number, from?:number, class?:string }} p
 */
export function Countdown321({ to, now, from = 3, class: cls }) {
  const t = useNow(100, now);
  const n = Math.ceil((to - t) / 1000);
  if (n < 1 || n > from) return html`<div class=${cx('k-321', cls)} aria-hidden="true"></div>`;
  return html`<div class=${cx('k-321', cls)} aria-live="polite">
    <span class="k-321-num" key=${n} style=${{ '--c': colorVar(CONFETTI[(n * 3) % CONFETTI.length]) }}>${n}</span>
  </div>`;
}

// ----------------------------------------------------------------------------
// Tekst
// ----------------------------------------------------------------------------
/**
 * Tekst, der skrumper, til den passer i sin beholder (useFitText).
 * Beholderen bestemmer pladsen: giv FitText en højde (flex/height/max-height) via `class`/`style`.
 * @param {Object} p
 * @param {number} [p.max=3.3]  største skrift i rem
 * @param {number} [p.min=1]    mindste skrift i rem
 * @param {number} [p.tol]      tilladt overløb i em (standard 0.25); lavt tal = intet må klippes
 * @param {string} [p.as='div']
 */
export function FitText({ max = 3.3, min = 1, tol, as = 'div', class: cls, children, style, ...rest }) {
  const key = typeof children === 'string' ? children : JSON.stringify(children && children.length);
  const ref = useFitText([key, max, min], { max, min, tol });
  const Tag = as;
  return html`<${Tag} ref=${ref} class=${cx('k-fit', cls)} style=${style} ...${rest}>${children}<//>`;
}

// ----------------------------------------------------------------------------
// Stempel og point
// ----------------------------------------------------------------------------
/**
 * Skråt gummistempel, der "stemples" ind.
 * @param {Object} p
 * @param {'ok'|'bad'|'gold'|'ink'} [p.tone='ok']
 * @param {'sm'|'md'|'lg'|'xl'} [p.size='md']
 * @param {number} [p.tilt=-8]   grader
 * @param {boolean} [p.animate=true]
 * @param {number} [p.delay=0]   ms før stemplet slår
 * @param {*} p.children         teksten, fx "RIGTIGT"
 */
export function Stamp({ tone = 'ok', size = 'md', tilt = -8, animate = true, delay = 0, class: cls, children }) {
  return html`<span class=${cx('k-stamp', `k-stamp--${tone}`, `k-stamp--${size}`, animate && 'is-anim', cls)}
    style=${{ '--tilt': tilt + 'deg', animationDelay: delay + 'ms' }}>
    <span class="k-stamp-inner">${children}</span>
  </span>`;
}

/**
 * Point der tæller op: +870. Valgfri joker-×2 og stime-flamme.
 * @param {Object} p
 * @param {number} p.value
 * @param {number} [p.ms=900]       optællingens varighed
 * @param {number} [p.delay=0]
 * @param {boolean} [p.joker]
 * @param {number} [p.streak]       vis flamme ved ≥ 3
 * @param {number} [p.bonus]        stimebonus (vises småt)
 * @param {'md'|'lg'|'xl'} [p.size='lg']
 */
export function Points({ value, ms = 900, delay = 0, joker, streak, bonus, size = 'lg', class: cls }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    let raf = 0;
    let t0 = 0;
    const to = setTimeout(() => {
      const step = (t) => {
        if (!t0) t0 = t;
        const k = clamp((t - t0) / ms, 0, 1);
        const e = 1 - Math.pow(1 - k, 3);
        setShown(Math.round(value * e));
        if (k < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    }, delay);
    return () => {
      clearTimeout(to);
      cancelAnimationFrame(raf);
    };
  }, [value, ms, delay]);
  return html`<div class=${cx('k-points', `k-points--${size}`, value < 0 && 'is-neg', value === 0 && 'is-zero', cls)}>
    <span class="k-points-num">${value === 0 ? '0' : signed(shown)}</span>
    <span class="k-points-unit">point</span>
    ${joker ? html`<span class="k-points-joker" title="Joker">×2</span>` : null}
    ${streak >= 3 ? html`<span class="k-points-streak"><span aria-hidden="true">🔥</span> ${streak} i træk${bonus ? html` <small>(+${num(bonus)})</small>` : null}</span>` : null}
  </div>`;
}

// ----------------------------------------------------------------------------
// Faktakort
// ----------------------------------------------------------------------------
/**
 * "Vidste du?"-kort: guldbanner med FACIT + svartekst, faktatekst og kildedomæne.
 * Personlige spørgsmål (`own`) har familien selv som kilde.
 * @param {{ answer: string, fact?: string, src?: string, own?: boolean, title?: string, class?: string, compact?: boolean }} p
 */
export function FactCard({ answer, fact, src, own, title = own ? 'Husker I?' : 'Vidste du?', class: cls, compact }) {
  const len = answer ? String(answer).length : 0;
  return html`<div class=${cx('k-fact', compact && 'k-fact--compact', len > 90 ? 'is-answer-xl' : len > 40 ? 'is-answer-long' : null, cls)}>
    <div class="k-fact-banner">
      <span class="k-fact-label">Facit</span>
      <span class="k-fact-answer">${answer}</span>
    </div>
    ${fact ? html`<div class="k-fact-body">
      <span class="k-fact-title">${title}</span>
      <p class="k-fact-text">${fact}</p>
      ${src || own ? html`<span class="k-fact-src">Kilde: ${own ? 'os selv' : domain(src)}</span>` : null}
    </div>` : null}
  </div>`;
}

// ----------------------------------------------------------------------------
// Pynt
// ----------------------------------------------------------------------------
const SQUIGGLE = 'M2 10 C 6 2, 10 2, 12 8 S 18 16, 22 8';

/**
 * Pyntestumper (rektangler, cirkler, krøller) i konfettifarver, deterministisk placeret.
 * Læg dem i en positioneret beholder; de er pointer-events: none.
 * @param {Object} p
 * @param {string} [p.seed='k']
 * @param {number} [p.count=14]
 * @param {'edges'|'corners'|'full'|'top'} [p.zone='edges']
 * @param {number} [p.scale=1]
 */
export function ConfettiBits({ seed = 'k', count = 14, zone = 'edges', scale = 1, class: cls }) {
  const bits = useMemo(() => {
    const r = rngFrom('bits:' + seed);
    const out = [];
    for (let i = 0; i < count; i += 1) {
      let x = r() * 100;
      let y = r() * 100;
      if (zone === 'edges' || zone === 'corners') {
        const side = Math.floor(r() * 4);
        const along = zone === 'corners' ? (r() < 0.5 ? r() * 16 : 84 + r() * 16) : r() * 100;
        const depth = r() * 9;
        if (side === 0) { x = along; y = depth; }
        else if (side === 1) { x = 100 - depth; y = along; }
        else if (side === 2) { x = along; y = 100 - depth; }
        else { x = depth; y = along; }
      } else if (zone === 'top') {
        y = r() * 22;
      }
      const kind = r();
      out.push({
        x, y,
        rot: Math.round(r() * 360),
        color: CONFETTI[Math.floor(r() * CONFETTI.length)],
        shape: kind < 0.45 ? 'rect' : kind < 0.75 ? 'dot' : 'curl',
        s: (0.7 + r() * 0.7) * scale,
      });
    }
    return out;
  }, [seed, count, zone, scale]);
  return html`<div class=${cx('k-bits', cls)} aria-hidden="true">
    ${bits.map((b, i) => html`<span key=${i} class=${`k-bit k-bit--${b.shape}`}
      style=${{ left: b.x + '%', top: b.y + '%', '--rot': b.rot + 'deg', '--s': b.s, '--bc': colorVar(b.color) }}>
      ${b.shape === 'curl' ? html`<svg viewBox="0 0 24 18"><path d=${SQUIGGLE} /></svg>` : null}
    </span>`)}
  </div>`;
}

/**
 * Krøllet serpentine-bånd som SVG — skillelinje eller forbindelse. Fylder sin beholders bredde.
 * @param {Object} p
 * @param {string} [p.color='gold']   konfetti-navn, 'gold' eller hex
 * @param {string} [p.seed='s']
 * @param {number} [p.loops=3]        antal krøller
 * @param {string} [p.class]
 */
export function Serpentine({ color = 'gold', seed = 's', loops = 3, class: cls }) {
  const d = useMemo(() => {
    const r = rngFrom('serp:' + seed);
    const W = 400;
    const H = 40;
    const mid = H / 2;
    let path = `M 4 ${mid}`;
    const seg = (W - 8) / (loops * 2 + 1);
    let x = 4;
    for (let i = 0; i < loops * 2 + 1; i += 1) {
      const up = i % 2 === 0 ? -1 : 1;
      const amp = 8 + r() * 8;
      const nx = x + seg;
      if (i % 2 === 1 && i < loops * 2) {
        // en lille krølle (løkke) midt i bølgen
        const cx0 = x + seg * 0.5;
        path += ` C ${x + seg * 0.3} ${mid + up * amp}, ${cx0 + 9} ${mid + up * amp * 1.2}, ${cx0 + 6} ${mid + up * 2}`;
        path += ` S ${cx0 - 6} ${mid - up * 4}, ${cx0} ${mid + up * 3}`;
        path += ` S ${nx - seg * 0.2} ${mid - up * amp * 0.6}, ${nx} ${mid}`;
      } else {
        path += ` C ${x + seg * 0.35} ${mid + up * amp}, ${nx - seg * 0.35} ${mid + up * amp}, ${nx} ${mid}`;
      }
      x = nx;
    }
    return path;
  }, [seed, loops]);
  const c = color === 'gold' ? 'var(--gold)' : colorVar(color);
  return html`<svg class=${cx('k-serp', cls)} viewBox="0 0 400 40" preserveAspectRatio="none" aria-hidden="true" style=${{ '--sc': c }}>
    <path d=${d} class="k-serp-ink" />
    <path d=${d} class="k-serp-band" />
  </svg>`;
}
