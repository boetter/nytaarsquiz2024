// ============================================================================
// MOBILENS VISNINGSLAG — en ren funktion af PublicState.
//
//   PhoneGame({ state, me, actions, local })
//     state    PublicState (eller null, før skærmen har skrevet noget)
//     me       { pid, name, avatar, hostKey? }
//     actions  { answer(value, tMs, step?), vote(cat), joker(on), wager(amount, step?), fx(kind, emoji?),
//                control(cmd, arg), next() (solo), rejoin(), leave() }
//     local    { now(): server-ms, status: 'ok'|'retrying'|'offline'|'gone', sent: PlayerInputs,
//                solo: bool, demo: bool, removed?: bool, bankMismatch?: bool, paused?: bool (rummet var på pause sidst), sfx?: fn, celebrate?: fn,
//                soloRound?: { right, of, pts } }
//
// Ingen netværkskald og intet lager her — drivlagene (phone/app.js, solo/app.js, phone/demo.js)
// leverer state og handlinger. Solo genbruger hele laget med local.solo = true.
// ============================================================================

import { html, useState, useEffect, useLayoutEffect, useMemo, useRef } from '../vendor/preact-htm.js';
import { makeCtx } from '../ui/shells.js';
import { catStyle, Button } from '../ui/kit.js';
import { cx, buzz } from '../lib/util.js';
import { TableCard, Reactions, Banner, HostBar } from './parts.js';
import { Notice } from './screens/notice.js';
import { LobbyScreen } from './screens/lobby.js';
import { IntroScreen } from './screens/intro.js';
import { VoteScreen } from './screens/vote.js';
import { RoundScreen, jokerOn } from './screens/round.js';
import { AskScreen, LookUpScreen, MineScreen, lookUntil } from './screens/ask.js';
import { ScoresScreen } from './screens/scores.js';
import { WagerScreen } from './screens/wager.js';
import { AwardsScreen } from './screens/awards.js';
import { PodiumScreen } from './screens/podium.js';
import { PauseScreen } from './screens/pause.js';

const noop = () => {};

/** Haptik kun efter et tryk (ellers klager Chrome i konsollen, og iOS har den ikke). */
function safeBuzz(p) {
  try {
    const ua = typeof navigator !== 'undefined' && navigator.userActivation;
    if (ua && !ua.hasBeenActive) return;
  } catch (e) {
    return;
  }
  buzz(p);
}
const FUN = { reveal: 1, scores: 1, awards: 1, podium: 1 };

// Kan scenen være på sin plads? På en lille telefon med browserens bjælker fremme – og hos værten, hvor
// fjernbetjeningen tager sin del – er svaret ikke altid ja. Skallen måler derfor scenens naturlige højde mod
// pladsen (.ph-main) og strammer ét trin ad gangen (CSS: .ph.is-low, så .ph.is-tiny), til scenen kan være der.
// Er der stadig ikke plads, ruller scenen i stedet for at blive klemt sammen. Målingen følger indholdet (lange
// navne, flere spillere, to linjer i stedet for én), ikke en fast skærmstørrelse.
const LANDSCAPE = '(orientation: landscape) and (max-height: 520px)';

/**
 * Scenens stramning: '' | 'low' | 'tiny'. <main> skiftes ud med scenen, så hver scene begynder i fuld udgave.
 * Bordkortet, reaktionerne og fjernbetjeningen må aldrig afhænge af svaret – de bestemmer selv pladsen.
 */
