// ============================================================================
// SIMULERET SPIL uden netværk — den rigtige motor på et simuleret ur med falske spillere.
// Til demo-tilstandene (`tv.html?demo=reveal&type=map&players=8`, `spil.html?demo=…`) og e2e-tests.
// Ren JS: ingen DOM, fetch eller localStorage. Kører i browseren og i Node.
//
//   import { createSim } from './dev/sim.js';
//   import { MECHANICS } from './mechanics/index.js';
//   import { QUESTIONS, BANK_ID } from './game/bank.js';
//   import { CATEGORIES } from '../data/categories.js';
//
//   const sim = createSim({
//     players: 8,          // 0–30 falske spillere: pid 'p1' … 'pN', danske navne og avatarer
//     seed: 'DEMO',        // ALT er deterministisk ud fra frøet (spørgsmål, svar, tider)
//     mode: 'fest',        // eller 'solo'
//     length: 'kvik',      // spillængde
//     code: 'DEMO', hostKey: 'demo',
//     me: false,           // true → 'p1' styres IKKE af en bot (mobil-demoen er "mig": send via setInputs)
//     skill: 0.6,          // botternes træfsikkerhed (varierer ±25 % pr. spiller)
//     fx: true,            // botterne sender af og til raketter/emoji (i lobby, afsløring, stilling, priser, podie)
//     auto: true,          // settings.auto (false: afsløring/stilling/priser venter på værten)
//     host: auto,          // simuleret vært i run(): trykker "Videre", når en fase venter på værten (> 4 s), og
//                          //   vælger kategori, når afstemningen venter (0 spillere). Aldrig i lobby/podium.
//                          //   (advanceTo trykker altid selv videre, når det er nødvendigt for at nå målet.)
//     mechanics, questions, categories, bankId,   // samme som til createEngine — giv de rigtige
//     startAt: Date.now(), // simuleret server-ms ved start
//   });
//
//   sim.engine               den rigtige motor (public(), view(), drain(), command(), subscribe() …)
//   sim.now()                simuleret server-ms — giv den til visningerne som deres ur
//   sim.mePid                'p1' hvis me, ellers null
//   sim.docs()               pid → PlayerDoc (kopi)
//   sim.setInputs(pid, patch)  flet ind i spillerens PlayerInputs (øverste niveau) og sync straks
//   sim.advanceTo(target)    SPOL synkront frem (spillet startes selv; efter podiet → `again`), til målet er nået.
//                            target = { phase, type?, final?, round?, offset? }
//                              phase   en af faserne ('lobby' … 'podium'), eller 'pause' (efter anden runde)
//                              type    svarform for spørgsmålet (kun ask/reveal), fx 'map'
//                              final   true/false: finalen eller ej (wager/ask/reveal)
//                              round   rundenummer (1 …)
//                              offset  ms inde i fasen. I 'ask' regnes fra ask.startsAt (negativ = under optakten),
//                                      ellers fra fasens start (state.at). Standard: i 'ask' 4000 ms inde i svartiden,
//                                      ellers 0 (lige efter faseskiftet).
//                            Kaster en klar fejl, hvis målet ikke nås inden for 6 spil. Returnerer engine.public().
//                            Botterne handler undervejs (stemmer, joker, svar, indsats) — ét svar fra 'me' kommer kun
//                            via setInputs.
//   sim.run({ speed })       kør videre i realtid (interval 100 ms; speed 2 = dobbelt tempo). Returnerer stop().
//   sim.stop()               stop run() (efterlader ingen timere).
//
// Botternes "hjerne" (`createBrain`) bruges også af tools/bot-players.mjs, så simulerede og
// HTTP-botter opfører sig ens:
//   const brain = createBrain({ pid, skill, random, slow, fx, getQ });
//   brain.act(state, now) → patch til PlayerInputs (eller null). Kaldes ofte (fx hvert 100 ms).
// ============================================================================

import { createEngine } from '../game/engine.js';
import { AVATARS, REACTIONS, PHASE, LENGTHS } from '../game/protocol.js';
import { fakeValue } from '../mechanics/stub.js';
import { rngFrom } from '../lib/rng.js';

export const NAMES = [
  'Mette', 'Lars', 'Bedste', 'Onkel Kaj', 'Sofie', 'Mikkel', 'Freja', 'Søren', 'Tante Bodil', 'Jens',
  'Ida', 'Kasper', 'Nanna', 'Morfar', 'Lone', 'Emil', 'Line', 'Rasmus', 'Signe', 'Jonas',
  'Anne-Sofie', 'Peter', 'Maja', 'Hans Henrik', 'Karen', 'Ole', 'Camilla', 'Frederik', 'Astrid', 'Niels',
];

