// ============================================================================
// Lobbyen: "Du er med!" + legetøj — en raket, man trækker op og slipper (eller
// trykker på), så den flyver op på storskærmen; og en række skåle-emoji.
// ============================================================================

import { html, useState, useRef, useEffect } from '../../vendor/preact-htm.js';
import { Avatar, ConfettiBits } from '../../ui/kit.js';
import { cx, colorVar, clamp } from '../../lib/util.js';
import { num } from '../../lib/format.js';
import { usePointerDrag } from '../../lib/hooks.js';
import { CATEGORY_BY_ID } from '../../../data/categories.js';
import { LENGTHS } from '../../game/protocol.js';
import { QUESTIONS } from '../../game/bank.js';
import { lengthText } from '../../game/lengths.js';
import { line, LOBBY_SUBS, LOBBY_WAIT } from '../lines.js';
import { useCooldown } from '../parts.js';

const COOL = 1100;

/** Papirraket i spillerens farve (SVG). */
export function RocketArt({ color }) {
  const c = colorVar(color || 'gold');
  return html`<svg class="ph-rocket-svg" viewBox="0 0 60 120" aria-hidden="true" style=${{ '--rc': c }}>
    <path class="ph-rocket-flame" d="M22 92 Q30 122 38 92 Z" />
    <path class="ph-rocket-flame2" d="M25 92 Q30 110 35 92 Z" />
    <path class="ph-rocket-fin" d="M14 70 L4 96 L18 90 Z" />
    <path class="ph-rocket-fin" d="M46 70 L56 96 L42 90 Z" />
    <path class="ph-rocket-body" d="M30 4 C46 20 48 52 44 92 L16 92 C12 52 14 20 30 4 Z" />
    <path class="ph-rocket-nose" d="M30 4 C37 11 41 20 43 30 L17 30 C19 20 23 11 30 4 Z" />
    <circle class="ph-rocket-win" cx="30" cy="50" r="8" />
    <rect class="ph-rocket-band" x="16" y="74" width="28" height="6" rx="1" />
  </svg>`;
}

/** Træk raketten op og slip → fx('rocket'). Tryk virker også. */
export function RocketToy({ color, onLaunch }) {
  const [ready, start] = useCooldown(COOL);
  const [dy, setDy] = useState(0);
  const [flying, setFlying] = useState(0); // tæller: hver opsendelse får sin egen flyvende raket
  const [sent, setSent] = useState(0);
  const dragging = useRef(false);

  const launch = () => {
    if (!ready) return;
    start();
    setFlying((n) => n + 1);
    setSent((n) => n + 1);
    setDy(0);
    if (onLaunch) onLaunch();
  };

  const drag = usePointerDrag({
    disabled: !ready,
    onStart: () => {
      dragging.current = true;
    },
    onMove: (i) => setDy(clamp(i.dy, -140, 12)),
    onEnd: (i) => {
      dragging.current = false;
      if (i.cancelled) return setDy(0);
      // Trukket op (eller et tryk uden træk) → afsted.
      if (i.dy < -36 || (Math.abs(i.dy) < 10 && Math.abs(i.dx) < 10)) launch();
      else setDy(0);
    },
  });

  const pull = clamp(-dy / 140, 0, 1);
  return html`<div class="ph-toy">
    <div class="ph-toy-sky" aria-hidden="true">
      ${flying ? html`<div class="ph-rocket-fly" key=${flying}><${RocketArt} color=${color} /></div>` : null}
    </div>
    <button type="button" class=${cx('ph-rocket', 'k-drag', !ready && 'is-cool', pull > 0.25 && 'is-armed')}
        style=${{ '--dy': dy + 'px', '--pull': pull }} aria-label="Send en raket op på skærmen" ...${drag}
        onKeyDown=${(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); launch(); } }}>
      ${ready ? html`<${RocketArt} color=${color} />` : null}
    </button>
    <div class="ph-toy-pad" aria-hidden="true"></div>
    <p class="ph-toy-hint">
      ${sent
        ? html`<b class="ph-toy-sent" key=${sent}>Sendt! Kig op 🎆</b>`
        : html`Træk raketten op og slip – <br />så flyver den op på skærmen`}
    </p>
  </div>`;
}

export function LobbyScreen({ state, me, mePub, actions }) {
  const seed = state.seed + ':lobby';
  const others = state.players.filter((p) => p.pid !== me.pid);
  const cats = state.settings?.cats;
  const theme = cats?.length === 1 && CATEGORY_BY_ID[cats[0]];
  const len = theme ? { label: 'Temarunde', blurb: '5 + finale' }
    : LENGTHS[state.settings && state.settings.length] || LENGTHS.klassisk;
  const [cheersReady, startCheer] = useCooldown(COOL);
  const [cheer, setCheer] = useState(0);
  const pending = !mePub;
  const n = state.players.length;
  return html`<section class="ph-scene ph-lobby">
    <${ConfettiBits} seed=${'lobby' + me.pid} count=${8} zone="corners" />
    <div class="ph-lobby-head">
      <h1 class="ph-hero">${pending ? html`Du er på vej ind …` : html`Du er med, <span class="ph-hero-name">${me.name}</span>!`}</h1>
      <p class="ph-sub">${pending ? 'Skærmen tæller dig med om et øjeblik.' : theme ? theme.emoji + ' ' + theme.name : line(LOBBY_SUBS, seed)}</p>
    </div>
    <${RocketToy} color=${mePub ? mePub.color : 'gold'} onLaunch=${() => actions.fx('rocket')} />
    <div class="ph-lobby-cheer">
      <button type="button" class=${cx('ph-cheer', !cheersReady && 'is-cool')} onClick=${() => {
        if (!cheersReady) return;
        startCheer();
        setCheer((x) => x + 1);
        actions.fx('emoji', '🥂');
      }}>
        <span class="ph-cheer-glass" aria-hidden="true">🥂</span>
        <span class="ph-cheer-text">Skål med de andre</span>
        ${cheer ? html`<span class="ph-sent" key=${cheer}>skål!</span>` : null}
      </button>
    </div>
    <footer class="ph-lobby-foot">
      <div class="ph-lobby-who" aria-label="Med i spillet">
        ${others.slice(0, 7).map((p, i) => html`<${Avatar} key=${p.pid} emoji=${p.avatar} color=${p.color} size="xs" style=${{ '--i': i }} class="ph-lobby-av" />`)}
        ${others.length > 7 ? html`<span class="ph-lobby-more">+${others.length - 7}</span>` : null}
      </div>
      <p class="ph-lobby-count"><b>${num(n)}</b> er klar · ${len.label} <span class="ph-dim">(${len.all ? lengthText(len.id, QUESTIONS, cats) : len.blurb})</span></p>
      <p class="ph-lobby-wait">${line(LOBBY_WAIT, seed + state.players.length)}</p>
    </footer>
  </section>`;
}
