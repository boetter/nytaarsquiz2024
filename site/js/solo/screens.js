// ============================================================================
// Solo-udgavens egne skærme: start (navn, avatar, længde) og slut (point, rekord).
// Resten af spillet er mobilens visningslag (js/phone/game.js) med local.solo = true.
// ============================================================================

import { html, useState } from '../vendor/preact-htm.js';
import { Button, ConfettiBits, Stamp, Avatar } from '../ui/kit.js';
import { cx } from '../lib/util.js';
import { num } from '../lib/format.js';
import { AVATARS, LENGTHS, NAME_MAX } from '../game/protocol.js';
import { QUESTIONS } from '../game/bank.js';
import { availableLengths, themeQuestions } from '../game/lengths.js';
import { CATEGORIES, CATEGORY_GROUPS, CATEGORY_BY_ID } from '../../data/categories.js';
import { useShare } from '../phone/screens/podium.js';
import { clipName } from '../phone/screens/join.js';

// "Det hele" hører til på storskærmen, hvor et spil kan sættes på pause i dagevis.
const LENGTH_IDS = Object.keys(LENGTHS).filter((id) => !LENGTHS[id].all);
const THEMES = new Map([
  ...CATEGORY_GROUPS.map((g) => [g.id, g]),
  ...CATEGORIES.map((c) => [c.id, { ...c, cats: [c.id] }]),
]);

export function themeById(id) {
  return THEMES.get(id);
}

// En enkelt kategori har altid samme længde. Bevar nøglerne for de gamle rekorder.
export function recordKey(theme, length) {
  const choice = themeById(theme);
  if (!choice) return length;
  return choice.cats.length === 1 ? choice.id : choice.id + ':' + length;
}

/** Antal spørgsmål i en længde (+ finalen) – dog højst dem, emnerne har. */
export function questionsIn(id, choice) {
  const l = LENGTHS[id];
  const pool = choice ? QUESTIONS.filter((q) => choice.cats.includes(q.cat)).length : QUESTIONS.length;
  return l ? Math.min(l.rounds * l.perRound + 1, pool) : 0;
}

/**
 * @param {{ name?: string, avatar?: string, length?: string, theme?: string, records?: object, muted?: boolean,
 *           onStart: (o:{name:string,avatar:string,length:string,theme:string}) => void, onMute?: (b:boolean) => void }} p
 */
export function SoloStart({ name: name0 = '', avatar: av0 = '', length: len0 = 'kvik', theme: theme0 = '', records = {}, muted, onStart, onMute }) {
  const [name, setName] = useState(clipName(name0));
  const [avatar, setAvatar] = useState(AVATARS.indexOf(av0) !== -1 ? av0 : AVATARS[0]);
  const [wanted, setLength] = useState(LENGTH_IDS.includes(len0) ? len0 : 'kvik');
  const [theme, setTheme] = useState(theme0);
  const choice = themeById(theme);
  const single = choice && choice.cats.length === 1;
  // Få spørgsmål rækker ikke til de lange spil.
  const lengths = choice && !single ? availableLengths(QUESTIONS, choice.cats).filter((id) => LENGTH_IDS.includes(id)) : LENGTH_IDS;
  const length = lengths.includes(wanted) ? wanted : lengths[lengths.length - 1];
  const best = records[recordKey(theme, length)];
  const go = (e) => {
    if (e) e.preventDefault();
    onStart({ name: name.trim() || 'Dig', avatar, length, theme });
  };
  return html`<form class="so-start ph-scene" onSubmit=${go} autocomplete="off">
    <${ConfettiBits} seed="solo-start" count=${12} zone="corners" />
    <header class="so-head">
      <span class="so-badge">Solo</span>
      <h1 class="so-title k-logo"><span>Nytårsquiz</span> <span class="k-year">2026</span></h1>
      <p class="ph-sub">Vælg ét emne, eller bland flere.</p>
    </header>

    <div class="so-who">
      <${Avatar} emoji=${avatar} color="gold" size="lg" class="so-who-av" />
      <label class="so-who-name">
        <span class="ph-label">Dit navn <small>(valgfrit)</small></span>
        <input class="ph-input" type="text" autocomplete="nickname" autocapitalize="words" enterkeyhint="done" spellcheck="false"
          maxlength=${NAME_MAX * 2} placeholder="Fx Maja" value=${name}
          onInput=${(e) => { const v = clipName(e.currentTarget.value); if (v !== e.currentTarget.value) e.currentTarget.value = v; setName(v); }} />
      </label>
    </div>
    <div class="so-avs" role="radiogroup" aria-label="Avatar">
      ${AVATARS.map((a) => html`<button key=${a} type="button" role="radio" aria-checked=${a === avatar}
        class=${cx('ph-av', a === avatar && 'is-on')} onClick=${() => setAvatar(a)}>${a}</button>`)}
    </div>

    <label class="so-theme">
      <span class="sr-only">Kategorier</span>
      <select value=${theme} onChange=${(e) => setTheme(e.currentTarget.value)}>
        <option value="">Alle kategorier</option>
        ${CATEGORY_GROUPS.map((g) => html`<option key=${g.id} value=${g.id}>${g.name}</option>`)}
        ${CATEGORY_GROUPS.map((g) => html`<optgroup key=${'group-' + g.id} label=${g.name + ' · temarunde'}>
          ${g.cats.map((id) => html`<option key=${id} value=${id}>${CATEGORY_BY_ID[id].emoji} ${CATEGORY_BY_ID[id].name}</option>`)}
        </optgroup>`)}
      </select>
    </label>

    ${single ? html`<div class="so-short" role="status">
      <span aria-hidden="true">${choice.emoji}</span>
      <div><b>Temarunde</b><p>${themeQuestions(QUESTIONS, choice.id)} spørgsmål + midnatsfinalen</p>
        ${best ? html`<small>Rekord ${num(best.score)} point</small>` : null}
      </div>
    </div>` : html`<div class="so-lens" role="radiogroup" aria-label="Længde">
      ${lengths.map((id) => {
        const l = LENGTHS[id];
        const rec = records[recordKey(theme, id)];
        return html`<button key=${id} type="button" role="radio" aria-checked=${length === id}
            class=${cx('so-len', length === id && 'is-on')} onClick=${() => setLength(id)}>
          <b>${l.label}</b>
          <span>${num(questionsIn(id, choice))} spørgsmål</span>
          <small>${rec ? 'Rekord ' + num(rec.score) : l.blurb}</small>
        </button>`;
      })}
    </div>`}

    <div class="so-go">
      <${Button} type="submit" variant="gold" size="lg" block>Start<//>
      <div class="so-links">
        <button type="button" class="so-mute" aria-pressed=${!muted} onClick=${() => onMute && onMute(!muted)}>${muted ? '🔇 Lyd fra' : '🔊 Lyd til'}</button>
        <a href="/" class="so-home">Til forsiden</a>
      </div>
    </div>
  </form>`;
}

