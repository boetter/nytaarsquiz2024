// ============================================================================
// STORSKÆRMEN — start: demo-tilstand, genoptag et gemt spil, nyt rum — eller uden mobiler.
// ============================================================================

import { html, render, useState, useEffect } from '../vendor/preact-htm.js';
import { Button, ConfettiBits } from '../ui/kit.js';
import { api } from '../net/api.js';
import { createSky } from '../fx/fireworks.js';
import { sound } from '../fx/sound.js';
import { createLiveRuntime, readSaved, readParked, forgetSaved, shelveSaved, takeSaved, inProgress, isKeeper } from './runtime.js';
import { CATEGORIES } from '../../data/categories.js';
import { QUESTIONS } from '../game/bank.js';
import { LENGTHS } from '../game/protocol.js';
import { questionCount } from '../game/lengths.js';
import { num, plural } from '../lib/format.js';
import { App } from './app.js';

const P = new URLSearchParams(location.search);
const theme = CATEGORIES.find((c) => c.id === P.get('tema'));
const root = document.getElementById('app');

function makeSkies() {
  const mk = (cls) => {
    const el = document.createElement('div');
    el.className = 'sky-layer ' + cls;
    document.body.appendChild(el);
    return createSky(el);
  };
  return { back: mk('is-back'), front: mk('is-front') };
}

let skies = null;
function mount(rt, error) {
  if (!skies) skies = makeSkies();
  render(html`<${App} rt=${rt} back=${skies.back} front=${skies.front} error=${error || null} />`, root);
}

function ago(ms) {
  const m = Math.round(ms / 60000);
  if (m < 1) return 'lige før';
  if (m < 60) return `for ${m} min. siden`;
  const h = Math.floor(m / 60);
  if (h < 24) return `for ${h} t ${m % 60} min. siden`;
  const d = Math.round(h / 24);
  return `for ${plural(d, 'dag', 'dage')} siden`;
}

const PHASE_NAME = {
  lobby: 'i lobbyen', intro: 'ved introen', vote: 'ved afstemningen', round: 'ved en rundeintro', ask: 'midt i et spørgsmål',
  reveal: 'ved en afsløring', scores: 'ved stillingen', wager: 'ved Midnatsfinalen', awards: 'ved priserne', podium: 'ved podiet', pause: 'på pause',
};

// Samme fane genindlæst (F5, nedbrud) midt i et spil → fortsæt med det samme, uden kort.
const LIVE_KEY = 'nq26.tv.live';
function reloaded(saved) {
  try {
    return !!saved && sessionStorage.getItem(LIVE_KEY) === saved.code && Date.now() - saved.at < 15 * 60 * 1000;
  } catch (e) {
    return false;
  }
}

/** Alle gemte spil: det seneste først, så dem, der er lagt til side. */
function savedGames() {
  const saved = readSaved();
  return (saved ? [saved] : []).concat(readParked());
}

/** Hvem og hvor langt: "63 af 252 spørgsmål · Alfred, Hugo og 2 til". */
function summary(sv) {
  const snap = sv.snap;
  const cats = snap.settings && snap.settings.cats;
  const len = LENGTHS[snap.settings && snap.settings.length];
  const names = Object.values(snap.players || {}).sort((a, b) => b.score - a.score).map((p) => p.name);
  const who = names.length > 4 ? names.slice(0, 3).join(', ') + ` og ${names.length - 3} til` : names.join(', ');
  const far = len && len.all && inProgress(snap.phase)
    ? `${num((snap.asked || []).length)} af ${num(questionCount(QUESTIONS, cats))} spørgsmål`
    : PHASE_NAME[snap.phase] || 'undervejs';
  return ['Gemt ' + ago(Date.now() - sv.at), far, who].filter(Boolean).join(' · ');
}

