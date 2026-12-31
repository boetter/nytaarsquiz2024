// ============================================================================
// STORSKÆRMENS DRIVLAG: motor + (net) + ur + hændelser — ét fælles "runtime"-objekt,
// som visningerne tegner ud fra. Tre slags:
//   live   rigtigt rum over nettet (createHostLink), snapshot i localStorage
//   local  "Spil uden mobiler": samme motor, intet net (kode LOKAL, oplæser-tilstand)
//   demo   simuleret spil (dev/sim.js) — se demo.js
//
// rt = { kind, engine, now, code, hostKey, online, joinUrl, remoteUrl, displayUrl,
//        command(cmd, arg), onEvents(fn), onStatus(fn), status, onPaused(fn), paused,
//        start(), stop(), finish(), newRoom() }
// ============================================================================

import { createEngine } from '../game/engine.js';
import { MECHANICS } from '../mechanics/index.js';
import { QUESTIONS, BANK_ID } from '../game/bank.js';
import { CATEGORIES } from '../../data/categories.js';
import { STORE, TIMING, LENGTHS, liveMark } from '../game/protocol.js';
import { api, clock, createHostLink } from '../net/api.js';
import { getJSON, setJSON, remove } from '../lib/storage.js';

export const SAVE_MAX_AGE = 6 * 60 * 60 * 1000;
/** Et spil på pause (og et spil med alle spørgsmål) kan hentes frem så længe efter. */
export const PAUSE_MAX_AGE = 90 * 24 * 60 * 60 * 1000;
const PARKED_MAX = 5;
const LOOP_MS = 100;
const SAVE_THROTTLE = 3000;

// Står showet stille længe (en lobby, der venter på gæsterne; en fane, der blev glemt efter festen),
// hentes der sjældnere: en glemt storskærm må ikke æde gratisplanens kald. "Liv" er alt fra en ny
// spiller eller en ny fase til en tast på storskærmen — og en mobil, der giver lyd fra sig (en
// vågen mobil melder sig hvert 20. sekund og straks, når den vækkes), så tempoet er oppe igen,
// før nogen når at trykke på fjernbetjeningen.
export const IDLE_SLOW = 5 * 60 * 1000;         // derefter hvert 4. sekund
export const IDLE_SLOWER = 30 * 60 * 1000;      // derefter hvert 8. sekund
export const IDLE_FORGOTTEN = 12 * 3600 * 1000; // derefter én gang i minuttet

/**
 * Hvor tit storskærmen henter mobilernes inbox (spar på kaldene — gratisplanen).
 * idleMs = tid siden der sidst var liv (se ovenfor).
 * Faser med nedtælling (afstemning, spørgsmål, indsats) kører altid i fuldt tempo.
 */
export function pollInterval(phase, idleMs) {
  let ms;
  switch (phase) {
    case 'lobby':
      ms = 1200;
      break;
    case 'vote':
    case 'round':
    case 'wager':
      return 900;
    case 'ask':
      return 800;
    case 'intro':
      ms = 1500;
      break;
    default:
      ms = 2500; // reveal, scores, awards, podium
  }
  if (idleMs > IDLE_FORGOTTEN) return 60000;
  if (idleMs > IDLE_SLOWER) return 8000;
  if (idleMs > IDLE_SLOW) return 4000;
  return ms;
}