function useFit(mainRef, sceneKey) {
  const [st, setSt] = useState({ key: sceneKey, level: 0 });
  const level = st.key === sceneKey ? st.level : 0;
  const live = useRef({});
  live.current = { key: sceneKey, level };

  const check = () => {
    const el = mainRef.current;
    const scene = el && el.firstElementChild;
    const { key, level: now } = live.current;
    // Spørgsmålet og resultatkortet har deres egen ramme, der selv strammer; den liggende mobil har sit eget layout
    if (!scene || !scene.classList.contains('ph-scene') || scene.classList.contains('ph-ask') || scene.classList.contains('ph-mine')) return;
    if (typeof window.matchMedia === 'function' && window.matchMedia(LANDSCAPE).matches) {
      if (now) setSt({ key, level: 0 });
      return;
    }
    if (now >= 2 || !el.clientHeight) return;
    let need;
    if (now === 0) {
      // I fuld udgave må scenen give sig; mål, hvad den ville fylde, hvis den ikke måtte
      const keep = scene.style.flexShrink;
      scene.style.flexShrink = '0';
      need = scene.offsetHeight;
      scene.style.flexShrink = keep;
    } else {
      need = scene.offsetHeight; // de stramme udgaver holder selv scenen på dens naturlige højde
    }
    if (need > el.clientHeight + 1) setSt({ key, level: now + 1 });
  };

  // Efter hver gentegning: indholdet kan være vokset, og et strammere trin skal måles igen
  useLayoutEffect(check);

  // Ændrer pladsen sig (skærmen drejes, et banner kommer til), begynder scenen forfra i fuld udgave
  useLayoutEffect(() => {
    const el = mainRef.current;
    if (!el) return undefined;
    let alive = true;
    const again = () => {
      if (!alive) return;
      if (live.current.level) setSt({ key: live.current.key, level: 0 });
      else check();
    };
    // Skrifterne kan lande efter første tegning og give teksten en anden højde
    const fonts = document.fonts;
    if (fonts && fonts.status === 'loading' && fonts.ready) fonts.ready.then(again, () => {});
    if (fonts && fonts.addEventListener) fonts.addEventListener('loadingdone', again);
    // Scenen kan vokse, uden at skallen tegnes om (en besked dukker op, en linje ombrydes): mål igen – men stram kun
    const mo = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => { if (alive) check(); });
    if (mo) mo.observe(el, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'hidden'] });
    // Pladsen er rammens ydre mål: en rullebjælke, der kommer og går med stramningen, må ikke sætte målingen i gang igen
    let w = el.offsetWidth;
    let h = el.offsetHeight;
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
      if (el.offsetWidth === w && el.offsetHeight === h) return;
      w = el.offsetWidth;
      h = el.offsetHeight;
      again();
    });
    if (ro) ro.observe(el);
    return () => {
      alive = false;
      if (fonts && fonts.removeEventListener) fonts.removeEventListener('loadingdone', again);
      if (mo) mo.disconnect();
      if (ro) ro.disconnect();
    };
  }, [sceneKey]);

  return level === 2 ? 'tiny' : level === 1 ? 'low' : '';
}

/** Gentegn, når "Kig op!" er slut (state.at + revealMs). */
function useLookDone(state, local) {
  const until = !local.solo && state && state.phase === 'reveal' ? lookUntil(state) : 0;
  const [, bump] = useState(0);
  useEffect(() => {
    if (!until) return undefined;
    const left = until - local.now();
    if (left <= 0) return undefined;
    const id = setTimeout(() => bump((x) => x + 1), left + 30);
    return () => clearTimeout(id);
  }, [until]);
  return !until || local.now() >= until;
}

/** Kategorien, der "ejer" skærmen lige nu. */
function sceneCat(state) {
  if (!state) return null;
  if (state.phase === 'vote') return state.vote && state.vote.winner;
  if (state.phase === 'wager') return state.wager && state.wager.cat;
  if (state.round && (state.phase === 'round' || state.phase === 'ask' || state.phase === 'reveal' || state.phase === 'scores')) return state.round.cat;
  return null;
}

