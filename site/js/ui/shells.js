// ============================================================================
// SKALLERNE — de fælles rammer om ethvert spørgsmål på mobil og TV.
//   PhoneAsk   mobilen under et spørgsmål (svarformens Input)
//   PhoneMine  mobilen efter afsløringen ("sådan gik det")
//   TvAsk      storskærmen under et spørgsmål (svarformens Stage + ur + bordkort)
//   TvReveal   storskærmen ved afsløringen (svarformens Reveal + faktakort)
//
// Skallerne fylder deres beholder (100 % × 100 %). TV-skallerne er designet til
// lærredet 96 × 54 rem (læg dem i .k-stage16x9 under html.is-tv); mobilskallerne
// til en .k-phone-root under html.is-phone. Giv skallen key=${q.id} (eller step),
// så den nulstilles mellem spørgsmål.
//
// `round` = { cat, qNo, qOf, final }.  `now` = ur-funktion → ms (fx clock.now).
// `ctx`   = MechanicCtx (se mechanics/contract.js); lav den med makeCtx().
// ============================================================================

import { html, useState, useEffect, useLayoutEffect, useRef, useMemo } from '../vendor/preact-htm.js';
import { getMechanic } from '../mechanics/index.js';
import { useNow } from '../lib/hooks.js';
import { cx, clamp, buzz as realBuzz } from '../lib/util.js';
import { pickSeeded } from '../lib/rng.js';
import {
  Button, Paper, CategoryBadge, MechanicBadge, PlayerRow, Clock, TimeBar, FitText,
  Stamp, Points, FactCard, ConfettiBits, Countdown321, catStyle, categoryOf, Serpentine,
} from './kit.js';

const noop = () => {};

// Mobil: rammens højde i rem, hvorunder spørgsmålsskærmen strammes (lav) hhv. strammes mest muligt (meget lav)
const ROOM_SHORT_REM = 35;
const ROOM_TINY_REM = 29.5;

/** Fyrværkeri-API, der ikke gør noget (samme form som fx/fireworks.js' createSky()). */
export const NOOP_FX = Object.freeze({
  rocket: noop, burst: noop, confetti: noop, rain: noop, emoji: noop,
  show: noop, clear: noop, resize: noop, destroy: noop,
});

/**
 * Lav en komplet MechanicCtx med fornuftige standarder.
 * @param {Partial<import('../mechanics/contract.js').MechanicCtx>} [partial]
 * @returns {import('../mechanics/contract.js').MechanicCtx}
 */
export function makeCtx(partial = {}) {
  const rm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  return {
    surface: partial.surface || 'phone',
    sfx: partial.sfx || noop,
    fx: partial.fx || NOOP_FX,
    reducedMotion: partial.reducedMotion != null ? partial.reducedMotion : rm,
    buzz: partial.buzz || realBuzz,
  };
}

/** Svartid i ms: q.secs › mekanikkens secondsFor(q) › seconds. */
export function askMs(q, m = getMechanic(q.type)) {
  return 1000 * (q.secs || (typeof m.secondsFor === 'function' ? m.secondsFor(q) : m.seconds));
}

/** Afsløringens længde i ms: mekanikkens revealMsFor(q) › revealMs. */
export function revealMsOf(q, m = getMechanic(q.type)) {
  return typeof m.revealMsFor === 'function' ? m.revealMsFor(q) : m.revealMs;
}

const LOCKED_LINES = [
  'Svaret er låst. Nu er der kun håbet tilbage.',
  'Låst og forseglet. Kig op på skærmen.',
  'Så er den i kassen. Øjnene op på skærmen!',
  'Ingen fortrydelsesret. Kig op på skærmen.',
  'Svaret er låst – kig op på skærmen.',
  'Sendt afsted. Krydser fingre for dig.',
];
const LATE_LINES = [
  'Uret var hurtigere end dig. Kig op på skærmen.',
  'Klokken faldt i slag! Kig op på skærmen.',
  'For sent – men du kan stadig nå at grine med.',
];

function roundLabel(round, long) {
  if (!round) return '';
  if (round.final) return 'Midnatsfinalen';
  if (!round.qNo) return '';
  return long ? `Spørgsmål ${round.qNo} af ${round.qOf}` : `${round.qNo}/${round.qOf}`;
}

