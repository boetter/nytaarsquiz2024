// ============================================================================
// SOLO-DRIVLAGET (solo.html): den rigtige motor lokalt (mode 'solo') + mobilens
// visningslag. Ét PlayerDoc for spilleren; engine.tick() hvert 100 ms.
// Gemmer: brugte spørgsmål (STORE.USED), rekorder + igangværende spil (STORE.SOLO),
// navn/avatar (STORE.PROFILE). Et afbrudt spil fortsætter efter genindlæsning.
// ============================================================================

import { html, render, useState, useEffect, useRef, useMemo } from '../vendor/preact-htm.js';
import { createEngine } from '../game/engine.js';
import { MECHANICS } from '../mechanics/index.js';
import { QUESTIONS, BANK_ID } from '../game/bank.js';
import { CATEGORIES } from '../../data/categories.js';
import { STORE, LENGTHS } from '../game/protocol.js';
import { getJSON, setJSON } from '../lib/storage.js';
import { sound } from '../fx/sound.js';
import { PhoneGame } from '../phone/game.js';
import { makeCelebrate } from '../phone/celebrate.js';
import { SoloStart, SoloEnd, themeById, recordKey } from './screens.js';

const PID = 'solo';
const RESUME_MAX_AGE = 24 * 3600 * 1000;
const USED_KEEP = 2000;
/** Så længe efter et skærmskift ignoreres "Videre" (ms). */
const NEXT_GUARD_MS = 350;

function loadSolo() {
  const s = getJSON(STORE.SOLO, {});
  return s && typeof s === 'object' ? s : {};
}
function saveSolo(patch) {
  const next = Object.assign({}, loadSolo(), patch);
  setJSON(STORE.SOLO, next);
  return next;
}

/** Statistik for mig ud fra motorens historik. */
export function soloStats(engine, state) {
  const hist = engine.view().history || [];
  const mine = hist.map((h) => ({ round: h.round, final: h.final, r: h.results && h.results[PID] })).filter((x) => x.r);
  const right = mine.filter((x) => x.r.correct).length;
  let soloRound = null;
  if (state && state.round && state.phase === 'scores') {
    const rr = mine.filter((x) => !x.final && x.round === state.round.no);
    soloRound = { right: rr.filter((x) => x.r.correct).length, of: rr.length, pts: rr.reduce((a, x) => a + (x.r.pts || 0), 0) };
  }
  return { right, of: mine.length, soloRound };
}

