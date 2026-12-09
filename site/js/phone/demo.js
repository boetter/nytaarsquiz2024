// ============================================================================
// DEMO-TILSTAND for mobilen og solo — uden netværk, uden localStorage, uden Wake Lock.
// Den rigtige motor kører i js/dev/sim.js med falske spillere; "jeg" er p1.
//
//   spil.html?demo=<fase>   lobby intro vote round ask reveal scores wager awards podium  (+ join)
//   Genveje:                ready (optakt), locked (svaret låst), look ("Kig op!"), mine (mit resultat),
//                           voted (har stemt), decided (afstemningens resultat)
//   Parametre:              players=0..30 (8)  seed=…  type=<svarform>  final=1  offset=<ms>  freeze=1
//                           length=kvik|klassisk|stor|maraton  auto=0|1  answered=0|1  rank=<n>  host=1
//                           status=retrying|offline|gone  removed=1  err=1 (kom ind med fejl)
//   solo.html?demo=<fase>   samme (players ignoreres; start / end = solo-start og slutskærm)
// ============================================================================

import { html, render, useState, useEffect } from '../vendor/preact-htm.js';
import { createSim, botValue } from '../dev/sim.js';
import { MECHANICS, revealMs } from '../mechanics/index.js';
import { QUESTIONS, BANK_ID, questionById } from '../game/bank.js';
import { CATEGORIES } from '../../data/categories.js';
import { rngFrom } from '../lib/rng.js';
import { PhoneGame } from './game.js';
import { JoinScreen } from './screens/join.js';
import { Notice } from './screens/notice.js';
import { makeCelebrate } from './celebrate.js';

const ALIASES = {
  ready: { phase: 'ask', offset: -2600, answered: '0' },
  locked: { phase: 'ask', answered: '1', offset: 6000 },
  look: { phase: 'reveal', offset: 600 },
  mine: { phase: 'reveal', mine: true },
  voted: { phase: 'vote', answered: '1', offset: 4000 },
  decided: { phase: 'vote', decided: true, answered: '1' },
};

function num(v, d) {
  const n = parseFloat(v);
  return isFinite(n) ? n : d;
}

/**
 * Byg et simuleret spil ud fra adressens parametre.
 * @param {URLSearchParams} P
 * @param {{ mode: 'fest'|'solo' }} o
 * @returns {{ sim, mePid: string, target: object, opts: object }}
 */
