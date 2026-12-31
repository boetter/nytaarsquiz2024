// INTRO — hovedperson: de tre regler, der flipper ind som papirkort.
import { html, useMemo } from '../../vendor/preact-htm.js';
import { cx, colorVar } from '../../lib/util.js';
import { ConfettiBits } from '../../ui/kit.js';
import { CATEGORY_BY_ID } from '../../../data/categories.js';
import { QUESTIONS } from '../../game/bank.js';
import { themeText } from '../../game/lengths.js';
import { toast } from '../../game/lines.js';
import { MECHANICS } from '../../mechanics/index.js';
import { useSince, stepOf, useOnStep, ToastLine } from '../ui.js';

const RULES = [
  { icon: '📱', color: 'cyan', title: 'Svar på mobilen', text: 'Et rigtigt svar giver point. Fart giver lidt ekstra.' },
  { fan: ['pop', 'swipe', 'slider', 'map', 'letters'], color: 'pink', title: 'Hver svarform har sit trick', text: 'Swipe, træk, drej, ryst – og peg på Danmarkskortet.' },
  { icon: '🃏', color: 'violet', title: 'Én joker hver', text: 'Dobbelt op i en hel runde. Vælg den med omhu.' },
];
const RULES_LOCAL = [
  { icon: '📣', color: 'cyan', title: 'Svar i flok', text: 'Råb svaret højt – den hurtigste får æren.' },
  { fan: ['mc', 'order', 'wheel', 'map', 'slider'], color: 'pink', title: 'Ni slags spørgsmål', text: 'Kort, tal, rækkefølger, årshjulet og meget mere.' },
  { icon: '⭐', color: 'violet', title: 'Facit på skærmen', text: 'Værten trykker videre, når I er klar.' },
];
const MARKS = [600, 2400, 4200, 6000];

export function IntroScene({ st, tv }) {
  const el = useSince(tv.now, st.at, 120);
  const step = stepOf(el, MARKS);
  const n = st.players.length;
  const cats = st.settings?.cats;
  const theme = cats?.length === 1 && CATEGORY_BY_ID[cats[0]];
  const rules = theme ? [
    { icon: theme.emoji, color: 'cyan', title: theme.name, text: themeText(QUESTIONS, theme.id) + ' i samme emne.' },
    n ? { icon: '🃏', color: 'pink', title: 'Spil jokeren', text: 'Tryk på jokeren før første spørgsmål for at få dobbelt point.' } : RULES_LOCAL[0],
    n ? { icon: '🌟', color: 'violet', title: 'Midnatsfinalen', text: 'Hvor mange point tør I satse på det sidste spørgsmål?' } : RULES_LOCAL[2],
  ] : n ? RULES : RULES_LOCAL;
  useOnStep(step, (s) => tv.sfx(s < 3 ? 'flip' : 'pop', { volume: 0.7, pitch: 1 + s * 0.08 }));
  const line = useMemo(() => toast('intro', { state: st, seed: st.seed }), [st.seed]);

  return html`<div class="tv-intro">
    <${ConfettiBits} seed="intro" count=${18} zone="corners" scale=${1.8} />
    <header class="tv-head tv-head--center">
      <span class="tv-kicker">Velkommen til Nytårsquiz 2026</span>
      <h1 class="tv-title">Sådan gør I</h1>
    </header>
    <div class="tv-rules">
      ${rules.map((r, i) => html`<div key=${i} class=${cx('tv-rule', step >= i && 'is-in')} style=${{ '--rc': colorVar(r.color), '--i': i }}>
        <span class="tv-rule-no">${i + 1}</span>
        ${r.fan
          ? html`<span class="tv-rule-icon tv-rule-icon--fan" aria-hidden="true">${r.fan.map((t, k) => html`<span key=${t} class="tv-fan" style=${{ '--k': k - (r.fan.length - 1) / 2, '--k2': (k - (r.fan.length - 1) / 2) * (k - (r.fan.length - 1) / 2), '--j': k }}>${MECHANICS[t] ? MECHANICS[t].icon : ''}</span>`)}</span>`
          : html`<span class="tv-rule-icon" aria-hidden="true">${r.icon}</span>`}
        <h2 class="tv-rule-title">${r.title}</h2>
        <p class="tv-rule-text">${r.text}</p>
      </div>`)}
    </div>
    <div class=${cx('tv-intro-go', step >= 3 && 'is-in')}>
      <span class="tv-intro-go-text">${n ? 'Find mobilerne frem – nu går det løs!' : 'Klar? Nu går det løs!'}</span>
      <${ToastLine} text=${line} />
    </div>
  </div>`;
}