// ============================================================================
// PhoneAsk
// ============================================================================
/**
 * Mobilen under et spørgsmål. Holder selv kladden og kalder `onLock` PRÆCIS én gang:
 * ved "Lås svar", når en autoLock-svarform melder onSubmit, eller når tiden går
 * (med kladden, eller `onLock(null, null)` uden kladde).
 *
 * @param {Object} p
 * @param {Object} p.q                    spørgsmålet
 * @param {string} p.seed                 spillets frø (svarformen blander med seed + ':' + q.id)
 * @param {number} p.startsAt             ms: uret starter (før: "Gør dig klar")
 * @param {number} p.endsAt               ms: tiden er gået
 * @param {() => number} p.now            ur-funktion
 * @param {{cat:string,qNo:number,qOf:number,final?:boolean}} [p.round]
 * @param {boolean} [p.joker]             jokeren er sat på runden (vises som ×2)
 * @param {*} [p.lockedValue]             spilleren har allerede svaret (fx efter genindlæsning) → vis låst
 * @param {(value:*, tMs:number|null) => void} p.onLock   tMs = ms fra startsAt til låsning
 * @param {import('../mechanics/contract.js').MechanicCtx} [p.ctx]
 */
export function PhoneAsk({ q, seed, startsAt, endsAt, now, round, joker, lockedValue, onLock, ctx }) {
  const m = getMechanic(q.type);
  const c = useMemo(() => ctx || makeCtx({ surface: 'phone' }), [ctx]);
  const t = useNow(250, now);
  const pre = lockedValue !== undefined && lockedValue !== null;
  const [draft, setDraft] = useState(pre ? lockedValue : null);
  const [locked, setLocked] = useState(pre);
  const [late, setLate] = useState(false);
  const sent = useRef(pre);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const lockRef = useRef(onLock);
  lockRef.current = onLock;

  const phase = t < startsAt ? 'ready' : t < endsAt ? 'ask' : 'over';
  const total = endsAt - startsAt;

  // Hvor høj er rammen? På en lille telefon med browserens bjælker fremme – eller på værtens
  // mobil med fjernbetjeningen nederst – er der under 35 rem. Så strammes luft, låseknap og
  // spørgsmålsfelt (CSS: .k-pa.is-short / .is-tiny), så svarformen får pladsen.
  const rootRef = useRef(null);
  const [room, setRoom] = useState('');
  const isReady = phase === 'ready' && !locked;
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return undefined;
    const measure = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const h = el.clientHeight / rem;
      // Liggende mobil har sit eget layout i to kolonner
      const landscape = typeof window.matchMedia === 'function' && window.matchMedia('(orientation: landscape) and (max-height: 520px)').matches;
      if (h > 0) setRoom(landscape ? '' : h < ROOM_TINY_REM ? 'tiny' : h < ROOM_SHORT_REM ? 'short' : '');
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isReady]);

  // Svaret kom udefra (fx genindlæsning): vis det låst og send ikke igen.
  useEffect(() => {
    if (lockedValue !== undefined && lockedValue !== null && !sent.current) {
      sent.current = true;
      setDraft(lockedValue);
      setLocked(true);
    }
  }, [lockedValue]);

  const doLock = (value, timeout) => {
    if (sent.current) return;
    sent.current = true;
    setLocked(true);
    const has = value !== null && value !== undefined;
    const tMs = has ? (timeout ? total : clamp(Math.round(now() - startsAt), 0, total)) : null;
    if (!has) setLate(true);
    if (has && !timeout) {
      c.sfx('lock');
      c.buzz([12, 40, 18]);
    }
    if (lockRef.current) lockRef.current(has ? value : null, tMs);
  };

  useEffect(() => {
    if (phase === 'over' && !sent.current) doLock(draftRef.current, true);
  }, [phase]);

  const onChange = (v) => {
    if (sent.current) return;
    setDraft(v);
  };
  const onSubmit = (v) => {
    if (sent.current) return;
    setDraft(v);
    doLock(v, false);
  };

  const catObj = categoryOf(round && round.cat ? round.cat : q.cat);
  const line = pickSeeded(late ? LATE_LINES : LOCKED_LINES, seed + ':' + q.id + ':lock');
  const longQ = Array.from(q.q).length > 105;

  if (isReady) {
    const secs = Math.max(1, Math.ceil((startsAt - t) / 1000));
    return html`<div class="k-pa k-pa--ready" style=${catStyle(catObj)}>
      <${ConfettiBits} seed=${q.id} count=${12} zone="corners" class="k-bits--below-top" />
      <div class="k-pa-top">
        <${CategoryBadge} cat=${catObj} size="sm" />
        <span class="k-pa-qno">${roundLabel(round, true)}</span>
        ${joker ? html`<span class="k-pa-joker">Joker ×2</span>` : null}
      </div>
      <div class="k-pa-ready">
        <span class="k-pa-ready-kicker">Gør dig klar</span>
        <div class="k-pa-ready-disc"><span aria-hidden="true">${m.icon}</span></div>
        <h2 class="k-pa-ready-name">${m.name}</h2>
        <p class="k-pa-ready-verb">${m.verb}</p>
        <div class="k-pa-ready-count" key=${secs}>${secs}</div>
      </div>
    </div>`;
  }

  return html`<div ref=${rootRef} class=${cx('k-pa', locked && 'is-locked', `k-pa--${q.type}`, room && 'is-short', room === 'tiny' && 'is-tiny')} style=${catStyle(catObj)}>
    <div class="k-pa-head">
      <div class="k-pa-top">
        <${CategoryBadge} cat=${catObj} size="sm" />
        <span class="k-pa-qno">${roundLabel(round, false)}</span>
        ${joker ? html`<span class="k-pa-joker">Joker ×2</span>` : null}
      </div>
      <${TimeBar} startsAt=${startsAt} endsAt=${endsAt} now=${now} />
      <${FitText} as="h2" max=${room === 'tiny' ? 1.4 : 1.7} min=${room ? 1.1 : 1.25} class=${cx('k-pa-q', longQ && 'is-long')}>${q.q}<//>
    </div>
    <div class="k-pa-input">
      <${m.Input} q=${q} seed=${seed} value=${draft} onChange=${onChange} onSubmit=${onSubmit}
        locked=${locked || phase === 'over'} timeLeft=${Math.max(0, endsAt - t)} ctx=${c} />
    </div>
    ${locked
      ? html`<div class=${cx('k-pa-locked', late && 'is-late')} role="status">
          <span class="k-pa-locked-icon" aria-hidden="true">${late ? '⏰' : '🔒'}</span>
          <span class="k-pa-locked-text">${line}</span>
        </div>`
      : m.autoLock === false
        ? html`<div class="k-pa-foot">
            <${Button} variant="gold" size="lg" block icon="🔒" disabled=${draft === null || draft === undefined}
              onClick=${() => doLock(draftRef.current, false)}>${m.lockLabel || 'Lås svar'}<//>
          </div>`
        : null}
  </div>`;
}