/**
 * @param {{ me: {name,avatar}, score: number, right: number, of: number, length: string, theme?: string, record: boolean,
 *           best?: number|null, onAgain: Function, demo?: boolean }} p
 */
export function SoloEnd({ me, score, right, of, length, theme, record, best, onAgain, demo }) {
  const [msg, share] = useShare();
  const l = LENGTHS[length] || LENGTHS.kvik;
  const choice = themeById(theme);
  const single = choice && choice.cats.length === 1;
  const title = choice ? choice.name : l.label;
  const detail = single ? 'Temarunde' : choice ? l.label : l.blurb;
  const game = choice && !single ? title + ' · ' + detail : title;
  const url = '/solo' + (choice ? '?tema=' + choice.id + (single ? '' : '&laengde=' + l.id) : '');
  const text = `Jeg fik ${num(score)} point og ${num(right)} af ${num(of)} rigtige i Nytårsquiz 2026 (${game}).${record ? ' Ny personlig rekord!' : ''} Kan du slå mig?`;
  const pct = of ? right / of : 0;
  const verdict = pct === 1 ? 'Fuld plade! Hvem tør udfordre dig?' : pct >= 0.8 ? 'Du er klar til at dyste mod hele familien!' : pct >= 0.55 ? 'Flot! Du fik over halvdelen rigtige.' : 'Klar til revanche?';
  return html`<section class="so-end ph-scene">
    <${ConfettiBits} seed="solo-end" count=${18} zone="edges" />
    <p class="ph-kicker">${me.name === 'Dig' ? 'Godt nytår!' : 'Godt nytår, ' + me.name + '!'}</p>
    <div class="so-score">
      <span class="so-score-num">${num(score)}</span>
      <span class="so-score-unit">point</span>
    </div>
    ${record
      ? html`<${Stamp} tone="gold" size="md" tilt=${-3} class="so-record">Ny personlig rekord!<//>`
      : best ? html`<p class="so-best">Din rekord er <b>${num(best)} point</b></p>` : null}
    <div class="so-stats">
      <div class="so-stat"><b>${num(right)}<small>/${num(of)}</small></b><span>rigtige</span></div>
      <div class=${cx('so-stat', choice && 'so-stat--theme')}><b>${title}</b><span>${detail}</span></div>
    </div>
    <p class="ph-final-line">${verdict}</p>
    <div class="so-end-actions">
      <${Button} variant="gold" size="lg" block icon="↻" onClick=${onAgain}>Spil igen<//>
      <${Button} variant="paper" size="md" block icon="📣" onClick=${() => share(text, demo ? '' : location.origin + url)}>Del resultat<//>
      <a href="/" class="so-home so-home--end">Til forsiden</a>
    </div>
    <p class="ph-foot-line" role="status">${msg || 'Start showet på storskærmen for at dyste mod familien.'}</p>
  </section>`;
}
