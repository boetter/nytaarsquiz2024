// ============================================================================
// Solo-udgavens egne skærme: start (navn, avatar, længde) og slut (point, rekord).
// Resten af spillet er mobilens visningslag (js/phone/game.js) med local.solo = true.
// ============================================================================

import { html, useState } from '../vendor/preact-htm.js';
import { Button, ConfettiBits, Stamp, Avatar } from '../ui/kit.js';
import { cx } from '../lib/util.js';
import { num } from '../lib/format.js';
import { AVATARS, LENGTHS, NAME_MAX } from '../game/protocol.js';
import { useShare } from '../phone/screens/podium.js';
import { clipName } from '../phone/screens/join.js';

const LENGTH_IDS = Object.keys(LENGTHS);

/** Antal spørgsmål i en længde (+ finalen). */
export function questionsIn(id) {
  const l = LENGTHS[id];
  return l ? l.rounds * l.perRound + 1 : 0;
}

/**
 * @param {{ name?: string, avatar?: string, length?: string, records?: object, muted?: boolean,
 *           onStart: (o:{name:string,avatar:string,length:string}) => void, onMute?: (b:boolean) => void }} p
 */
export function SoloStart({ name: name0 = '', avatar: av0 = '', length: len0 = 'kvik', records = {}, muted, onStart, onMute }) {
  const [name, setName] = useState(clipName(name0));
  const [avatar, setAvatar] = useState(AVATARS.indexOf(av0) !== -1 ? av0 : AVATARS[0]);
  const [length, setLength] = useState(LENGTHS[len0] ? len0 : 'kvik');
  const go = (e) => {
    if (e) e.preventDefault();
    onStart({ name: name.trim() || 'Dig', avatar, length });
  };
  return html`<form class="so-start ph-scene" onSubmit=${go} autocomplete="off">
    <${ConfettiBits} seed="solo-start" count=${12} zone="corners" />
    <header class="so-head">
      <span class="so-badge">Solo</span>
      <h1 class="so-title">Nytårsquiz <em>2026</em></h1>
      <p class="ph-sub">Hele året i quiz – på din egen skærm og i dit eget tempo.</p>
    </header>

    <div class="so-who">
      <${Avatar} emoji=${avatar} color="gold" size="lg" class="so-who-av" />
      <label class="so-who-name">
        <span class="ph-label">Dit navn <small>(valgfrit)</small></span>
        <input class="ph-input" type="text" autocomplete="nickname" autocapitalize="words" enterkeyhint="done" spellcheck="false"
          maxlength=${NAME_MAX * 2} placeholder="Dig" value=${name}
          onInput=${(e) => { const v = clipName(e.currentTarget.value); if (v !== e.currentTarget.value) e.currentTarget.value = v; setName(v); }} />
      </label>
    </div>
    <div class="so-avs" role="radiogroup" aria-label="Avatar">
      ${AVATARS.map((a) => html`<button key=${a} type="button" role="radio" aria-checked=${a === avatar}
        class=${cx('ph-av', a === avatar && 'is-on')} onClick=${() => setAvatar(a)}>${a}</button>`)}
    </div>

    <div class="so-lens" role="radiogroup" aria-label="Længde">
      ${LENGTH_IDS.map((id) => {
        const l = LENGTHS[id];
        const rec = records[id];
        return html`<button key=${id} type="button" role="radio" aria-checked=${length === id}
            class=${cx('so-len', length === id && 'is-on')} onClick=${() => setLength(id)}>
          <b>${l.label}</b>
          <span>${num(questionsIn(id))} spørgsmål</span>
          <small>${rec ? 'Rekord ' + num(rec.score) : l.blurb}</small>
        </button>`;
      })}
    </div>

    <div class="so-go">
      <${Button} type="submit" variant="gold" size="lg" block icon="▶">Start<//>
      <div class="so-links">
        <button type="button" class="so-mute" aria-pressed=${!muted} onClick=${() => onMute && onMute(!muted)}>${muted ? '🔇 Lyd fra' : '🔊 Lyd til'}</button>
        <a href="/" class="so-home">Til forsiden</a>
      </div>
    </div>
  </form>`;
}

/**
 * @param {{ me: {name,avatar}, score: number, right: number, of: number, length: string, record: boolean,
 *           best?: number|null, onAgain: Function, demo?: boolean }} p
 */
export function SoloEnd({ me, score, right, of, length, record, best, onAgain, demo }) {
  const [msg, share] = useShare();
  const l = LENGTHS[length] || LENGTHS.kvik;
  const text = `Jeg fik ${num(score)} point og ${num(right)} af ${num(of)} rigtige i Nytårsquiz 2026 (${l.label}).${record ? ' Ny personlig rekord!' : ''} Kan du slå mig?`;
  const pct = of ? right / of : 0;
  const verdict = pct >= 0.8 ? 'Du kender dit 2026 til fingerspidserne.' : pct >= 0.55 ? 'Flot! Året sidder godt fast.' : pct >= 0.3 ? 'Godt gået – og nu ved du lidt mere.' : 'Året gik vist lidt hen over hovedet på dig. Prøv igen!';
  return html`<section class="so-end ph-scene">
    <${ConfettiBits} seed="solo-end" count=${18} zone="edges" />
    <p class="ph-kicker">Godt nytår, ${me.name}!</p>
    <div class="so-score">
      <span class="so-score-num">${num(score)}</span>
      <span class="so-score-unit">point</span>
    </div>
    ${record
      ? html`<${Stamp} tone="gold" size="lg" tilt=${-6}>Ny personlig rekord!<//>`
      : best ? html`<p class="so-best">Din rekord i ${l.label}: <b>${num(best)}</b></p>` : null}
    <div class="so-stats">
      <div class="so-stat"><b>${num(right)}<small>/${num(of)}</small></b><span>rigtige</span></div>
      <div class="so-stat"><b>${l.label}</b><span>${l.blurb}</span></div>
    </div>
    <p class="ph-final-line">${verdict}</p>
    <div class="so-end-actions">
      <${Button} variant="gold" size="lg" block icon="🔁" onClick=${onAgain}>Spil igen<//>
      <div class="so-end-row">
        <${Button} variant="paper" size="md" icon="📣" class="so-grow" onClick=${() => share(text, demo ? '' : location.origin + '/solo')}>Del resultat<//>
        <a class="k-btn k-btn--ghost k-btn--md so-grow" href="/"><span class="k-btn-label">Til forsiden</span></a>
      </div>
    </div>
    <p class="ph-foot-line" role="status">${msg || 'Endnu sjovere med familien: start showet på storskærmen.'}</p>
  </section>`;
}