export function buildDemo(P, o) {
  const solo = o.mode === 'solo';
  let phase = P.get('demo') || 'lobby';
  const alias = ALIASES[phase] || {};
  if (alias.phase) phase = alias.phase;
  const get = (k, d) => (P.has(k) ? P.get(k) : alias[k] !== undefined ? alias[k] : d);
  const players = solo ? 1 : Math.max(1, Math.min(30, Math.round(num(P.get('players'), 8))));
  const seed = P.get('seed') || 'DEMO';
  const final = P.has('final') ? P.get('final') === '1' : undefined;
  const type = P.get('type') || undefined;
  const sim = createSim({
    players,
    seed,
    mode: solo ? 'solo' : 'fest',
    me: true,
    length: P.get('length') || 'kvik',
    auto: P.has('auto') ? P.get('auto') !== '0' : undefined,
    mechanics: MECHANICS,
    questions: QUESTIONS,
    categories: CATEGORIES,
    bankId: BANK_ID,
    code: solo ? 'SOLO' : 'DEMO',
    hostKey: 'demo',
  });
  const me = 'p1';
  const rnd = rngFrom(seed + ':me');
  const answered = get('answered', phase === 'reveal' || phase === 'scores' || phase === 'awards' || phase === 'podium' ? '1' : '0') === '1';
  let offset = P.has('offset') ? num(P.get('offset'), 0) : alias.offset;

  const answerAsk = (st) => {
    const q = questionById(st.ask.id);
    if (!q) return;
    const value = botValue(q, rnd() < 0.72, rnd);
    sim.setInputs(me, { ans: { step: st.ask.step, value, t: Math.max(0, Math.round(sim.now() - st.ask.startsAt)) } });
  };

  // "Mig" spiller med, mens der spoles frem (så jeg har point, stime og placering), og holder
  // op, når målfasen er nået (dér bestemmer `answered`, om jeg har svaret/stemt/satset).
  const stopPhase = phase === 'reveal' && answered ? 'reveal' : phase === 'reveal' ? 'ask' : phase;
  const isStop = (st) => {
    if (st.phase !== stopPhase) return false;
    if (st.phase === 'ask' || st.phase === 'reveal') {
      const q = st.ask && questionById(st.ask.id);
      if (type && (!q || q.type !== type)) return false;
      if (final !== undefined && !!(st.round && st.round.final) !== final) return false;
    }
    return true;
  };
  let botOn = true;
  let busy = false;
  const off = sim.engine.subscribe(() => {
    if (!botOn || busy) return;
    const st = sim.engine.public();
    if (isStop(st)) {
      botOn = false;
      return;
    }
    const mine = (sim.docs()[me] || { in: {} }).in;
    busy = true;
    try {
      if (st.phase === 'ask' && st.ask && !(mine.ans && mine.ans.step === st.ask.step)) {
        const q = questionById(st.ask.id);
        if (q) {
          const T = st.ask.endsAt - st.ask.startsAt;
          sim.setInputs(me, { ans: { step: st.ask.step, value: botValue(q, rnd() < 0.7, rnd), t: Math.round(T * (0.2 + rnd() * 0.45)) } });
        }
      } else if (st.phase === 'vote' && st.vote && !st.vote.winner && !(mine.vote && mine.vote.step === st.vote.step)) {
        sim.setInputs(me, { vote: { step: st.vote.step, cat: st.vote.options[Math.floor(rnd() * st.vote.options.length)] } });
      } else if (st.phase === 'wager' && st.wager && !(mine.wager && mine.wager.step === st.wager.step)) {
        sim.setInputs(me, { wager: { step: st.wager.step, amount: Math.round((st.wager.max[me] || 500) * 0.5) } });
      }
    } finally {
      busy = false;
    }
  });

  if (phase === 'ask' || phase === 'reveal') {
    const base = { phase: 'ask', type, final };
    if (answered && phase === 'ask') {
      // Svar lidt inde i spørgsmålet, så spillet er "rigtigt" (point, placering, stime).
      const st = sim.advanceTo(Object.assign({}, base, { offset: 1800 + Math.round(rnd() * 2500) }));
      answerAsk(st);
    }
    if (phase === 'ask') sim.advanceTo(Object.assign({}, base, { offset: offset === undefined ? (answered ? 6000 : 4000) : offset }));
    else {
      const st = sim.advanceTo({ phase: 'reveal', type, final, offset: 0 });
      const q = questionById(st.reveal.id);
      const rm = q ? revealMs(q) : 3000;
      if (alias.mine && offset === undefined) offset = rm + 300;
      if (offset) sim.advanceTo({ phase: 'reveal', type, final, offset });
    }
  } else if (phase === 'vote') {
    if (answered) {
      const st = sim.advanceTo({ phase: 'vote', decided: false, offset: 600 });
      sim.setInputs(me, { vote: { step: st.vote.step, cat: st.vote.options[Math.floor(rnd() * st.vote.options.length)] } });
    }
    if (alias.decided || P.get('decided') === '1') sim.advanceTo({ phase: 'vote', decided: true, offset: offset || 0 });
    else if (!(solo && answered)) sim.advanceTo({ phase: 'vote', decided: false, offset: offset || 0 });
  } else if (phase === 'round') {
    const st = sim.advanceTo({ phase: 'round', offset: offset || 0 });
    if (answered) sim.setInputs(me, { joker: { round: st.round.no } });
  } else if (phase === 'wager') {
    sim.advanceTo({ phase: 'wager', offset: offset || 0 });
  } else if (phase === 'lobby') {
    if (offset) sim.advanceTo({ phase: 'lobby', offset });
  } else {
    sim.advanceTo({ phase, final, offset: offset || 0 });
  }

  // rank=n: vis spillet fra den spiller, der står som nr. n (til skærmbilleder af placeringer).
  let mePid = me;
  off();
  const rank = Math.round(num(P.get('rank'), 0));
  if (rank > 0) {
    const pl = sim.engine.public().players;
    if (pl[rank - 1]) mePid = pl[rank - 1].pid;
  }
  if (phase === 'wager' && answered) {
    const w = sim.engine.public().wager;
    if (w) sim.setInputs(mePid, { wager: { step: w.step, amount: Math.round((w.max[mePid] || 500) / 2) } });
  }
  // award=me: vis prisen fra vinderens mobil ("Du vandt …!").
  const stA = sim.engine.public();
  if (P.get('award') === 'me' && stA.awards && stA.awards[stA.awardNo - 1]) mePid = stA.awards[stA.awardNo - 1].pid;
  return { sim, mePid };
}

