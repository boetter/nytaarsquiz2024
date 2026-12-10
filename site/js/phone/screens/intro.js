// Intro: de tre regler som papirkort + "Find mobilen frem".
import { html } from '../../vendor/preact-htm.js';
import { TimeBar } from '../../ui/kit.js';
import { line, INTRO_LINES } from '../lines.js';

const RULES = [
  ['⚡', 'Svar på mobilen', 'Rigtigt giver point – hurtigt giver lidt flere.'],
  ['🎯', 'Ni måder at svare på', 'Swipe, træk, drej og ryst. Hver svarform har sit trick.'],
  ['🃏', 'Én joker hver', 'Spil den i starten af en runde: dobbelt op i hele runden.'],
];

export function IntroScreen({ state, local, solo }) {
  return html`<section class="ph-scene ph-intro">
    ${state.until ? html`<${TimeBar} startsAt=${state.at} endsAt=${state.until} now=${local.now} class="ph-bar" />` : null}
    <h1 class="ph-title">${solo ? 'Sådan spiller du' : 'Sådan gør I'}</h1>
    <ol class="ph-rules">
      ${RULES.map((r, i) => html`<li key=${i} class="ph-rule" style=${{ '--i': i }}>
        <span class="ph-rule-no">${i + 1}</span>
        <span class="ph-rule-icon" aria-hidden="true">${r[0]}</span>
        <span class="ph-rule-text"><b>${r[1]}</b><span>${solo && i === 0 ? 'Rigtigt giver point – hurtigt giver lidt flere.' : r[2]}</span></span>
      </li>`)}
    </ol>
    <p class="ph-kicker-line">${solo ? 'Klar? Så går det løs!' : line(INTRO_LINES, state.seed + ':intro')}</p>
  </section>`;
}