/** Kortet, der henter et gemt spil frem. Flere spil på pause står på en liste. */
function ResumeCard({ list, onResume, onNew, onForget }) {
  const [sure, setSure] = useState(null);
  const one = list.length === 1 ? list[0] : null;
  const key = (sv) => sv.code + sv.at;
  const drop = (sv) => (sure === key(sv)
    ? html`<button type="button" class="tv-boot-drop is-sure" onClick=${() => { setSure(null); onForget(sv); }}>Slet spillet for altid?</button>`
    : html`<button type="button" class="tv-boot-drop" onClick=${() => setSure(key(sv))}>Slet</button>`);
  return html`<div class="tv-boot-card">
    <span class="tv-kicker">${one ? 'Der er et spil i gang' : 'I har flere spil på pause'}</span>
    <h1 class="tv-boot-title">${!one ? 'Hvilket spil vil I fortsætte?'
      : one.local ? 'Fortsæt spillet uden mobiler?' : html`Fortsæt spillet i rum <span class="tv-boot-code">${one.code}</span>?`}</h1>
    ${one
      ? html`<p class="tv-boot-text">${summary(one)}</p>`
      : html`<ul class="tv-boot-list">
          ${list.map((sv) => html`<li key=${key(sv)}>
            <span class="tv-boot-code">${sv.local ? 'Uden mobiler' : sv.code}</span>
            <span class="tv-boot-sum">${summary(sv)}</span>
            ${drop(sv)}
            <${Button} variant="gold" size="md" icon="▶" onClick=${() => onResume(sv)}>Fortsæt<//>
          </li>`)}
        </ul>`}
    <div class="tv-boot-actions">
      ${one ? html`<${Button} variant="gold" size="lg" icon="▶" onClick=${() => onResume(one)}>Fortsæt<//>` : null}
      <${Button} variant="paper" size="lg" onClick=${onNew}>Nyt spil<//>
    </div>
    ${list.some(isKeeper) ? html`<p class="tv-boot-foot">Starter I et nyt, bliver spil på pause liggende her. ${one ? drop(one) : null}</p>` : null}
  </div>`;
}

function Boot() {
  const [mode, setMode] = useState({ k: 'checking' });

  const startLive = (code, hostKey, snap, local, paused) => {
    try {
      sessionStorage.setItem(LIVE_KEY, code);
    } catch (e) {
      /* privat tilstand */
    }
    const rt = createLiveRuntime({ code, hostKey, snap, local, paused });
    if (theme && (!snap || snap.phase === 'lobby')) rt.command('cats', [theme.id]);
    if (theme) history.replaceState(null, '', location.pathname);
    mount(rt);
  };
  const startLocal = () => {
    shelveSaved();
    startLive('LOKAL', 'lokal', null, true);
  };

  const newRoom = () => {
    setMode({ k: 'checking' });
    api.createRoom().then(
      (r) => {
        shelveSaved();
        startLive(r.code, r.hostKey, null, false);
      },
      () => setMode({ k: 'offline' }),
    );
  };

  const isGone = (err) => !!err && (err.status === 403 || err.status === 404);
  const offerOrNew = () => {
    const list = savedGames();
    if (list.length) setMode({ k: 'resume', list });
    else newRoom();
  };

  /** Hent et gemt spil frem. Har serveren ryddet rummet væk imens, åbnes det igen med samme kode. */
  const resume = (sv, paused) => {
    const go = (rested) => {
      takeSaved(sv);
      startLive(sv.code, sv.hostKey, sv.snap, !!sv.local, (paused || rested) && inProgress(sv.snap.phase));
    };
    if (sv.local) return go(false);
    setMode({ k: 'checking' });
    return api.inbox(sv.code, sv.hostKey, {}).then(
      () => go(false),
      (err) => {
        if (!isGone(err)) return setMode({ k: 'offline', keep: true });
        if (!inProgress(sv.snap.phase)) {
          forgetSaved(sv);
          return offerOrNew();
        }
        return api.reopenRoom(sv.code, sv.hostKey).then(() => go(true), () => setMode({ k: 'offline', keep: true }));
      },
    );
  };

  const check = () => {
    setMode({ k: 'checking' });
    const saved = readSaved();
    api.ping().then(
      () => {
        if (reloaded(saved) && (!theme || saved.snap.phase === 'lobby')) return resume(saved, false);
        if (saved && !saved.local && !inProgress(saved.snap.phase)) {
          // Der er ingen point at redde: er rummet væk, så start bare et nyt.
          return api.inbox(saved.code, saved.hostKey, {}).then(offerOrNew, (err) => {
            if (isGone(err)) forgetSaved(saved);
            offerOrNew();
          });
        }
        return offerOrNew();
      },
      () => {
        const list = savedGames().filter((sv) => sv.local);
        if (reloaded(saved) && saved.local) resume(saved, false);
        else if (list.length) setMode({ k: 'resume', list });
        else setMode({ k: 'offline', keep: savedGames().length > 0 });
      },
    );
  };

  useEffect(check, []);

  const k = mode.k;
  let body;
  if (k === 'checking') {
    body = html`<div class="tv-boot-card is-quiet"><span class="tv-boot-spinner" aria-hidden="true">🕛</span><p class="tv-boot-text">Gør scenen klar …</p></div>`;
  } else if (k === 'resume') {
    body = html`<${ResumeCard} list=${mode.list} onResume=${(sv) => resume(sv, true)} onNew=${newRoom}
      onForget=${(sv) => { forgetSaved(sv); offerOrNew(); }} />`;
  } else {
    body = html`<div class="tv-boot-card">
      <span class="tv-kicker">Forbindelsen</span>
      <h1 class="tv-boot-title">Mobilerne kan ikke komme på lige nu</h1>
      <p class="tv-boot-text">Serveren svarer ikke. Prøv igen om lidt – eller kør showet uden mobiler: spørgsmål og facit kommer på skærmen, og I svarer højt.${mode.keep ? ' Jeres gemte spil bliver liggende.' : ''}</p>
      <div class="tv-boot-actions">
        <${Button} variant="gold" size="lg" icon="↻" onClick=${check}>Prøv igen<//>
        <${Button} variant="paper" size="lg" icon="🎙️" onClick=${startLocal}>Spil uden mobiler<//>
      </div>
    </div>`;
  }
  return html`<div class="tv-app"><div class="k-stage16x9 tv-stage tv-boot">
    <${ConfettiBits} seed="boot" count=${22} zone="edges" scale=${2} />
    <div class="tv-logo tv-logo--boot">
      <span class="tv-logo-kicker">Nytårsquiz</span>
      <span class="tv-logo-year">2026</span>
    </div>
    ${body}
  </div></div>`;
}

function main() {
  document.documentElement.classList.add('is-tv');
  // Lyd låses op ved første gestus — også på startskærmen.
  const unlock = () => sound.unlock();
  window.addEventListener('pointerdown', unlock, { once: true });
  window.addEventListener('keydown', unlock, { once: true });

  if (P.has('demo')) {
    import('./demo.js').then((mod) => {
      const { rt, error } = mod.createDemoRuntime(P);
      mount(rt, error);
    });
    return;
  }
  render(html`<${Boot} />`, root);
}

main();
