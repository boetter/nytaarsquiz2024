// ============================================================================
// Mobilens faste dele: bordkortet øverst, emoji-bjælken, værtsbjælken og banneret.
// Rene komponenter (ingen netværk, intet lager).
// ============================================================================

import { html, useState, useEffect, useRef } from '../vendor/preact-htm.js';
import { Avatar, Button } from '../ui/kit.js';
import { cx, colorVar } from '../lib/util.js';
import { num } from '../lib/format.js';
import { REACTIONS, LENGTHS } from '../game/protocol.js';
import { QUESTIONS } from '../game/bank.js';
import { availableLengths, lengthText, questionCount } from '../game/lengths.js';
import { CATEGORY_BY_ID } from '../../data/categories.js';

/** Kort spærring efter et tryk (fx 1 pr. sekund). → [klar, start()] */
export function useCooldown(ms) {
  const [until, setUntil] = useState(0);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const ready = until === 0;
  const start = () => {
    setUntil(Date.now() + ms);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setUntil(0), ms);
  };
  return [ready, start];
}

/**
 * Bordkortet øverst: avatar, navn, point og placering.
 * @param {{ player: {name,avatar,color}, score?: number|null, rank?: number|null, of?: number, tag?: string, onTap?: Function }} p
 */
export function TableCard({ player, score, rank, of, tag }) {
  if (!player) return null;
  return html`<header class="ph-card" style=${{ '--pc': colorVar(player.color || 'gold') }}>
    <${Avatar} emoji=${player.avatar} color=${player.color || 'gold'} size="sm" class="ph-card-av" />
    <span class="ph-card-name">${player.name}</span>
    ${tag ? html`<span class="ph-card-tag">${tag}</span>` : null}
    ${typeof score === 'number'
      ? html`<span class="ph-card-score"><b>${num(score)}</b><small>point</small></span>`
      : null}
    ${rank ? html`<span class="ph-card-rank" title="Placering">nr. ${rank}${of ? html`<small>/${of}</small>` : null}</span>` : null}
  </header>`;
}

/** Emoji-bjælke: send en reaktion op på storskærmen (højst ca. 1 pr. sekund). */
export function Reactions({ onSend, label = 'Send op på skærmen' }) {
  const [ready, start] = useCooldown(1000);
  const [sent, setSent] = useState(null); // { e, n }
  const n = useRef(0);
  const send = (e) => {
    if (!ready) return;
    start();
    n.current += 1;
    setSent({ e, n: n.current });
    if (onSend) onSend(e);
  };
  return html`<nav class="ph-react" aria-label=${label}>
    ${REACTIONS.map((e) => html`<button key=${e} type="button" class=${cx('ph-react-btn', !ready && 'is-cool')}
        onClick=${() => send(e)} aria-label=${'Send ' + e}>
      <span aria-hidden="true">${e}</span>
      ${sent && sent.e === e ? html`<span class="ph-sent" key=${sent.n}>sendt!</span>` : null}
    </button>`)}
  </nav>`;
}

/** Smalt banner øverst ved udfald. */
export function Banner({ status }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (status === 'ok' || !status) {
      setShow(false);
      return undefined;
    }
    // Korte blink (et enkelt fejlet kald) skal ikke vises.
    const id = setTimeout(() => setShow(true), 1200);
    return () => clearTimeout(id);
  }, [status]);
  if (!show || status === 'ok' || status === 'gone') return null;
  return html`<div class="ph-banner" role="status">
    <span class="ph-banner-dot" aria-hidden="true"></span>
    ${status === 'offline' ? 'Ingen forbindelse – prøver igen …' : 'Forbindelsen driller – prøver igen …'}
  </div>`;
}

const LENGTH_IDS = Object.keys(LENGTHS);

/**
 * Værtens fjernbetjening (kun med hostKey).
 * @param {{ state: object, onControl: (cmd:string, arg?:*) => void, compact?: boolean }} p
 */