const PHASES = Object.keys(PHASE).map((k) => PHASE[k]);
const FUN = ['lobby', 'reveal', 'scores', 'awards', 'podium'];

/** Et svar i svarformens value-format: rigtigt eller forkert. */
export function botValue(q, right, rnd) {
  const between = (a, b) => a + rnd() * (b - a);
  switch (q.type) {
    case 'mc':
      return right ? q.answer : (q.answer + 1 + Math.floor(rnd() * 3)) % q.options.length;
    case 'pop':
      return { choice: right ? q.answer : (q.answer + 1 + Math.floor(rnd() * 3)) % q.options.length, popMs: Math.round(between(1200, 5000)) };
    case 'swipe':
      return q.cards.map((c, i) => (right || i > 0 ? c.a : !c.a));
    case 'slider':
      return right ? q.answer : fakeValue('slider', q, rnd, 0);
    case 'order':
      return right ? q.items.map((_, i) => i) : fakeValue('order', q, rnd, 0);
    case 'map':
      return right ? { lat: q.lat + between(-0.1, 0.1), lon: q.lon + between(-0.15, 0.15) } : fakeValue('map', q, rnd, 0);
    case 'wheel':
      return right ? q.answer : fakeValue('wheel', q, rnd, 0);
    case 'pairs':
      return right ? q.left.map((_, i) => i) : q.left.map((_, i) => (i < 2 ? 1 - i : i));
    case 'letters':
      return right ? { text: q.answer, solved: true } : { text: q.answer.slice(0, Math.max(1, q.answer.length - 2)), solved: false };
    default:
      return null;
  }
}

/**
 * En spillers hjerne: hvad gør den i hvilken fase, og hvornår.
 * @param {{pid:string, skill?:number, random:()=>number, slow?:boolean, quick?:boolean, fx?:boolean,
 *          getQ:(id:string)=>Object|null, skipP?:number}} o
 *   quick: svarer, stemmer og satser inden for få sekunder (til hurtige gennemspilninger i tests).
 */
export function createBrain(o) {
  const rnd = o.random;
  const skill = o.skill === undefined ? 0.6 : o.skill;
  const slow = !!o.slow;
  const quick = !!o.quick && !slow;
  const between = (a, b) => a + rnd() * (b - a);
  const plans = {}; // nøgle → { at, patch } | null (= gør ingenting)
  let fxN = 0;
  let fxList = [];
  let nextFx = 0;

  function plan(key, make) {
    if (!(key in plans)) plans[key] = make();
    return plans[key];
  }

  return {
    pid: o.pid,
    /** @returns {Object|null} patch til PlayerInputs */
    act(st, now) {
      if (!st || !st.players) return null;
      const me = st.players.find((p) => p.pid === o.pid);
      if (!me) return null;
      const patch = {};
      let any = false;
      const fire = (key) => {
        const p = plans[key];
        if (p && !p.done && now >= p.at) {
          p.done = true;
          Object.assign(patch, p.patch());
          any = true;
        }
      };

      if (st.phase === 'vote' && st.vote && !st.vote.winner) {
        const v = st.vote;
        const key = 'vote' + v.step;
        plan(key, () => {
          const cat = v.options[Math.floor(rnd() * v.options.length)];
          return { at: now + (slow ? between(4000, 11000) : quick ? between(400, 2200) : between(800, 6000)), patch: () => ({ vote: { step: v.step, cat } }) };
        });
        fire(key);
      }

      if (st.phase === 'round' && st.round && !st.round.final) {
        const no = st.round.no;
        const key = 'joker' + st.game + ':' + no;
        plan(key, () => (me.joker && rnd() < 0.3 ? { at: now + between(1000, 4000), patch: () => ({ joker: { round: no } }) } : null));
        fire(key);
      }

      if (st.phase === 'ask' && st.ask) {
        const a = st.ask;
        const key = 'ans' + a.step;
        plan(key, () => {
          const q = o.getQ(a.id);
          if (!q) return null;
          const T = a.endsAt - a.startsAt;
          const r = rnd();
          const skipP = o.skipP === undefined ? (slow ? 0.2 : quick ? 0.02 : 0.07) : o.skipP;
          if (r < skipP) return null; // én svarer af og til ikke
          let at;
          if (slow && r < skipP + 0.3) at = a.endsAt; // kladden sendes, når tiden går (t = T)
          else if (quick) at = a.startsAt + Math.min(T * 0.9, between(600, 3200));
          else at = a.startsAt + T * Math.min(0.92, Math.max(0.06, between(0.08, 0.5) + between(0, 0.35)));
          const value = botValue(q, rnd() < skill, rnd);
          return {
            at,
            patch: () => ({ ans: { step: a.step, value, t: Math.max(0, Math.min(T, Math.round(Math.max(now, at) - a.startsAt))) } }),
          };
        });
        const p = plans[key];
        if (p && !p.done && now >= p.at) {
          p.done = true;
          const T = a.endsAt - a.startsAt;
          const made = p.patch();
          made.ans.t = Math.max(0, Math.min(T, Math.round(now - a.startsAt)));
          Object.assign(patch, made);
          any = true;
        }
      }

      if (st.phase === 'wager' && st.wager) {
        const w = st.wager;
        const key = 'wager' + w.step;
        plan(key, () => {
          const max = w.max[o.pid] || 500;
          const r = rnd();
          const amount = r < 0.2 ? max : r < 0.45 ? Math.round(max / 2) : r < 0.55 ? 0 : Math.round(rnd() * max);
          return { at: now + (slow ? between(8000, 18000) : quick ? between(600, 2800) : between(1500, 8000)), patch: () => ({ wager: { step: w.step, amount } }) };
        });
        fire(key);
      }

      if (o.fx && FUN.indexOf(st.phase) !== -1) {
        if (!nextFx) nextFx = now + between(1500, 9000);
        if (now >= nextFx) {
          nextFx = now + between(2500, 12000);
          fxN += 1;
          const kind = rnd() < 0.5 ? 'rocket' : 'emoji';
          const f = { id: o.pid + '-' + fxN, kind };
          if (kind === 'emoji') f.e = REACTIONS[Math.floor(rnd() * REACTIONS.length)];
          fxList = fxList.concat([f]).slice(-8);
          patch.fx = fxList;
          any = true;
        }
      } else nextFx = 0;

      return any ? patch : null;
    },
  };
}

