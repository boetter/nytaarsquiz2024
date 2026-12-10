// ============================================================================
// "Klassikeren" (mc) — fire papirstrimler A–D. Tryk = valgt og låst.
// Varianter: q.quote (citat stort på TV) og q.emoji (emoji-gåde stort på TV).
// Svarmulighederne blandes seedet (seed + ':' + q.id): samme rækkefølge overalt.
// value = indeks i q.options (ikke den blandede position).
// ============================================================================

import { html, useEffect, useRef, useMemo } from '../vendor/preact-htm.js';
import { defineMechanic } from './contract.js';
import { shuffledIndices } from '../lib/rng.js';
import { cx, colorVar } from '../lib/util.js';
import { num } from '../lib/format.js';
import { useTimeline } from '../lib/hooks.js';
import { Avatar, Stamp, FitText } from '../ui/kit.js';

export const LETTERS = ['A', 'B', 'C', 'D'];
/** Bogstavmærkernes konfettifarver (bevidst ikke rød/grøn: de betyder forkert/rigtigt). */
export const LETTER_COLORS = ['orange', 'cyan', 'pink', 'violet'];

/** Blandet rækkefølge: order[pos] = indeks i q.options. */
export function mcOrder(q, seed) {
  return shuffledIndices(q.options.length, seed + ':' + q.id);
}

/** Let uens hældning pr. position: papir lagt på et bord, ikke et knapgitter. */
const TILTS = [-0.5, 0.4, 0.6, -0.35];

const variantOf = (q) => (q.quote ? 'quote' : q.emoji ? 'emoji' : 'plain');

function Letter({ pos }) {
  return html`<span class="m-mc-letter" style=${{ '--lc': colorVar(LETTER_COLORS[pos]) }}>${LETTERS[pos]}</span>`;
}

// ---------------------------------------------------------------------------
// Mobil
// ---------------------------------------------------------------------------
function Input({ q, seed, value, onChange, onSubmit, locked, ctx }) {
  const order = useMemo(() => mcOrder(q, seed), [q.id, seed]);
  const picked = value !== null && value !== undefined;
  const choose = (oi) => {
    if (locked || picked) return;
    ctx.buzz(14);
    ctx.sfx('pop');
    onChange(oi);
    onSubmit(oi);
  };
  return html`<div class=${cx('m-mc-in', picked && 'has-pick', locked && 'is-locked')}>
    ${order.map((oi, pos) => html`<button key=${oi} type="button"
        class=${cx('m-mc-strip', value === oi && 'is-picked')} style=${{ '--i': pos }}
        disabled=${locked || picked} aria-pressed=${value === oi}
        onClick=${() => choose(oi)}>
      <${Letter} pos=${pos} />
      <span class="m-mc-text">${q.options[oi]}</span>
    </button>`)}
  </div>`;
}

function Mine({ q, seed, value, result }) {
  const order = useMemo(() => mcOrder(q, seed), [q.id, seed]);
  const pos = (oi) => order.indexOf(oi);
  const none = value === null || value === undefined;
  const right = !none && value === q.answer;
  return html`<div class="m-mc-mine">
    ${!right ? html`<div class="m-mc-mine-row">
      <span class="m-mc-mine-label">Dit svar</span>
      ${none
        ? html`<div class="m-mc-strip m-mc-strip--mine is-none"><span class="m-mc-text">Intet svar</span></div>`
        : html`<div class="m-mc-strip m-mc-strip--mine is-wrong"><${Letter} pos=${pos(value)} /><span class="m-mc-text">${q.options[value]}</span><span class="m-mc-mark" aria-hidden="true">✗</span></div>`}
    </div>` : null}
    <div class="m-mc-mine-row">
      <span class="m-mc-mine-label">${right ? 'Dit svar' : 'Rigtigt svar'}</span>
      <div class=${cx('m-mc-strip m-mc-strip--mine', right ? 'is-right' : 'is-facit')}><${Letter} pos=${pos(q.answer)} /><span class="m-mc-text">${q.options[q.answer]}</span><span class="m-mc-mark" aria-hidden="true">✓</span></div>
    </div>
  </div>`;
}

// ---------------------------------------------------------------------------
// TV: brættet (deles af Stage og Reveal)
// ---------------------------------------------------------------------------
function Hero({ q }) {
  const v = variantOf(q);
  if (v === 'quote') {
    return html`<div class="m-mc-hero m-mc-hero--quote">
      <span class="m-mc-quote-mark" aria-hidden="true">“</span>
      <${FitText} as="blockquote" max=${4.2} min=${1.8} class="m-mc-quote">${q.quote}<//>
    </div>`;
  }
  if (v === 'emoji') {
    return html`<div class="m-mc-hero m-mc-hero--emoji"><span class="m-mc-emoji">${q.emoji}</span></div>`;
  }
  return null;
}

