// ============================================================================
// "Sandt eller skrøne" (swipe) — en bunke kort; swipe højre = sandt, venstre = skrøne
// (eller brug knapperne). Låses efter sidste kort.
// value = [true|false|null, …] pr. kort i q.cards-rækkefølge.
// Etiketter: q.yes / q.no (standard "Sandt" / "Skrøne").
// ============================================================================

import { html, useState, useEffect, useRef, useMemo } from '../vendor/preact-htm.js';
import { defineMechanic } from './contract.js';
import { cx, clamp } from '../lib/util.js';
import { usePointerDrag, useTimeline } from '../lib/hooks.js';
import { Avatar, Stamp, FitText } from '../ui/kit.js';

const PER_CARD_S = 7;
const REVEAL_LEAD = 1500;
const REVEAL_EACH = 1100;

export const yesLabel = (q) => q.yes || 'Sandt';
export const noLabel = (q) => q.no || 'Skrøne';

const filled = (v, n) => {
  const out = [];
  for (let i = 0; i < n; i += 1) out.push(v && v[i] !== undefined ? v[i] : null);
  return out;
};

// ---------------------------------------------------------------------------
// Mobil: kortbunken
// ---------------------------------------------------------------------------
function Input({ q, value, onChange, onSubmit, locked, ctx }) {
  const n = q.cards.length;
  const yes = yesLabel(q);
  const no = noLabel(q);
  const [answers, setAnswers] = useState(() => filled(value, n));
  const [fly, setFly] = useState(null); // { idx, dir: 1|-1 }
  const cardRef = useRef(null);
  const busy = useRef(false);
  const idx = answers.indexOf(null);
  const done = idx === -1;

  // Ny kladde udefra (fx genindlæsning)
  useEffect(() => {
    if (value && JSON.stringify(value) !== JSON.stringify(answers)) setAnswers(filled(value, n));
  }, [JSON.stringify(value)]);

  const decide = (dir) => {
    if (locked || done || busy.current) return;
    busy.current = true;
    ctx.sfx('swipe');
    ctx.buzz(10);
    setFly({ idx, dir });
    setTimeout(() => {
      const next = answers.slice();
      next[idx] = dir > 0;
      setAnswers(next);
      setFly(null);
      busy.current = false;
      if (next.indexOf(null) === -1) onSubmit(next);
      else onChange(next);
    }, 260);
  };

  const setDrag = (dx) => {
    const el = cardRef.current;
    if (!el) return;
    const w = el.offsetWidth || 300;
    const p = clamp(dx / (w * 0.32), -1, 1);
    el.style.transition = 'none';
    el.style.transform = `translateX(${dx}px) rotate(${dx * 0.05}deg)`;
    el.style.setProperty('--p', p.toFixed(3));
  };
  const reset = () => {
    const el = cardRef.current;
    if (!el) return;
    el.style.transition = '';
    el.style.transform = '';
    el.style.setProperty('--p', '0');
  };

  const drag = usePointerDrag({
    disabled: locked || done,
    onStart: () => !busy.current,
    onMove: (i) => setDrag(i.dx),
    onEnd: (i) => {
      const el = cardRef.current;
      const w = (el && el.offsetWidth) || 300;
      const far = Math.abs(i.dx) > w * 0.3;
      const fast = Math.abs(i.vx) > 0.55 && Math.abs(i.dx) > 24;
      if (!i.cancelled && (far || fast)) {
        // fortsæt fra fingerens position
        if (el) {
          el.style.transition = '';
          el.style.transform = '';
        }
        decide(i.dx > 0 ? 1 : -1);
      } else reset();
    },
  });

  useEffect(reset, [idx]);

  // Tastatur (computer/solo): ← = skrøne, → = sandt. Ingen fortryd: ét kort ad gangen, som med fingeren.
  const decideRef = useRef(decide);
  decideRef.current = decide;
  const liveRef = useRef(false);
  liveRef.current = !locked && !done;
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
      // Er bunken låst eller tom, er piletasterne ikke vores – lad dem være
      if (!liveRef.current) return;
      const t = e.target;
      if (t && t.closest && t.closest('input, textarea, select, [contenteditable="true"], [role="slider"]')) return;
      e.preventDefault();
      decideRef.current(e.key === 'ArrowRight' ? 1 : -1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return html`<div class=${cx('m-swipe-in', locked && 'is-locked', done && 'is-done')}>
    <div class="m-swipe-pile">
      ${done
        ? html`<div class="m-swipe-empty">
            <span class="m-swipe-empty-title">Bunken er tom</span>
            <span class="m-swipe-empty-head">Dine svar</span>
            <div class="m-swipe-chips">
              ${answers.map((a, i) => html`<span key=${i} class=${cx('m-swipe-chip', a ? 'is-yes' : 'is-no')}>${i + 1}<b>${a ? '✓' : '✗'}</b></span>`)}
            </div>
            <span class="m-swipe-empty-key"><b aria-hidden="true">✓</b> ${yes} · <b aria-hidden="true">✗</b> ${no}</span>
          </div>`
        : q.cards.map((card, i) => {
            if (i < idx || i > idx + 2) return null;
            const depth = i - idx;
            const isTop = depth === 0;
            const flying = fly && fly.idx === i;
            return html`<div key=${i}
                ref=${isTop ? cardRef : null}
                class=${cx('m-swipe-card', isTop && 'is-top', isTop && !locked && 'k-drag', flying && (fly.dir > 0 ? 'is-fly-yes' : 'is-fly-no'))}
                style=${{ '--d': depth, zIndex: 10 - depth }}
                ...${isTop ? drag : {}}>
              <span class="m-swipe-no-tag" aria-hidden="true">${no} ✗</span>
              <span class="m-swipe-yes-tag" aria-hidden="true">${yes} ✓</span>
              <span class="m-swipe-num">${i + 1}/${n}</span>
              <${FitText} max=${1.55} min=${1} class="m-swipe-text">${card.t}<//>
            </div>`;
          }).reverse()}
    </div>
    <div class="m-swipe-controls">
      <button type="button" class="m-swipe-btn is-no" disabled=${locked || done} onClick=${() => decide(-1)} aria-label=${no}>
        <span class="m-swipe-btn-glyph" aria-hidden="true">✗</span><span class="m-swipe-btn-label">${no}</span>
      </button>
      <div class="m-swipe-dots" aria-label=${`Kort ${Math.min(n, done ? n : idx + 1)} af ${n}`}>
        ${answers.map((a, i) => html`<span key=${i} class=${cx('m-swipe-dot', a === true && 'is-yes', a === false && 'is-no', i === idx && 'is-cur')}></span>`)}
      </div>
      <button type="button" class="m-swipe-btn is-yes" disabled=${locked || done} onClick=${() => decide(1)} aria-label=${yes}>
        <span class="m-swipe-btn-glyph" aria-hidden="true">✓</span><span class="m-swipe-btn-label">${yes}</span>
      </button>
    </div>
  </div>`;
}

function Mine({ q, value }) {
  const v = filled(value, q.cards.length);
  return html`<div class=${cx('m-swipe-mine', q.cards.length > 4 && 'is-many')}>
    ${q.cards.map((c, i) => {
      const a = v[i];
      const ok = a === c.a;
      return html`<div key=${i} class=${cx('m-swipe-mrow', a === null ? 'is-none' : ok ? 'is-ok' : 'is-bad')}>
        <span class="m-swipe-mrow-mark" aria-hidden="true">${a === null ? '–' : ok ? '✓' : '✗'}</span>
        <span class="m-swipe-mrow-text">${c.t}</span>
        <span class=${cx('m-swipe-mrow-truth', c.a ? 'is-yes' : 'is-no')}>${c.a ? yesLabel(q) : noLabel(q)}</span>
      </div>`;
    })}
  </div>`;
}

// ---------------------------------------------------------------------------
// TV
// ---------------------------------------------------------------------------
function Legend({ q }) {
  return html`<div class="m-swipe-legend">
    <span class="m-swipe-legend-no"><b aria-hidden="true">←</b> ${noLabel(q)} <span aria-hidden="true">✗</span></span>
    <span class="m-swipe-legend-mid">Swipe på mobilen</span>
    <span class="m-swipe-legend-yes"><span aria-hidden="true">✓</span> ${yesLabel(q)} <b aria-hidden="true">→</b></span>
  </div>`;
}

function Strips({ q, entries, step = -1 }) {
  const n = q.cards.length;
  const reveal = !!entries;
  const cols = n <= 3 ? 1 : 2;
  const rows = Math.ceil(n / cols);
  const longest = Math.max(...q.cards.map((c) => c.t.length));
  // Meget tekst pr. kort (påstand + forklaring): forklaringen må ikke presse påstanden eller klippes
  const wordy = reveal && Math.max(...q.cards.map((c) => c.t.length + (c.why ? c.why.length : 0))) > 215;
  const maxRem = cols === 1 ? 3 : 2.6;
  return html`<div class=${cx('m-swipe-strips', `is-cols-${cols}`, reveal && 'is-reveal', longest > 70 && 'is-long', wordy && 'is-wordy')}
      style=${{ gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}>
    ${q.cards.map((c, i) => {
      const shown = reveal && step >= i;
      const fooled = shown ? entries.filter((e) => Array.isArray(e.value) && e.value[i] === !c.a) : [];
      return html`<div key=${i} class=${cx('m-swipe-strip', shown && (c.a ? 'is-yes' : 'is-no'))} style=${{ '--i': i, '--tilt': (i % 2 ? 0.5 : -0.5) + 'deg' }}>
        <span class="m-swipe-strip-num">${i + 1}</span>
        <${FitText} max=${maxRem} min=${1.1} class="m-swipe-strip-body">
          <span class="m-swipe-strip-text">${c.t}</span>
          ${reveal && c.why ? html`<span class=${cx('m-swipe-why', shown && 'is-in')}>${c.why}</span>` : null}
        <//>
        ${reveal ? html`<div class="m-swipe-strip-side">
          ${shown ? html`<${Stamp} tone=${c.a ? 'ok' : 'bad'} size="md" tilt=${i % 2 ? 6 : -7}>${c.a ? yesLabel(q) : noLabel(q)}<//>` : null}
          ${fooled.length ? html`<div class="m-swipe-fooled" title="Hoppede på den">
            ${fooled.slice(0, 7).map((e, k) => html`<${Avatar} key=${e.player.pid} emoji=${e.player.avatar} color=${e.player.color} size="sm"
              class="m-swipe-fooled-ava" style=${{ animationDelay: 250 + k * 60 + 'ms' }} title=${e.player.name} />`)}
            ${fooled.length > 7 ? html`<span class="m-swipe-more">+${fooled.length - 7}</span>` : null}
            <span class="m-swipe-fooled-cap">${fooled.length === 1 ? `${fooled[0].player.name} hoppede på den` : 'hoppede på den'}</span>
          </div>` : null}
        </div>` : null}
      </div>`;
    })}
  </div>`;
}

function Stage({ q }) {
  return html`<div class="m-swipe-board">
    <${Strips} q=${q} />
    <${Legend} q=${q} />
  </div>`;
}

function Reveal({ q, entries, ctx }) {
  const n = q.cards.length;
  const marks = useMemo(() => {
    const m = [];
    for (let i = 0; i < n; i += 1) m.push(REVEAL_LEAD + i * REVEAL_EACH);
    m.push(REVEAL_LEAD + (n - 1) * REVEAL_EACH + 650);
    return m;
  }, [n]);
  const step = useTimeline(marks);
  useEffect(() => {
    if (step < 0) return;
    if (step < n) ctx.sfx('flip');
    else ctx.sfx('ding');
  }, [step]);
  const perfect = entries.filter((e) => Array.isArray(e.value) && q.cards.every((c, i) => e.value[i] === c.a));
  const final = step >= n;
  return html`<div class="m-swipe-board is-reveal">
    <${Strips} q=${q} entries=${entries} step=${step} />
    <div class=${cx('m-swipe-perfect', final && 'is-in')}>
      ${perfect.length
        ? html`<span class="m-swipe-perfect-label">Alle rigtige:</span>
            ${perfect.slice(0, 14).map((e) => html`<span key=${e.player.pid} class="m-swipe-perfect-p"><${Avatar} emoji=${e.player.avatar} color=${e.player.color} size="sm" /><span>${e.player.name}</span></span>`)}
            ${perfect.length > 14 ? html`<span class="m-swipe-more">+${perfect.length - 14}</span>` : null}`
        : html`<span class="m-swipe-perfect-label">Ingen fik alle rigtige. Skrønerne vandt denne gang.</span>`}
    </div>
  </div>`;
}

export default defineMechanic({
  type: 'swipe',
  name: 'Sandt eller skrøne',
  icon: '🃏',
  verb: 'Swipe højre for sandt, venstre for skrøne',
  seconds: 28,
  secondsFor: (q) => Math.max(20, PER_CARD_S * q.cards.length),
  autoLock: true,
  revealMs: REVEAL_LEAD + REVEAL_EACH * 6,
  revealMsFor: (q) => REVEAL_LEAD + REVEAL_EACH * q.cards.length,
  Input,
  Stage,
  Reveal,
  Mine,
});