/** Adresserne til QR-koderne og teksten under dem. */
export function urlsFor(code, hostKey) {
  const origin = typeof location !== 'undefined' && /^https?:/.test(location.origin) ? location.origin : 'http://localhost';
  const host = origin.replace(/^https?:\/\//, '');
  return {
    joinUrl: `${origin}/spil?k=${encodeURIComponent(code)}`,
    remoteUrl: `${origin}/spil?k=${encodeURIComponent(code)}&h=${encodeURIComponent(hostKey || '')}`,
    displayUrl: `${host}/spil`,
  };
}

/** Er spillet i gang (så der er point at miste)? */
export function inProgress(phase) {
  return !!phase && ['lobby', 'awards', 'podium'].indexOf(phase) === -1;
}

/** Et spil, nogen har tænkt sig at vende tilbage til: sat på pause, eller et med alle spørgsmål. */
export function isKeeper(s) {
  const len = LENGTHS[s.snap.settings && s.snap.settings.length];
  return inProgress(s.snap.phase) && (s.snap.phase === 'pause' || !!(len && len.all));
}

function valid(s) {
  if (!s || typeof s !== 'object' || typeof s.code !== 'string' || !s.snap || typeof s.at !== 'number') return false;
  return Date.now() - s.at <= (isKeeper(s) ? PAUSE_MAX_AGE : SAVE_MAX_AGE);
}

/** Gemt spil (STORE.HOST), hvis det er friskt nok. */
export function readSaved() {
  const s = getJSON(STORE.HOST, null);
  return valid(s) ? s : null;
}

/** Spil på pause, som er lagt til side for et andet (nyeste først). */
export function readParked() {
  const list = getJSON(STORE.PARKED, []);
  return Array.isArray(list) ? list.filter(valid) : [];
}

const sameSave = (a, b) => a.code === b.code && a.at === b.at;

/** Fjern et gemt spil for altid. */
export function forgetSaved(sv) {
  const cur = getJSON(STORE.HOST, null);
  if (cur && sameSave(cur, sv)) remove(STORE.HOST);
  setJSON(STORE.PARKED, readParked().filter((x) => !sameSave(x, sv)));
}

/** Gør plads til et andet spil: et spil på pause lægges til side, alt andet glemmes. */
export function shelveSaved() {
  const cur = readSaved();
  if (cur && isKeeper(cur)) setJSON(STORE.PARKED, [cur].concat(readParked().filter((x) => !sameSave(x, cur))).slice(0, PARKED_MAX));
  remove(STORE.HOST);
}

/** Hent et gemt spil frem, så det er det aktuelle. */
export function takeSaved(sv) {
  const cur = readSaved();
  if (!cur || !sameSave(cur, sv)) {
    shelveSaved();
    setJSON(STORE.HOST, sv);
  }
  setJSON(STORE.PARKED, readParked().filter((x) => !sameSave(x, sv)));
}

export function clearSaved() {
  remove(STORE.HOST);
}

/** Fælles kerne: lyttere, løkke, kommandoer. */
export function createBase(o) {
  const evFns = new Set();
  const stFns = new Set();
  const pFns = new Set();
  let timer = null;
  const rt = {
    kind: o.kind,
    engine: o.engine,
    now: o.now,
    code: o.code,
    hostKey: o.hostKey,
    online: !!o.online,
    status: 'ok',
    paused: false,
    joinUrl: o.joinUrl || '',
    remoteUrl: o.remoteUrl || '',
    displayUrl: o.displayUrl || '',
    command(cmd, arg) {
      if (rt.paused) return;
      rt.engine.command(cmd, arg);
    },
    onEvents(fn) {
      evFns.add(fn);
      return () => evFns.delete(fn);
    },
    onStatus(fn) {
      stFns.add(fn);
      return () => stFns.delete(fn);
    },
    onPaused(fn) {
      pFns.add(fn);
      return () => pFns.delete(fn);
    },
    setStatus(s) {
      if (s === rt.status) return;
      rt.status = s;
      stFns.forEach((fn) => fn(s));
    },
    setPaused(b) {
      rt.paused = !!b;
      pFns.forEach((fn) => fn(rt.paused));
    },
    /** Hændelser fra motoren → lyttere (lyd og effekter). */
    pump() {
      const evs = rt.engine.drain();
      if (evs.length) evFns.forEach((fn) => fn(evs));
    },
    startLoop(each) {
      if (timer) return;
      timer = setInterval(() => {
        if (rt.paused) return;
        try {
          each();
        } catch (e) {
          if (typeof console !== 'undefined') console.error(e);
        }
        rt.pump();
      }, LOOP_MS);
    },
    stopLoop() {
      clearInterval(timer);
      timer = null;
    },
    start() {},
    stop() {
      rt.stopLoop();
    },
    finish() {},
    newRoom() {},
  };
  return rt;
}

/**
 * Rigtigt spil (eller lokalt uden net).
 * @param {{ code:string, hostKey:string, snap?:Object, local?:boolean, paused?:boolean }} o  paused: åbn det gemte spil på pause
 */
export function createLiveRuntime(o) {
  const local = !!o.local;
  const now = local ? () => Date.now() : () => clock.now();
  const used = getJSON(STORE.USED, []);
  const engine = createEngine({
    mechanics: MECHANICS,
    questions: QUESTIONS,
    categories: CATEGORIES,
    bankId: BANK_ID,
    now,
    mode: 'fest',
    code: o.code,
    hostKey: o.hostKey,
    used: Array.isArray(used) ? used : [],
    restore: o.snap || undefined,
    pauseOnRestore: !!o.paused,
  });
  const urls = urlsFor(o.code, o.hostKey);
  const rt = createBase({ kind: local ? 'local' : 'live', engine, now, code: o.code, hostKey: o.hostKey, online: !local, ...urls });

  let link = null;
  let unsub = null;
  let lastPhase = '';
  let lastStep = -1;
  let lastSave = 0;
  let saveTimer = null;
  let kickedStep = -1;
  let pollAfter = null;
  let pollStep = -1;
  let channel = null;
  const tabId = Math.random().toString(36).slice(2);
  let liveAt = Date.now(); // sidst, der skete noget (se pollInterval)
  let liveSeen = '';

  /** Der skete noget: fuldt tempo igen — og hent straks, hvis vi var faldet i staver. */
  function touch() {
    const wasIdle = Date.now() - liveAt > IDLE_SLOW;
    liveAt = Date.now();
    if (wasIdle && link) link.kick();
  }

  function save() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (rt.paused) return;
    lastSave = Date.now();
    // false = lageret er fuldt eller slået fra (privat vindue): så må siden ikke lukkes.
    rt.saved = setJSON(STORE.HOST, { code: o.code, hostKey: o.hostKey, local, snap: engine.snapshot(), at: Date.now() });
    setJSON(STORE.USED, engine.usedIds());
  }

  function onChange() {
    const p = engine.public();
    if (link) link.publish(p);
    const mark = liveMark(p);
    if (mark !== liveSeen) {
      liveSeen = mark;
      touch();
    }
    if (p.phase !== lastPhase || p.step !== lastStep) {
      lastPhase = p.phase;
      lastStep = p.step;
      save();
    } else if (!saveTimer) {
      saveTimer = setTimeout(save, Math.max(0, SAVE_THROTTLE - (Date.now() - lastSave)));
    }
  }

  function each() {
    engine.tick();
    if (!link) return;
    const p = engine.public();
    if (p.phase === 'ask' && p.ask) {
      if (pollStep !== p.step) {
        pollStep = p.step;
        pollAfter = engine.view().pollAfter;
      }
      if (pollAfter && kickedStep !== p.step && now() >= pollAfter + 30) {
        kickedStep = p.step;
        link.kick();
      }
    }
  }

  function claim() {
    if (!channel) return;
    try {
      channel.postMessage({ t: 'claim', code: o.code, id: tabId });
    } catch (e) {
      /* ignorér */
    }
  }

  rt.start = () => {
    unsub = engine.subscribe(onChange);
    if (!local) {
      link = createHostLink({
        code: o.code,
        hostKey: o.hostKey,
        onPlayers: (changed, gone, meta) => {
          // Et ændret spillerdokument = en mobil er vågen (svar, hjerteslag): det er liv.
          for (const pid in changed) {
            touch();
            break;
          }
          engine.sync(changed, { gone, polledAt: meta.sentAt });
        },
        interval: () => pollInterval(engine.public().phase, Date.now() - liveAt),
        onStatus: (s) => rt.setStatus(s),
        // Et genoptaget show skal skrive en NYERE version end den, serveren har fra før
        // genindlæsningen. Tiden er altid større end den gamle tæller (og end en tidligere genoptagelse).
        v: o.snap ? Date.now() : 0,
      });
      link.publish(engine.public());
    }
    // To faner med samme rum: den nyeste vinder, den gamle holder pause og siger det.
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel('nq26.tv');
        channel.onmessage = (e) => {
          const m = e && e.data;
          if (m && m.t === 'claim' && m.code === o.code && m.id !== tabId && !rt.paused) {
            rt.setPaused(true);
            if (link) link.stop();
            link = null;
          }
        };
        claim();
      } catch (e) {
        channel = null;
      }
    }
    if (typeof window !== 'undefined' && window.addEventListener) {
      ['keydown', 'pointerdown', 'pointermove'].forEach((ev) => window.addEventListener(ev, touch, { passive: true }));
    }
    save();
    rt.startLoop(each);
  };

  rt.stop = () => {
    rt.stopLoop();
    if (typeof window !== 'undefined' && window.removeEventListener) {
      ['keydown', 'pointerdown', 'pointermove'].forEach((ev) => window.removeEventListener(ev, touch));
    }
    if (unsub) unsub();
    unsub = null;
    if (link) link.stop();
    link = null;
    clearTimeout(saveTimer);
    if (channel) channel.close();
    channel = null;
  };

  rt.finish = () => {
    rt.stop();
    clearSaved();
    location.href = './';
  };

  rt.newRoom = () => {
    rt.stop();
    clearSaved();
    location.reload();
  };

  rt.takeBack = () => location.reload();

  /** Serveren har ryddet rummet væk: åbn det igen med samme kode, og hent spillet frem. */
  rt.reopen = () => {
    const again = () => location.reload();
    api.reopenRoom(o.code, o.hostKey).then(again, again);
  };

  rt.restored = !!o.snap;
  rt.local = local;
  rt.TIMING = TIMING;
  return rt;
}