// ============================================================================
// PhoneMine
// ============================================================================
const MINE_LINES = {
  right: ['Klokkerent!', 'Sådan skal det gøres.', 'Du er i topform i aften.', 'Pletskud!'],
  close: ['Tæt på! Det giver point alligevel.', 'Næsten! Ikke helt, men næsten.', 'Så tæt på. Det tæller også.'],
  far: ['Tæt på. Altså … ikke rigtig tæt.', 'Lidt point er også point.', 'I det mindste i den rigtige retning.'],
  wrong: ['Av. Den sad ikke.', 'Godt gættet. Forkert, men godt gættet.', 'Næste spørgsmål er dit.', 'Den gik lige forbi.'],
  none: ['Uret var hurtigere end dig.', 'Ingen svar, ingen point. Næste gang!'],
};

/**
 * Mobilen efter afsløringen: stempel, point, dit svar vs. facit og faktateksten.
 * @param {Object} p
 * @param {Object} p.q
 * @param {string} p.seed
 * @param {*} p.value                  spillerens svar (null = intet svar)
 * @param {import('../game/protocol.js').PlayerResult|{acc:number,correct:boolean,label:string,pts?:number,bonus?:number,joker?:boolean,streak?:number}} p.result
 * @param {{cat:string,qNo:number,qOf:number,final?:boolean}} [p.round]
 * @param {import('../mechanics/contract.js').MechanicCtx} [p.ctx]
 */
