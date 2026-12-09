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
import { STORE, TIMING } from '../game/protocol.js';
import { clock, createHostLink } from '../net/api.js';
import { getJSON, setJSON, remove } from '../lib/storage.js';

export const SAVE_MAX_AGE = 6 * 60 * 60 * 1000;
const LOOP_MS = 100;
const SAVE_THROTTLE = 3000;

/** Hvor tit storskærmen henter mobilernes inbox (spar på kaldene — gratisplanen). */
export function pollInterval(phase) {
  switch (phase) {
    case 'lobby':
      return 1200;
    case 'vote':
    case 'round':
    case 'wager':
      return 900;
    case 'ask':
      return 800;
    case 'intro':
      return 1500;
    default:
      return 2500; // reveal, scores, awards, podium
  }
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

/** Gemt spil (STORE.HOST), hvis det er friskt nok. */
export function readSaved() {
  const s = getJSON(STORE.HOST, null);
  if (!s || typeof s !== 'object' || typeof s.code !== 'string' || !s.snap) return null;
  if (typeof s.at !== 'number' || Date.now() - s.at > SAVE_MAX_AGE) return null;
  return s;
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
 * @param {{ code:string, hostKey:string, snap?:Object, local?:boolean }} o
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

  function save() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (rt.paused) return;
    lastSave = Date.now();
    setJSON(STORE.HOST, { code: o.code, hostKey: o.hostKey, local, snap: engine.snapshot(), at: Date.now() });
    setJSON(STORE.USED, engine.usedIds());
  }

  function onChange() {
    const p = engine.public();
    if (link) link.publish(p);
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
        onPlayers: (changed, gone, meta) => engine.sync(changed, { gone, polledAt: meta.sentAt }),
        interval: () => pollInterval(engine.public().phase),
        onStatus: (s) => rt.setStatus(s),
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
    save();
    rt.startLoop(each);
  };

  rt.stop = () => {
    rt.stopLoop();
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

  rt.restored = !!o.snap;
  rt.local = local;
  rt.TIMING = TIMING;
  return rt;
}