export function PhoneGame({ state, me, actions: acts, local: loc }) {
  const local = Object.assign({ now: () => Date.now(), status: 'ok', sent: {}, solo: false, demo: false }, loc || {});
  if (!local.sent) local.sent = {};
  const actions = Object.assign(
    { answer: noop, vote: noop, joker: noop, wager: noop, fx: noop, control: noop, next: noop, rejoin: noop, leave: noop },
    acts || {},
  );
  const solo = !!local.solo;
  const ctx = useMemo(() => makeCtx({ surface: solo ? 'solo' : 'phone', sfx: local.sfx || noop, buzz: safeBuzz }), [solo, local.sfx]);
  const lookDone = useLookDone(state, local);

  // --- særlige tilstande ----------------------------------------------------
  let special = null;
  if (local.bankMismatch) {
    special = html`<${Notice} icon="🔄" title="Skærmen har en nyere quiz" text="Mobilen og storskærmen har ikke samme udgave af spørgsmålene. Genindlæs siden – og hjælper det ikke, så genindlæs storskærmen." action="Genindlæs" onAction=${() => location.reload()} />`;
  } else if (local.status === 'gone' && !solo && local.paused) {
    special = html`<${Notice} icon="⏸️" title="Spillet er på pause" text="Dine point er gemt. Prøv igen, når spillet er åbnet på storskærmen." action="Prøv igen" onAction=${() => location.reload()} action2="Prøv en anden kode" onAction2=${actions.leave} />`;
  } else if (local.status === 'gone' && !solo) {
    special = html`<${Notice} icon="🚪" title="Rummet findes ikke længere" text="Måske er showet slut, eller skærmen har startet et nyt rum. Tjek koden på storskærmen." action="Prøv en anden kode" onAction=${actions.leave} />`;
  } else if (local.removed) {
    special = html`<${Notice} icon="👋" title="Du er ikke længere med i spillet" text="Værten har taget dig ud af spillet. Vil du med igen, kan du komme ind på ny." action="Kom ind igen" onAction=${actions.rejoin} action2="Prøv en anden kode" onAction2=${actions.leave} />`;
  } else if (!state) {
    special = html`<${Notice} icon="📺" busy title="Venter på skærmen …" text="Storskærmen gør klar. Det tager kun et øjeblik." />`;
  }

  const mePub = state ? state.players.find((p) => p.pid === me.pid) || null : null;
  const ph = state ? state.phase : '';
  const isHost = !!me.hostKey && !solo;

  // --- bordkortet ------------------------------------------------------------
  let score = mePub ? mePub.score : null;
  let rank = mePub && !solo && ph !== 'lobby' && ph !== 'intro' ? mePub.rank : null;
  if (state && ph === 'reveal' && state.reveal && !lookDone) {
    // Afslør ikke den nye stilling, før storskærmen har spillet afsløringen.
    const r = state.reveal.results[me.pid];
    if (r && mePub) {
      score = mePub.score - r.pts;
      rank = solo ? null : r.rank + r.move;
    }
  }
  // Ingen har scoret endnu: en delt placering uden point er ikke en placering – skjul chippen.
  if (rank && state) {
    const before = (p) => p.score - (ph === 'reveal' && !lookDone && state.reveal && state.reveal.results[p.pid] ? state.reveal.results[p.pid].pts || 0 : 0);
    if (!state.players.some((p) => before(p) > 0)) rank = null;
  }
  const joker = state && (ph === 'ask' || ph === 'reveal' || ph === 'round') && state.round && !state.round.final && jokerOn(state, me, local);
  const cardPlayer = mePub || { name: me.name, avatar: me.avatar, color: 'gold' };
  const n = state ? state.players.length : 0;

  // --- scenen -----------------------------------------------------------------
  let screen = special;
  let sceneKey = 'special';
  if (!screen) {
    const p = { state, me, mePub, local, actions, ctx, solo, demo: local.demo };
    sceneKey = ph + ':' + state.step;
    switch (ph) {
      case 'lobby':
        screen = html`<${LobbyScreen} ...${p} />`;
        sceneKey = 'lobby:' + state.game;
        break;
      case 'intro':
        screen = html`<${IntroScreen} ...${p} />`;
        break;
      case 'vote':
        screen = state.vote ? html`<${VoteScreen} ...${p} />` : null;
        sceneKey += state.vote && state.vote.winner ? ':w' : '';
        break;
      case 'round':
        screen = state.round ? html`<${RoundScreen} ...${p} />` : null;
        break;
      case 'ask':
        screen = state.ask ? html`<${AskScreen} ...${p} />` : null;
        break;
      case 'reveal':
        if (!state.reveal) break;
        if (lookDone) screen = html`<${MineScreen} ...${p} />`;
        else screen = html`<${LookUpScreen} ...${p} />`;
        sceneKey += lookDone ? ':mine' : ':look';
        break;
      case 'scores':
        screen = html`<${ScoresScreen} ...${p} />`;
        break;
      case 'wager':
        screen = state.wager ? html`<${WagerScreen} ...${p} />` : null;
        break;
      case 'awards':
        screen = html`<${AwardsScreen} ...${p} />`;
        sceneKey += ':' + state.awardNo;
        break;
      case 'podium':
        screen = html`<${PodiumScreen} ...${p} />`;
        break;
      case 'pause':
        screen = html`<${PauseScreen} ...${p} />`;
        break;
      default:
        screen = null;
    }
    if (!screen) screen = html`<${Notice} icon="🕛" busy title="Et øjeblik …" />`;
  }

  // --- bunden -------------------------------------------------------------------
  const showReact = !special && !solo && FUN[ph] && !(ph === 'reveal' && false);
  let soloNext = null;
  if (solo && !special && state) {
    const label = ph === 'reveal' ? (state.round && state.round.final ? 'Se resultatet' : 'Videre') : ph === 'intro' ? 'Kom i gang' : ph === 'round' ? 'Første spørgsmål' : ph === 'scores' ? 'Videre' : '';
    if (label) soloNext = html`<div class="ph-next"><${Button} variant="gold" size="lg" block icon="▶" onClick=${() => actions.next()}>${label}<//></div>`;
  }

  const mainRef = useRef(null);
  const room = useFit(mainRef, sceneKey);

  return html`<div class=${cx('ph', 'ph--' + (ph || 'none'), solo && 'is-solo', isHost && 'is-host', ph === 'reveal' && lookDone && 'is-mine', room && 'is-low', room === 'tiny' && 'is-tiny')} style=${catStyle(sceneCat(state))}>
    <${Banner} status=${local.status} />
    ${special && !state ? null : html`<${TableCard} player=${cardPlayer} score=${score} rank=${rank} of=${rank ? n : 0} tag=${joker ? '×2' : ''} />`}
    <main class="ph-main" key=${sceneKey} ref=${mainRef}>${screen}</main>
    ${showReact ? html`<${Reactions} onSend=${(e) => actions.fx('emoji', e)} />` : null}
    ${soloNext}
    ${isHost && state && !special ? html`<${HostBar} state=${state} onControl=${actions.control} compact=${ph === 'ask' || ph === 'wager'} />` : null}
  </div>`;
}