export function PhoneMine({ q, seed, value, result, round, ctx }) {
  const m = getMechanic(q.type);
  const c = useMemo(() => ctx || makeCtx({ surface: 'phone' }), [ctx]);
  const r = result || { acc: 0, correct: false, label: 'Intet svar', pts: 0 };
  const none = value === null || value === undefined;
  const kind = none ? 'none' : r.correct ? 'right' : r.acc > 0 ? 'close' : 'wrong';
  const stamp = { right: ['RIGTIGT', 'ok'], close: ['TÆT PÅ!', 'gold'], wrong: ['FORKERT', 'bad'], none: ['INTET SVAR', 'mist'] }[kind];
  const line = pickSeeded(MINE_LINES[kind === 'close' && r.acc < 0.5 ? 'far' : kind], seed + ':' + q.id + ':mine');
  const catObj = categoryOf(round && round.cat ? round.cat : q.cat);

  useEffect(() => {
    if (kind === 'right') c.buzz([20, 60, 30]);
    else if (kind === 'wrong') c.buzz(60);
  }, []);

  return html`<div class=${cx('k-pm', `is-${kind}`)} style=${catStyle(catObj)}>
    ${kind === 'right' ? html`<${ConfettiBits} seed=${q.id + 'm'} count=${14} zone="corners" class="k-bits--below-top" />` : null}
    <div class="k-pa-top">
      <${CategoryBadge} cat=${catObj} size="sm" />
      <span class="k-pa-qno">${roundLabel(round, false)}</span>
    </div>
    <div class="k-pm-verdict">
      <${Stamp} tone=${stamp[1]} size="xl" tilt=${-7} class=${stamp[0].length > 8 ? 'is-long' : ''}>${stamp[0]}<//>
      <p class="k-pm-line">${line}</p>
      <${Points} value=${r.pts || 0} delay=${350} joker=${r.joker} streak=${r.streak} bonus=${r.bonus} size="lg" />
    </div>
    <div class="k-pm-answer">
      ${m.Mine
        ? html`<${m.Mine} q=${q} seed=${seed} value=${value} result=${r} ctx=${c} />`
        : html`<div class="k-pm-generic">
            <div class=${cx('k-pm-row', kind === 'right' ? 'is-ok' : 'is-bad')}>
              <span class="k-pm-row-label">Dit svar</span>
              <span class="k-pm-row-val">${none ? '—' : r.label}</span>
            </div>
            ${kind !== 'right' ? html`<div class=${cx('k-pm-row is-facit', m.answerText(q).length > 60 && 'is-long')}>
              <span class="k-pm-row-label">Facit</span>
              <span class="k-pm-row-val">${m.answerText(q)}</span>
            </div>` : null}
          </div>`}
    </div>
    ${q.fact ? html`<div class="k-pm-fact">
      <span class="k-pm-fact-title">Vidste du?</span>
      <${FitText} as="p" max=${1.02} min=${0.78} class="k-pm-fact-text">${q.fact}<//>
    </div>` : null}
  </div>`;
}

// ============================================================================
// TV
// ============================================================================
function TvTop({ q, m, round, catObj, verb = true }) {
  return html`<div class="k-tv-top">
    <${CategoryBadge} cat=${catObj} size="lg" />
    <span class="k-tv-qno">${roundLabel(round, true)}</span>
    <${MechanicBadge} mechanic=${m} verb=${verb} size="lg" />
  </div>`;
}

/**
 * Storskærmen under et spørgsmål: splash + 3-2-1 før startsAt, derefter topstribe,
 * spørgsmål, urskive, svarformens Stage og bordkortene, der hopper, når en spiller har svaret.
 *
 * @param {Object} p
 * @param {Object} p.q
 * @param {string} p.seed
 * @param {number} p.startsAt
 * @param {number} p.endsAt
 * @param {() => number} p.now
 * @param {{cat:string,qNo:number,qOf:number,final?:boolean}} [p.round]
 * @param {Array<{pid:string,name:string,avatar:string,color:string,away?:boolean}>} [p.players]
 * @param {Array<string>|Set<string>|Object<string,boolean>} [p.answered]   pid'er, der har svaret
 * @param {string} [p.leader]   pid på føreren (krone på bordkortet)
 * @param {import('../mechanics/contract.js').MechanicCtx} [p.ctx]
 */
