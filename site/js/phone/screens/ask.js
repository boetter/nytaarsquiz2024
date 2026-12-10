// ============================================================================
// Spørgsmålet (PhoneAsk), "Kig op!" og mit resultat (PhoneMine + placering).
// ============================================================================

import { html, useEffect } from '../../vendor/preact-htm.js';
import { PhoneAsk, PhoneMine } from '../../ui/shells.js';
import { cx } from '../../lib/util.js';
import { num, signed } from '../../lib/format.js';
import { questionById } from '../../game/bank.js';
import { getMechanic } from '../../mechanics/index.js';
import { jokerOn } from './round.js';
import { line, placeLine, LOOKUP_SUBS, LOOKUP_NONE } from '../lines.js';
import { Notice } from './notice.js';

export function AskScreen({ state, me, local, actions, ctx }) {
  const a = state.ask;
  const q = questionById(a.id);
  if (!q) return html`<${Notice} icon="🤔" title="Det spørgsmål kender mobilen ikke" text="Genindlæs siden, så henter den den nyeste udgave af quizzen." />`;
  const sent = local.sent && local.sent.ans;
  const locked = sent && sent.step === a.step ? sent.value : undefined;
  const step = a.step;
  return html`<div class="ph-scene ph-ask">
    <${PhoneAsk} key=${'ask' + step} q=${q} seed=${state.seed} startsAt=${a.startsAt} endsAt=${a.endsAt} now=${local.now}
      round=${state.round} joker=${jokerOn(state, me, local)} lockedValue=${locked} ctx=${ctx}
      onLock=${(value, t) => {
        if (value !== null && value !== undefined) actions.answer(value, t, step);
      }} />
  </div>`;
}

/** Hvornår storskærmens egen afsløring er færdig (server-ms). */
export function lookUntil(state) {
  if (!state || state.phase !== 'reveal' || !state.reveal) return 0;
  const q = questionById(state.reveal.id);
  let ms = 3000;
  try {
    if (q) ms = revealMsSafe(q);
  } catch (e) {
    ms = 3000;
  }
  return state.at + ms;
}

function revealMsSafe(q) {
  const m = getMechanic(q.type);
  return typeof m.revealMsFor === 'function' ? m.revealMsFor(q) : m.revealMs;
}

export function LookUpScreen({ state, me }) {
  const res = state.reveal && state.reveal.results[me.pid];
  const none = !res || res.value === null || res.value === undefined;
  const final = state.round && state.round.final;
  return html`<section class="ph-scene ph-look">
    <div class="ph-look-screen" aria-hidden="true">
      <span class="ph-look-ray ph-look-ray--1"></span>
      <span class="ph-look-ray ph-look-ray--2"></span>
      <span class="ph-look-ray ph-look-ray--3"></span>
      <span class="ph-look-tv"><span class="ph-look-eyes">👀</span></span>
    </div>
    <h1 class="ph-look-title">Kig op!</h1>
    <p class="ph-sub">${none ? line(LOOKUP_NONE, state.seed + ':n' + state.step) : final ? 'Midnatsfinalen afgøres på storskærmen.' : line(LOOKUP_SUBS, state.seed + ':l' + state.step)}</p>
    <p class="ph-look-arrow" aria-hidden="true">↑</p>
  </section>`;
}

export function MineScreen({ state, me, local, ctx, solo }) {
  const rv = state.reveal;
  const q = questionById(rv.id);
  const res = rv.results[me.pid];
  useEffect(() => {
    if (res && res.correct && local.celebrate) local.celebrate();
  }, [rv.step]);
  if (!q) return null;
  if (!res) {
    return html`<${Notice} icon="⏳" title="Du kom ind midt i spørgsmålet" text="Det her nåede du ikke – næste spørgsmål er dit." />`;
  }
  const n = state.players.length;
  const final = state.round && state.round.final;
  return html`<section class="ph-scene ph-mine">
    <div class="ph-mine-shell">
      <${PhoneMine} key=${'mine' + rv.step} q=${q} seed=${state.seed} value=${res.value} result=${res} round=${state.round} ctx=${ctx} />
    </div>
    ${solo
      ? html`<p class="ph-place is-solo"><span>I alt <b>${num(res.score)}</b> point</span>${res.streak >= 2 ? html` · <span>${num(res.streak)} rigtige i træk</span>` : null}</p>`
      : html`<p class=${cx('ph-place', res.move > 0 ? 'is-up' : res.move < 0 ? 'is-down' : 'is-same')}>
          <span class="ph-place-arrow" aria-hidden="true">${res.move > 0 ? '↑' : res.move < 0 ? '↓' : '='}</span>
          <span class="ph-place-rank">${placeLine(res.rank, res.move)}</span>
          <span class="ph-place-of">af ${num(n)}${final ? html` · ${signed(res.pts)}` : null}</span>
        </p>`}
  </section>`;
}