/** Kør ét solospil. */
function SoloGame({ setup, restore, onDone, celebrate, muted }) {
  const docRef = useRef(null);
  const [, bump] = useState(0);
  const engine = useMemo(() => {
    const t = Date.now();
    const e = createEngine({
      mechanics: MECHANICS,
      questions: QUESTIONS,
      categories: CATEGORIES,
      bankId: BANK_ID,
      now: Date.now,
      mode: 'solo',
      code: 'SOLO',
      used: getJSON(STORE.USED, []) || [],
      restore: restore ? restore.snap : undefined,
    });
    docRef.current = restore && restore.doc ? restore.doc : { pid: PID, name: setup.name, avatar: setup.avatar, joinedAt: t, seenAt: t, in: {} };
    e.sync({ [PID]: docRef.current }, { polledAt: t });
    if (!restore || e.public().phase === 'lobby') {
      const choice = themeById(setup.theme);
      if (choice) e.command('cats', choice.cats);
      e.command('length', setup.length);
      e.command('start');
    }
    return e;
  }, []);

  const sync = () => {
    const t = Date.now();
    docRef.current = Object.assign({}, docRef.current, { seenAt: t });
    engine.sync({ [PID]: docRef.current }, { polledAt: t });
  };

  // Ur + gem ved hvert skifte.
  useEffect(() => {
    let lastKey = '';
    let lastStep = -1;
    const save = () => {
      const st = engine.public();
      const key = st.phase + ':' + st.step;
      if (key === lastKey) return;
      lastKey = key;
      if (st.phase === 'reveal' && st.reveal && st.step !== lastStep) {
        lastStep = st.step;
        const r = st.reveal.results[PID];
        if (r) sound.play(r.correct ? 'ding' : r.acc > 0 ? 'pop' : 'buzz');
      }
      if (st.phase === 'podium') {
        saveSolo({ current: null });
        setJSON(STORE.USED, engine.usedIds().slice(-USED_KEEP));
        onDone(engine);
        return;
      }
      saveSolo({ current: { snap: engine.snapshot(), doc: docRef.current, setup, at: Date.now(), bank: BANK_ID } });
    };
    const off = engine.subscribe(() => {
      save();
      bump((x) => x + 1);
    });
    save();
    const id = setInterval(() => engine.tick(), 100);
    return () => {
      off();
      clearInterval(id);
    };
  }, []);

  const set = (patch) => {
    docRef.current = Object.assign({}, docRef.current, { in: Object.assign({}, docRef.current.in, patch) });
    sync();
    saveSolo({ current: { snap: engine.snapshot(), doc: docRef.current, setup, at: Date.now(), bank: BANK_ID } });
  };

  const actions = {
    answer(value, t, step) {
      const st = engine.public();
      const s = typeof step === 'number' ? step : st.ask && st.ask.step;
      const prev = docRef.current.in.ans;
      if (s == null || (prev && prev.step === s)) return;
      set({ ans: { step: s, value, t: typeof t === 'number' ? Math.round(t) : null } });
    },
    vote(cat) {
      const st = engine.public();
      if (st.vote && !st.vote.winner) set({ vote: { step: st.vote.step, cat } });
    },
    joker(on) {
      const st = engine.public();
      if (st.phase === 'round' && st.round) set({ joker: { round: on ? st.round.no : 0 } });
    },
    wager(amount, step) {
      const st = engine.public();
      const s = typeof step === 'number' ? step : st.wager && st.wager.step;
      if (s != null) set({ wager: { step: s, amount: Math.max(0, Math.round(amount)) } });
    },
    fx() {},
    control() {},
    next() {
      // Ikke lige efter et skærmskift: et dobbelttryk skal ikke springe den næste skærm over.
      if (Date.now() - engine.public().at >= NEXT_GUARD_MS) engine.command('next');
    },
  };

  // Tastatur: Enter / → = "Videre", når der er en Videre-knap.
  useEffect(() => {
    const on = (e) => {
      if (e.key !== 'Enter' && e.key !== 'ArrowRight') return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'BUTTON' || t.tagName === 'TEXTAREA')) return;
      const ph = engine.public().phase;
      if (ph === 'intro' || ph === 'round' || ph === 'reveal' || ph === 'scores') {
        e.preventDefault();
        if (!e.repeat && Date.now() - engine.public().at >= NEXT_GUARD_MS) engine.command('next');
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  const state = engine.public();
  const stats = soloStats(engine, state);
  const me = { pid: PID, name: docRef.current.name, avatar: docRef.current.avatar };
  const local = {
    now: Date.now,
    status: 'ok',
    sent: docRef.current.in,
    solo: true,
    demo: false,
    sfx: muted ? undefined : sfx,
    celebrate,
    soloRound: stats.soloRound,
  };
  return html`<${PhoneGame} state=${state} me=${me} actions=${actions} local=${local} />`;
}

function sfx(name) {
  sound.play(name);
}

function SoloApp() {
  const profile = getJSON(STORE.PROFILE, {}) || {};
  const [solo, setSolo] = useState(loadSolo);
  const [muted, setMutedState] = useState(sound.muted);
  const celebrate = useMemo(makeCelebrate, []);
  const [view, setView] = useState(() => {
    const params = new URLSearchParams(location.search);
    const choice = themeById(params.get('tema'));
    const length = Object.keys(LENGTHS).find((id) => id === params.get('laengde') && !LENGTHS[id].all);
    const cur = solo.current;
    // Et nyt emne fra forsiden må ikke sende spilleren ind i et andet, afbrudt spil.
    // Det gamle spil beholdes, indtil spilleren trykker Start.
    if (cur && cur.snap && cur.setup && cur.bank === BANK_ID && Date.now() - (cur.at || 0) < RESUME_MAX_AGE
        && (!choice || choice.id === cur.setup.theme) && (!length || length === cur.setup.length)) {
      return { kind: 'game', setup: cur.setup, restore: cur, n: 1 };
    }
    return { kind: 'start', theme: choice && choice.id, length };
  });

  useEffect(() => {
    const unlock = () => sound.unlock();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    const key = (e) => {
      if ((e.key === 'm' || e.key === 'M') && !(e.target && ['INPUT', 'SELECT'].includes(e.target.tagName))) setMute(!sound.muted);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const setMute = (b) => {
    sound.setMuted(b);
    setMutedState(b);
  };

  const start = (setup) => {
    // Hvis kategorien blev ændret, skal en genindlæsning stadig genoptage det rette spil.
    const url = new URL(location.href);
    if (setup.theme) url.searchParams.set('tema', setup.theme);
    else url.searchParams.delete('tema');
    url.searchParams.delete('laengde');
    history.replaceState(history.state, '', url.href);
    setJSON(STORE.PROFILE, { name: setup.name === 'Dig' ? '' : setup.name, avatar: setup.avatar });
    setSolo(saveSolo({ lastLength: setup.length, current: null }));
    setView({ kind: 'game', setup, restore: null, n: Date.now() });
  };

  const done = (engine) => {
    const st = engine.public();
    const p = st.players.find((x) => x.pid === PID);
    const score = p ? p.score : 0;
    const s = soloStats(engine, st);
    const key = recordKey(view.setup.theme, view.setup.length);
    const all = loadSolo();
    const records = Object.assign({}, all.records || {});
    const prev = records[key];
    const record = score > 0 && (!prev || score > prev.score);
    if (record) records[key] = { score, right: s.right, of: s.of, at: Date.now() };
    setSolo(saveSolo({ records, current: null }));
    if (record) sound.play('fanfare');
    setView({ kind: 'end', setup: view.setup, score, right: s.right, of: s.of, record, best: prev ? prev.score : null });
  };

  let body;
  if (view.kind === 'start') {
    body = html`<${SoloStart} name=${profile.name || ''} avatar=${profile.avatar || ''} theme=${view.theme} length=${view.length || solo.lastLength || 'kvik'}
      records=${solo.records || {}} muted=${muted} onMute=${setMute} onStart=${start} />`;
  } else if (view.kind === 'game') {
    body = html`<${SoloGame} key=${view.n} setup=${view.setup} restore=${view.restore} onDone=${done} celebrate=${celebrate} muted=${muted} />`;
  } else {
    body = html`<div class="ph"><main class="ph-main"><${SoloEnd} me=${view.setup} score=${view.score} right=${view.right} of=${view.of}
      length=${view.setup.length} theme=${view.setup.theme} record=${view.record} best=${view.best}
      onAgain=${() => setView({ kind: 'start', theme: view.setup.theme })} /></main></div>`;
  }
  return html`<div class="so-col k-phone-root">${body}</div>`;
}

export function startSolo(host) {
  document.documentElement.classList.add('is-phone', 'is-solo');
  render(html`<${SoloApp} />`, host);
}