export function TvAsk({ q, seed, startsAt, endsAt, now, round, players = [], answered, leader, ctx }) {
  const m = getMechanic(q.type);
  const c = useMemo(() => ctx || makeCtx({ surface: 'tv' }), [ctx]);
  const t = useNow(250, now);
  const catObj = categoryOf(round && round.cat ? round.cat : q.cat);
  const splash = t < startsAt;

  if (splash) {
    return html`<div class="k-tv k-tv--splash" style=${catStyle(catObj)}>
      <${ConfettiBits} seed=${q.id + 'splash'} count=${26} zone="edges" scale=${2} class="k-bits--below-top" />
      <div class="k-tv-top k-tv-top--center">
        <${CategoryBadge} cat=${catObj} size="lg" />
        <span class="k-tv-qno">${roundLabel(round, true)}</span>
      </div>
      <div class="k-splash">
        <div class="k-splash-disc"><span aria-hidden="true">${m.icon}</span></div>
        <${FitText} as="h2" max=${7} min=${4.2} class="k-splash-name">${m.name}<//>
        <div class="k-splash-text">
          <p class="k-splash-verb">${m.verb}</p>
          <div class="k-splash-serp"><${Serpentine} seed=${q.id} color=${catObj ? catObj.color : 'gold'} /></div>
        </div>
        <${Countdown321} to=${startsAt} now=${now} class="k-splash-321" />
      </div>
    </div>`;
  }

  return html`<div class="k-tv k-tv--ask" style=${catStyle(catObj)}>
    <${TvTop} q=${q} m=${m} round=${round} catObj=${catObj} />
    <${Clock} startsAt=${startsAt} endsAt=${endsAt} now=${now} class="k-tv-clock" />
    <${FitText} as="h1" max=${5} min=${3.3} class=${cx('k-tv-q', Array.from(q.q).length > 110 && 'is-long')}>${q.q}<//>
    <div class="k-tv-stage">
      <${m.Stage} q=${q} seed=${seed} timeLeft=${Math.max(0, endsAt - t)} playerCount=${players.length} ctx=${c} />
    </div>
    <div class="k-tv-players">
      <${PlayerRow} players=${players} answered=${answered} leader=${leader} />
    </div>
  </div>`;
}

/**
 * Storskærmen ved afsløringen: spørgsmålet i mindre skrift, svarformens Reveal i midterfeltet,
 * og når `showFact` bliver true, glider faktakortet ind (Reveal skaleres ned — layoutet røres ikke).
 *
 * @param {Object} p
 * @param {Object} p.q
 * @param {string} p.seed
 * @param {import('../mechanics/contract.js').RevealEntry[]} p.entries   alle spillere (value null = intet svar)
 * @param {{cat:string,qNo:number,qOf:number,final?:boolean}} [p.round]
 * @param {boolean} [p.showFact]
 * @param {import('../mechanics/contract.js').MechanicCtx} [p.ctx]
 */
export function TvReveal({ q, seed, entries = [], round, showFact, ctx }) {
  const m = getMechanic(q.type);
  const c = useMemo(() => ctx || makeCtx({ surface: 'tv' }), [ctx]);
  const catObj = categoryOf(round && round.cat ? round.cat : q.cat);
  return html`<div class=${cx('k-tv', 'k-tv--reveal', showFact && 'is-fact')} style=${catStyle(catObj)}>
    <${TvTop} q=${q} m=${m} round=${round} catObj=${catObj} verb=${false} />
    <${FitText} as="h1" max=${2.6} min=${1.6} class="k-tv-q k-tv-q--small">${q.q}<//>
    <div class="k-tv-stage k-tv-stage--reveal">
      <div class="k-tv-reveal-scaler">
        <${m.Reveal} q=${q} seed=${seed} entries=${entries} ctx=${c} />
      </div>
    </div>
    <div class="k-tv-fact" aria-hidden=${showFact ? null : 'true'}>
      ${showFact ? html`<${FactCard} class="k-fact--wide" answer=${m.answerText(q)} fact=${q.fact} src=${q.src} own=${q.own} />` : null}
    </div>
  </div>`;
}
