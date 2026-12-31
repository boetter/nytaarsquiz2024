// Intro: reglerne følger den valgte spilform.
import { html } from '../../vendor/preact-htm.js';
import { TimeBar } from '../../ui/kit.js';
import { CATEGORY_BY_ID } from '../../../data/categories.js';
import { QUESTIONS } from '../../game/bank.js';
import { themeText } from '../../game/lengths.js';
import { line, INTRO_LINES } from '../lines.js';

const RULES = [
  ['⚡', 'Svar hurtigt', 'Et rigtigt svar giver point. Fart giver lidt ekstra.'],
  ['🎯', 'Ni måder at svare på', 'Swipe, træk, drej og ryst. Hver svarform har sit trick.'],
  ['🃏', 'Én joker hver', 'Spil den i starten af en runde, og få dobbelt point.'],
];

export function IntroScreen({ state, local, solo }) {
  const cats = state.settings?.cats;
  const theme = cats?.length === 1 && CATEGORY_BY_ID[cats[0]];
  const rules = theme ? [
    [theme.emoji, theme.name, themeText(QUESTIONS, theme.id) + ' i samme emne.'],
    ['🃏', 'Spil jokeren', 'Tryk på jokeren før første spørgsmål for at få dobbelt point.'],
    ['🌟', 'Midnatsfinalen', 'Hvor mange point tør du satse på det sidste spørgsmål?'],
  ] : RULES;
  return html`<section class="ph-scene ph-intro">
    ${state.until ? html`<${TimeBar} startsAt=${state.at} endsAt=${state.until} now=${local.now} class="ph-bar" />` : null}
    <h1 class="ph-title">${solo ? 'Sådan spiller du' : 'Sådan gør I'}</h1>
    <ol class="ph-rules">
      ${rules.map((r, i) => html`<li key=${i} class="ph-rule" style=${{ '--i': i }}>
        <span class="ph-rule-no">${i + 1}</span>
        <span class="ph-rule-icon" aria-hidden="true">${r[0]}</span>
        <span class="ph-rule-text"><b>${r[1]}</b><span>${r[2]}</span></span>
      </li>`)}
    </ol>
    <p class="ph-kicker-line">${solo ? 'Klar? Så går det løs!' : line(INTRO_LINES, state.seed + ':intro')}</p>
  </section>`;
}