/** Handlinger, der går direkte ind i det simulerede spil. */
export function demoActions(sim, pidRef) {
  let fxN = 0;
  const cur = () => sim.docs()[pidRef()].in || {};
  const pub = () => sim.engine.public();
  const set = (patch) => sim.setInputs(pidRef(), patch);
  return {
    answer(value, t, step) {
      const st = pub();
      const s = typeof step === 'number' ? step : st.ask && st.ask.step;
      const prev = cur().ans;
      if (s == null || (prev && prev.step === s)) return;
      set({ ans: { step: s, value, t: typeof t === 'number' ? Math.round(t) : null } });
    },
    vote(cat) {
      const st = pub();
      if (st.vote && !st.vote.winner) set({ vote: { step: st.vote.step, cat } });
    },
    joker(on) {
      const st = pub();
      if (st.phase === 'round' && st.round) set({ joker: { round: on ? st.round.no : 0 } });
    },
    wager(amount, step) {
      const st = pub();
      const s = typeof step === 'number' ? step : st.wager && st.wager.step;
      if (s != null) set({ wager: { step: s, amount: Math.max(0, Math.round(amount)) } });
    },
    fx(kind, e) {
      fxN += 1;
      const item = { id: 'demo-' + fxN + '-' + Date.now().toString(36), kind };
      if (e) item.e = e;
      set({ fx: (cur().fx || []).concat([item]).slice(-8) });
    },
    control(cmd, arg) {
      fxN += 1;
      const c = { id: 'ctl-' + fxN + '-' + Date.now().toString(36), cmd, key: 'demo' };
      if (arg !== undefined) c.arg = arg;
      set({ ctl: c });
    },
    next() {
      sim.engine.command('next');
    },
    rejoin() {},
    leave() {},
  };
}

/** Gentegn ved hver ændring i det simulerede spil. */
export function useSim(sim) {
  const [, bump] = useState(0);
  useEffect(() => sim.engine.subscribe(() => bump((x) => x + 1)), [sim]);
}

function PhoneDemo({ P, built }) {
  const { sim } = built;
  useSim(sim);
  const freeze = P.get('freeze') === '1';
  const [celebrate] = useState(() => (freeze ? null : makeCelebrate()));
  useEffect(() => {
    if (!freeze) sim.run();
    return () => sim.stop();
  }, []);
  const state = sim.engine.public();
  const pid = built.mePid;
  const pub = state.players.find((p) => p.pid === pid);
  const doc = sim.docs()[pid] || { in: {} };
  const me = { pid, name: pub ? pub.name : doc.name || 'Mette', avatar: pub ? pub.avatar : doc.avatar || '🥂' };
  if (P.get('host') === '1') me.hostKey = 'demo';
  const actions = built.actions;
  const local = {
    now: sim.now,
    status: P.get('status') || 'ok',
    sent: doc.in || {},
    solo: false,
    demo: true,
    removed: P.get('removed') === '1',
    celebrate,
  };
  return html`<${PhoneGame} state=${state} me=${me} actions=${actions} local=${local} />`;
}

function JoinDemo({ P }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(P.get('err') === '1' ? 'Den kode kender vi ikke – tjek skærmen.' : null);
  const [done, setDone] = useState(null);
  if (done) {
    const p2 = new URLSearchParams(P.toString());
    p2.set('demo', 'lobby');
    return html`<${DemoRoot} P=${p2} />`;
  }
  return html`<${JoinScreen} code=${P.get('k') || ''} name=${P.get('name') || ''} avatar=${P.get('avatar') || ''} busy=${busy} error=${error}
    onEdit=${() => setError(null)}
    onSubmit=${(o) => {
      setBusy(true);
      setTimeout(() => {
        setBusy(false);
        if (o.code === 'XXXX') setError('Den kode kender vi ikke – tjek skærmen.');
        else setDone(o);
      }, 700);
    }} />`;
}

function DemoRoot({ P }) {
  const [built] = useState(() => {
    try {
      const b = buildDemo(P, { mode: 'fest' });
      let pid = b.mePid;
      b.actions = demoActions(b.sim, () => pid);
      return b;
    } catch (e) {
      return { error: e };
    }
  });
  if (built.error) {
    return html`<${Notice} icon="🧪" title="Demoen kunne ikke spole frem" text=${String(built.error.message || built.error)} />`;
  }
  return html`<${PhoneDemo} P=${P} built=${built} />`;
}

export function startPhoneDemo(host, P) {
  document.documentElement.classList.add('is-phone', 'is-demo');
  const view = P.get('demo') === 'join' ? html`<${JoinDemo} P=${P} />` : html`<${DemoRoot} P=${P} />`;
  render(html`<div class="k-phone-root">${view}</div>`, host);
}