export function HostBar({ state, onControl, compact }) {
  const [flash, setFlash] = useState('');
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  if (!state) return null;
  const ph = state.phase;
  const send = (cmd, arg, id) => {
    onControl(cmd, arg);
    setFlash(id || cmd);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setFlash(''), 900);
  };
  const auto = state.settings && state.settings.auto;
  const btnCls = (id) => cx('ph-host-btn', flash === id && 'is-flash');

  let body;
  if (ph === 'lobby') {
    const len = state.settings ? state.settings.length : 'klassisk';
    const choices = availableLengths(QUESTIONS, state.settings && state.settings.cats);
    body = html`${choices.length ? html`<div class="ph-host-len" role="radiogroup" aria-label="Spillets længde">
        ${LENGTH_IDS.map((id) => html`<button disabled=${!choices.includes(id)} key=${id} type="button" role="radio" aria-checked=${len === id}
            class=${cx('ph-host-tab', len === id && 'is-on')} onClick=${() => send('length', id, 'len-' + id)}>
          <b>${LENGTHS[id].label}</b><small>${LENGTHS[id].all ? 'alle ' + num(questionCount(QUESTIONS, state.settings && state.settings.cats)) : lengthText(id, QUESTIONS).replace(/^ca\. /, '')}</small>
        </button>`)}
      </div>` : null}
      <${Button} variant="gold" size="md" block icon="🎬" class=${btnCls('start')} onClick=${() => send('start')}>
        ${state.players.length ? 'Start showet' : 'Start uden mobiler'}
      <//>`;
  } else if (ph === 'pause') {
    body = html`<${Button} variant="gold" size="md" block icon="▶" class=${btnCls('next')} onClick=${() => send('next')}>Fortsæt spillet<//>`;
  } else if (ph === 'podium') {
    body = html`<div class="ph-host-row">
      <${Button} variant="gold" size="md" icon="🔁" class=${cx('ph-host-grow', btnCls('again'))} onClick=${() => send('again')}>Én gang til<//>
    </div>`;
  } else {
    const pick = ph === 'vote' && state.vote && !state.vote.winner && state.until === null;
    body = html`${pick
        ? html`<div class="ph-host-pick">
            ${state.vote.options.map((c) => {
              const cat = CATEGORY_BY_ID[c];
              return html`<button key=${c} type="button" class=${btnCls('pick-' + c)} style=${{ '--cat': colorVar(cat ? cat.color : 'gold') }}
                  onClick=${() => send('pick', c, 'pick-' + c)}>
                <span aria-hidden="true">${cat ? cat.emoji : '?'}</span><b>${cat ? cat.name : c}</b>
              </button>`;
            })}
          </div>`
        : null}
      <div class="ph-host-row">
        <${Button} variant="gold" size=${compact ? 'sm' : 'md'} icon="▶" class=${cx('ph-host-grow', btnCls('next'))} onClick=${() => send('next')}>Videre<//>
        <button type="button" class=${cx('ph-host-auto', auto && 'is-on', flash === 'auto' && 'is-flash')} aria-pressed=${!!auto}
            onClick=${() => send('auto', !auto)}>
          <span class="ph-host-auto-knob" aria-hidden="true"></span>
          <span>Auto ${auto ? 'til' : 'fra'}</span>
        </button>
        ${ph === 'awards' ? null : html`<button type="button" class=${cx('ph-host-auto', 'ph-host-pause', state.pausing && 'is-on', flash === 'pause' && 'is-flash')}
            aria-pressed=${!!state.pausing} aria-label=${state.pausing ? 'Fortryd pausen' : 'Hold pause'} title=${state.pausing ? 'Pausen begynder efter facit' : 'Hold pause'}
            onClick=${() => send('pause', !state.pausing)}><span aria-hidden="true">❚❚</span></button>`}
      </div>`;
  }
  return html`<aside class=${cx('ph-host', compact && 'is-compact')} aria-label="Fjernbetjening">
    <span class="ph-host-label">Vært</span>
    ${body}
  </aside>`;
}