/** Matcher tilstanden målet (uden offset)? */
function matches(p, target, getQ) {
  if (p.phase !== target.phase) return false;
  if (target.type) {
    if (!p.ask) return false;
    const q = getQ(p.ask.id);
    if (!q || q.type !== target.type) return false;
  }
  if (target.final !== undefined && target.final !== null) {
    if (!p.round || !!p.round.final !== !!target.final) return false;
  }
  if (target.round !== undefined && target.round !== null) {
    if (!p.round || p.round.no !== target.round) return false;
  }
  if (target.phase === 'vote' && target.decided !== undefined && !!(p.vote && p.vote.winner) !== !!target.decided) return false;
  return true;
}

/**
 * @param {Object} opts se kommentaren øverst
 */
export function createSim(opts) {
  const o = opts || {};
  const n = Math.max(0, Math.min(30, o.players === undefined ? 8 : Math.floor(o.players) || 0));
  const seed = String(o.seed === undefined ? 'DEMO' : o.seed);
  const mode = o.mode === 'solo' ? 'solo' : 'fest';
  const me = !!o.me;
  const skill = o.skill === undefined ? 0.6 : o.skill;
  const hostOn = o.host === undefined ? o.auto !== false : !!o.host;
  const questions = o.questions || [];
  const byId = new Map(questions.map((q) => [q.id, q]));
  const getQ = (id) => byId.get(id) || null;
  let t = typeof o.startAt === 'number' && isFinite(o.startAt) ? o.startAt : Date.now();
  const start = t;

  const engine = createEngine({
    mechanics: o.mechanics,
    questions,
    categories: o.categories,
    bankId: o.bankId,
    now: () => t,
    random: rngFrom(seed + ':motor'),
    mode,
    code: o.code || (mode === 'solo' ? 'SOLO' : 'DEMO'),
    hostKey: o.hostKey || 'demo',
    used: [],
  });
  const length = LENGTHS[o.length] ? o.length : 'kvik';
  engine.command('length', length);
  if (o.auto === false) engine.command('auto', false);

  const docs = {};
  const brains = {};
  const dirty = new Set();
  const skillRnd = rngFrom(seed + ':skill');
  for (let i = 0; i < n; i += 1) {
    const pid = 'p' + (i + 1);
    docs[pid] = {
      pid,
      name: NAMES[i % NAMES.length],
      avatar: AVATARS[(i * 7) % AVATARS.length],
      joinedAt: start - (n - i) * 900,
      seenAt: start,
      in: {},
    };
    if (!(me && i === 0)) {
      brains[pid] = createBrain({
        pid,
        skill: Math.max(0, Math.min(1, skill * (0.75 + skillRnd() * 0.5))),
        random: rngFrom(seed + ':' + pid),
        fx: o.fx !== false,
        getQ,
      });
    }
    dirty.add(pid);
  }
  let lastBeat = start;
  let waitingSince = null;

  function flush() {
    // Puls: alle (også "mig") giver lyd fra sig, så ingen bliver "væk".
    if (t - lastBeat >= 10000) {
      lastBeat = t;
      Object.keys(docs).forEach((pid) => dirty.add(pid));
    }
    if (!dirty.size) return;
    const changed = {};
    dirty.forEach((pid) => {
      docs[pid].seenAt = t;
      changed[pid] = JSON.parse(JSON.stringify(docs[pid]));
    });
    dirty.clear();
    engine.sync(changed, { polledAt: t });
  }

  function botsAct() {
    const st = engine.public();
    Object.keys(brains).forEach((pid) => {
      const patch = brains[pid].act(st, t);
      if (patch) {
        Object.assign(docs[pid].in, patch);
        dirty.add(pid);
      }
    });
  }

  function hostAct(fast) {
    if (!hostOn && !fast) return;
    const p = engine.public();
    if (p.phase === 'lobby' || p.phase === 'podium' || p.until !== null) {
      waitingSince = null;
      return;
    }
    if (waitingSince === null) waitingSince = t;
    if (fast || t - waitingSince >= 4000) {
      waitingSince = null;
      if (p.phase === 'vote' && p.vote && !p.vote.winner && !Object.keys(docs).length) engine.command('pick', p.vote.options[0]);
      else engine.command('next');
    }
  }

  function stepTo(target) {
    t = target;
    botsAct();
    flush();
    engine.tick();
  }

  /** Næste tidspunkt, hvor der kan ske noget (så vi kan springe stille perioder over). */
  function nextWake(limit) {
    const p = engine.public();
    let w = t + 250;
    if (p.phase === 'ask' && p.ask && t < p.ask.startsAt) w = Math.min(w, p.ask.startsAt);
    return Math.min(w, limit);
  }

  const sim = {
    engine,
    mePid: me && n > 0 ? 'p1' : null,
    now: () => t,
    docs() {
      return JSON.parse(JSON.stringify(docs));
    },
    setInputs(pid, patch) {
      if (!docs[pid] || !patch || typeof patch !== 'object') return;
      Object.assign(docs[pid].in, patch);
      dirty.add(pid);
      flush();
      engine.tick();
    },
    advanceTo(target) {
      const tg = target || {};
      if (PHASES.indexOf(tg.phase) === -1) throw new Error(`sim.advanceTo: ukendt fase "${tg.phase}"`);
      const offset = typeof tg.offset === 'number' ? tg.offset : tg.phase === 'ask' ? 4000 : 0;
      if (tg.phase === 'pause' && engine.public().phase !== 'pause') {
        // Pausen kommer ikke af sig selv: værten trykker på den efter anden runde.
        sim.advanceTo({ phase: n || mode === 'solo' ? 'scores' : 'round', round: tg.round || 2 });
        engine.command('pause');
      }
      const maxGames = 6;
      let firstGame = engine.public().game;
      let guard = 0;
      // 1) Find fasen
      while (!matches(engine.public(), tg, getQ)) {
        guard += 1;
        const p = engine.public();
        if (p.game - firstGame >= maxGames || guard > 400000) {
          throw new Error(`sim.advanceTo: nåede ikke ${JSON.stringify(tg)} inden for ${maxGames} spil (banken har måske ikke den svarform/fase med ${n} spillere i ${mode})`);
        }
        if (p.phase === 'lobby') {
          if (tg.phase === 'lobby') break;
          engine.command('start');
          continue;
        }
        if (p.phase === 'podium') {
          engine.command('again');
          continue;
        }
        stepTo(nextWake(t + 250));
        if (!matches(engine.public(), tg, getQ)) hostAct(true);
      }
      // 2) Gå `offset` ind i fasen (uden at forlade den)
      const p0 = engine.public();
      const base = tg.phase === 'ask' && p0.ask ? p0.ask.startsAt : p0.at;
      const goal = base + offset;
      const key = (p) => p.phase + '|' + p.step + '|' + p.game + '|' + (p.phase === 'awards' ? p.awardNo : '');
      const k0 = key(p0);
      while (t < goal) {
        const next = Math.min(goal, t + 100);
        const before = engine.public();
        stepTo(next);
        if (key(engine.public()) !== k0 && key(before) === k0) {
          throw new Error(`sim.advanceTo: fasen "${tg.phase}" sluttede, før offset ${offset} ms var nået`);
        }
      }
      return engine.public();
    },
    run(ro) {
      sim.stop();
      const speed = ro && ro.speed > 0 ? ro.speed : 1;
      let last = Date.now();
      timer = setInterval(() => {
        const nowReal = Date.now();
        const dt = Math.max(0, Math.min(1000, nowReal - last)) * speed;
        last = nowReal;
        stepTo(t + dt);
        hostAct(false);
      }, 100);
      return sim.stop;
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
  let timer = null;
  flush();
  return sim;
}
