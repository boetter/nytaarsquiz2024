// ============================================================================
// STORSKÆRMEN — start: demo-tilstand, genoptag et gemt spil, nyt rum — eller uden mobiler.
// ============================================================================

import { html, render, useState, useEffect } from '../vendor/preact-htm.js';
import { Button, ConfettiBits } from '../ui/kit.js';
import { api } from '../net/api.js';
import { createSky } from '../fx/fireworks.js';
import { sound } from '../fx/sound.js';
import { createLiveRuntime, readSaved, clearSaved } from './runtime.js';
import { CATEGORIES } from '../../data/categories.js';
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
  return `for ${h} t ${m % 60} min. siden`;
}

const PHASE_NAME = {
  lobby: 'i lobbyen', intro: 'ved introen', vote: 'ved afstemningen', round: 'ved en rundeintro', ask: 'midt i et spørgsmål',
  reveal: 'ved en afsløring', scores: 'ved stillingen', wager: 'ved Midnatsfinalen', awards: 'ved priserne', podium: 'ved podiet',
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

function Boot() {
  const [mode, setMode] = useState({ k: 'checking' });

  const startLive = (code, hostKey, snap, local) => {
    try {
      sessionStorage.setItem(LIVE_KEY, code);
    } catch (e) {
      /* privat tilstand */
    }
    const rt = createLiveRuntime({ code, hostKey, snap, local });
    if (theme && (!snap || snap.phase === 'lobby')) rt.command('cats', [theme.id]);
    if (theme) history.replaceState(null, '', location.pathname);
    mount(rt);
  };
  const startLocal = () => startLive('LOKAL', 'lokal', null, true);

  const newRoom = () => {
    setMode({ k: 'checking' });
    api.createRoom().then(
      (r) => startLive(r.code, r.hostKey, null, false),
      () => setMode({ k: 'offline' }),
    );
  };

  const check = () => {
    setMode({ k: 'checking' });
    const saved = readSaved();
    const offer = (sv) => (reloaded(sv) && (!theme || sv.snap.phase === 'lobby') ? startLive(sv.code, sv.hostKey, sv.snap, !!sv.local) : setMode({ k: 'resume', saved: sv }));
    api.ping().then(
      () => {
        if (saved && !saved.local) {
          api.inbox(saved.code, saved.hostKey, {}).then(
            () => offer(saved),
            (err) => {
              if (err && (err.status === 403 || err.status === 404)) {
                clearSaved();
                newRoom();
              } else offer(saved);
            },
          );
        } else if (saved && saved.local) offer(saved);
        else newRoom();
      },
      () => {
        if (saved && saved.local) offer(saved);
        else setMode({ k: 'offline' });
      },
    );
  };

  useEffect(check, []);

  const k = mode.k;
  let body;
  if (k === 'checking') {
    body = html`<div class="tv-boot-card is-quiet"><span class="tv-boot-spinner" aria-hidden="true">🕛</span><p class="tv-boot-text">Gør scenen klar …</p></div>`;
  } else if (k === 'resume') {
    const s = mode.saved;
    const ph = s.snap && s.snap.phase;
    const n = s.snap && s.snap.players ? Object.keys(s.snap.players).length : 0;
    body = html`<div class="tv-boot-card">
      <span class="tv-kicker">Der er et spil i gang</span>
      <h1 class="tv-boot-title">${s.local ? 'Fortsæt spillet uden mobiler?' : html`Fortsæt spillet i rum <span class="tv-boot-code">${s.code}</span>?`}</h1>
      <p class="tv-boot-text">Gemt ${ago(Date.now() - s.at)} · ${PHASE_NAME[ph] || 'undervejs'}${n ? ` · ${n} ${n === 1 ? 'spiller' : 'spillere'}` : ''}</p>
      <div class="tv-boot-actions">
        <${Button} variant="gold" size="lg" icon="▶" onClick=${() => startLive(s.code, s.hostKey, s.snap, !!s.local)}>Fortsæt<//>
        <${Button} variant="paper" size="lg" onClick=${() => { clearSaved(); newRoom(); }}>Nyt spil<//>
      </div>
    </div>`;
  } else {
    body = html`<div class="tv-boot-card">
      <span class="tv-kicker">Forbindelsen</span>
      <h1 class="tv-boot-title">Mobilerne kan ikke komme på lige nu</h1>
      <p class="tv-boot-text">Serveren svarer ikke. Prøv igen om lidt – eller kør showet uden mobiler: spørgsmål og facit kommer på skærmen, og I svarer højt.</p>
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