function Board({ q, seed, entries, step = -1, stripRefs }) {
  const order = useMemo(() => mcOrder(q, seed), [q.id, seed]);
  const v = variantOf(q);
  const reveal = !!entries;
  const answered = reveal ? entries.filter((e) => e.value !== null && e.value !== undefined) : [];
  const missing = reveal ? entries.filter((e) => e.value === null || e.value === undefined) : [];
  const n = Math.max(1, answered.length);
  // kaskade: højst ~1,4 s uanset antal spillere
  const stagger = Math.min(110, 1400 / Math.max(1, answered.length));
  const big = answered.length > 12;
  let k = 0;
  const longest = Math.max(...q.options.map((o) => o.length));
  const textMax = v === 'quote' ? 2.4 : v === 'emoji' ? 2.6 : longest > 24 ? 2.8 : 3.6;

  return html`<div class=${cx('m-mc-board', `m-mc-board--${v}`, reveal && 'is-reveal', step >= 2 && 'is-verdict', longest > 30 && 'is-longopts')}>
    <${Hero} q=${q} />
    <div class="m-mc-grid">
      ${order.map((oi, pos) => {
        const who = answered.filter((e) => e.value === oi);
        const share = who.length / n;
        const isRight = oi === q.answer;
        return html`<div key=${oi} ref=${stripRefs ? (el) => { stripRefs.current[oi] = el; } : null}
            class=${cx('m-mc-strip', 'm-mc-strip--tv', step >= 2 && (isRight ? 'is-right' : 'is-dim'))} style=${{ '--i': pos, '--tilt': TILTS[pos] + 'deg' }}>
          <${Letter} pos=${pos} />
          <${FitText} as="span" max=${textMax} min=${1.3} class="m-mc-text">${q.options[oi]}<//>
          ${reveal ? html`<span class=${cx('m-mc-tray', big && 'is-dense')}>
            ${who.map((e) => {
              const i = k++;
              return html`<${Avatar} key=${e.player.pid} emoji=${e.player.avatar} color=${e.player.color} size=${big ? 'xs' : 'sm'}
                class=${cx('m-mc-ava', step >= 0 && 'is-in')} style=${{ animationDelay: Math.round(i * stagger) + 'ms' }} title=${e.player.name} />`;
            })}
          </span>` : null}
          ${reveal ? html`<span class=${cx('m-mc-count', step >= 1 && 'is-in')}>${num(who.length)}</span>` : null}
          ${reveal ? html`<span class="m-mc-bar" style=${{ '--share': step >= 1 ? share : 0, '--lc': colorVar(LETTER_COLORS[pos]) }}></span>` : null}
          ${step >= 2 && isRight ? html`<${Stamp} tone="ok" size="lg" tilt=${-9} class="m-mc-stamp">Rigtigt<//>` : null}
        </div>`;
      })}
    </div>
    ${reveal && missing.length ? html`<div class=${cx('m-mc-missing', step >= 1 && 'is-in')}>
      <span>Intet svar:</span>
      ${missing.map((e) => html`<${Avatar} key=${e.player.pid} emoji=${e.player.avatar} color=${e.player.color} size="xs" title=${e.player.name} />`)}
    </div>` : null}
  </div>`;
}

function Stage({ q, seed }) {
  return html`<${Board} q=${q} seed=${seed} />`;
}

const T_AVATARS = 300;
const T_BARS = 1900;
const T_VERDICT = 2500;

function Reveal({ q, seed, entries, ctx }) {
  const step = useTimeline([T_AVATARS, T_BARS, T_VERDICT]);
  const strips = useRef({});
  useEffect(() => {
    if (step !== 2) return;
    ctx.sfx('ding');
    const hits = entries.filter((e) => e.value === q.answer).length;
    if (!hits) return;
    const el = strips.current[q.answer];
    if (!el || typeof window === 'undefined') return;
    const r = el.getBoundingClientRect();
    ctx.fx.confetti({
      x: (r.left + r.width / 2) / window.innerWidth,
      y: (r.top + r.height / 2) / window.innerHeight,
      count: Math.min(220, 70 + hits * 14),
    });
  }, [step]);
  return html`<${Board} q=${q} seed=${seed} entries=${entries} step=${step} stripRefs=${strips} />`;
}

export default defineMechanic({
  type: 'mc',
  name: 'Klassikeren',
  icon: '🎯',
  verb: 'Vælg det rigtige svar',
  seconds: 20,
  autoLock: true,
  revealMs: 4500,
  Input,
  Stage,
  Reveal,
  Mine,
});
