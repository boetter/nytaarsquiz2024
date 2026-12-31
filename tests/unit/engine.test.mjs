// Værtmotoren (site/js/game/engine.js) — hele spil, regler, robusthed, snapshot og fuzz.
// Tiden styres med et falsk ur (h.t); tilfældigheden er seedet.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createEngine, sanitizeValue, SOLO_LEAD_IN, ALL_DONE_MS, CLOSE_FALLBACK, RESTORE_WAIT } from '../../site/js/game/engine.js';
import { PHASE, TIMING, LENGTHS, SCORING, PROTO, MAX_PLAYERS, AVATARS, viewMark } from '../../site/js/game/protocol.js';
import { MECHANICS } from '../../site/js/mechanics/index.js';
import { fakeValue } from '../../site/js/mechanics/stub.js';
import { SAMPLES } from '../../site/data/samples.js';
import { CATEGORIES } from '../../site/data/categories.js';
import { QUESTIONS } from '../../site/data/questions.js';
import { mulberry32 } from '../../site/js/lib/rng.js';

const T0 = 1_800_000_000_000;
const HK = 'hemmelig-vaertsnoegle-123';
const CATS = CATEGORIES.map((c) => c.id);
const NAMES = ['Mette', 'Lars', 'Bedste', 'Søren', 'Ida', 'Freja', 'Mads', 'Karen', 'Ole', 'Anne', 'Jens', 'Sofie', 'Emil', 'Laura', 'Viggo'];

/** Syntetisk bank: n spørgsmål pr. kategori (klonet fra eksemplerne med nye id'er) + finaler. */
function makeBank({ n = 10, finals = 3 } = {}) {
  const tpl = SAMPLES.filter((q) => !q.final);
  const bank = [];
  CATS.forEach((cat, ci) => {
    for (let i = 0; i < n; i += 1) {
      const t = tpl[(i * 5 + ci * 3) % tpl.length];
      bank.push({ ...JSON.parse(JSON.stringify(t)), id: `${cat}-${String(i + 1).padStart(2, '0')}`, cat, diff: (i % 3) + 1, final: undefined });
    }
  });
  const mc = SAMPLES.find((q) => q.type === 'mc');
  for (let i = 0; i < finals; i += 1) {
    bank.push({ ...JSON.parse(JSON.stringify(mc)), id: `${CATS[i]}-f${i + 1}`, cat: CATS[i], diff: 3, final: true });
  }
  return bank;
}
const BIG = makeBank({ n: 10 });

function setup(o = {}) {
  const mode = o.mode || 'fest';
  const bank = o.bank || SAMPLES;
  const byId = new Map(bank.map((q) => [q.id, q]));
  const h = {
    t: o.t0 || T0,
    docs: {},
    absent: new Set(),
    rnd: mulberry32(o.seed || 1),
    bank,
    q: (id) => byId.get(id),
    nextPid: 0,
  };
  const make = (restore, extra) =>
    createEngine(Object.assign({
      mechanics: MECHANICS,
      questions: bank,
      categories: CATEGORIES,
      bankId: 'test-bank',
      now: () => h.t,
      random: mulberry32((o.seed || 1) * 7919),
      mode,
      code: mode === 'solo' ? 'SOLO' : o.code || 'KXQT',
      hostKey: mode === 'solo' ? undefined : HK,
      used: o.used || [],
      restore,
    }, extra || {}));
  h.make = make;
  h.engine = make(o.restore);
  h.join = (name, extra) => {
    h.nextPid += 1;
    const pid = 'p' + String(h.nextPid).padStart(9, '0');
    h.docs[pid] = Object.assign({ pid, name: name || NAMES[h.nextPid % NAMES.length], avatar: AVATARS[h.nextPid % AVATARS.length], joinedAt: h.t, seenAt: h.t, in: {} }, extra || {});
    return pid;
  };
  h.set = (pid, partial) => {
    Object.assign(h.docs[pid].in, partial);
    h.docs[pid].seenAt = h.t;
  };
  h.sync = (polledAt) => {
    for (const pid in h.docs) if (!h.absent.has(pid)) h.docs[pid].seenAt = Math.max(h.docs[pid].seenAt, h.t - 5000);
    h.engine.sync(JSON.parse(JSON.stringify(h.docs)), { polledAt: polledAt === undefined ? h.t : polledAt });
  };
  h.pub = () => h.engine.public();
  /** Lad tiden gå (sync + tick hvert `step` ms). */
  h.wait = (ms, step = 250, each) => {
    const end = h.t + ms;
    while (h.t < end) {
      h.t = Math.min(end, h.t + step);
      if (each) each();
      h.sync();
      h.engine.tick();
    }
  };
  h.until = (pred, max = 30 * 60 * 1000, step = 250, each) => {
    const end = h.t + max;
    while (!pred(h.pub())) {
      if (h.t > end) throw new Error('Timeout i fase ' + h.pub().phase);
      h.t += step;
      if (each) each();
      h.sync();
      h.engine.tick();
    }
    return h.pub();
  };
  h.cmd = (c, a) => h.engine.command(c, a);
  return h;
}

const PUBLIC_KEYS = ['proto', 'bank', 'seed', 'title', 'phase', 'at', 'until', 'step', 'settings', 'players', 'round', 'vote', 'ask', 'reveal', 'wager', 'awards', 'awardNo', 'podium', 'game', 'pausing', 'pause'].sort();
const PLAYER_KEYS = ['pid', 'name', 'avatar', 'color', 'score', 'rank', 'streak', 'joker', 'away'].sort();
const RESULT_KEYS = ['value', 'acc', 'correct', 'label', 't', 'pts', 'bonus', 'joker', 'streak', 'score', 'rank', 'move'].sort();

/** PublicState gyldig efter protocol.js og FLOW.md §3. */
function checkPublic(p, prev) {
  assert.deepEqual(Object.keys(p).sort(), PUBLIC_KEYS);
  const str = JSON.stringify(p);
  assert.deepEqual(JSON.parse(str), p, 'PublicState skal kunne JSON-serialiseres uændret');
  assert.ok(!str.includes(HK), 'hostKey i PublicState!');
  assert.equal(p.proto, PROTO);
  assert.equal(p.title, 'Nytårsquiz 2026');
  assert.ok(Object.values(PHASE).includes(p.phase), p.phase);
  assert.equal(p.seed, p.seed.split('#')[0] + '#' + p.game);
  assert.ok(Number.isFinite(p.at));
  assert.ok(p.until === null || Number.isFinite(p.until));
  assert.ok(Number.isInteger(p.step) && p.step >= 0);
  if (prev) {
    assert.ok(p.step >= prev.step || p.game > prev.game, 'step faldt');
  }
  assert.ok(LENGTHS[p.settings.length]);
  assert.equal(typeof p.settings.auto, 'boolean');
  // spillere: sorteret og konsistente placeringer
  p.players.forEach((pl, i) => {
    assert.deepEqual(Object.keys(pl).sort(), PLAYER_KEYS);
    assert.ok(Number.isInteger(pl.score) && pl.score >= 0, 'score ' + pl.score);
    if (i > 0) {
      const a = p.players[i - 1];
      assert.ok(a.score >= pl.score, 'ikke sorteret');
      assert.equal(pl.rank, a.score === pl.score ? a.rank : i + 1);
    } else assert.equal(pl.rank, 1);
  });
  const ph = p.phase;
  const only = (field, phases) => {
    if (phases.includes(ph)) assert.notEqual(p[field], null, `${field} mangler i ${ph}`);
    else assert.equal(p[field], null, `${field} skal være null i ${ph}`);
  };
  only('vote', ['vote']);
  only('reveal', ['reveal']);
  only('podium', ['podium']);
  only('awards', ['awards', 'podium']);
  if (['lobby', 'intro', 'awards', 'podium'].includes(ph)) assert.equal(p.round, null);
  else assert.notEqual(p.round, null, 'round mangler i ' + ph);
  if (!['ask', 'reveal'].includes(ph)) assert.equal(p.ask, null);
  else assert.notEqual(p.ask, null);
  if (p.wager) assert.deepEqual(Object.keys(p.wager).sort(), ['cat', 'max', 'step']);
  if (ph === 'wager') assert.notEqual(p.wager, null);
  if (p.wager) assert.ok(['wager', 'ask', 'reveal'].includes(ph) && p.round.final);
  if (p.round) {
    const r = p.round;
    assert.deepEqual(Object.keys(r).sort(), ['cat', 'final', 'jokers', 'no', 'of', 'qNo', 'qOf']);
    if (r.final) {
      assert.equal(r.no, r.of + 1);
      assert.equal(r.qNo, 1);
      assert.equal(r.qOf, 1);
      assert.deepEqual(r.jokers, []);
    } else {
      assert.ok(r.no >= 1 && r.no <= r.of, `runde ${r.no}/${r.of}`);
      if (ph === 'vote' || ph === 'round') assert.equal(r.qNo, 0);
      if (ph === 'ask') assert.ok(r.qNo >= 1 && r.qNo <= r.qOf);
      if (ph === 'vote' && !p.vote.winner) assert.equal(r.cat, null);
      if (ph !== 'vote') assert.ok(CATS.includes(r.cat));
    }
  }
  if (p.vote) {
    assert.ok(p.vote.options.length >= 2 && p.vote.options.length <= 3);
    if (p.vote.winner === null) assert.equal(p.vote.ballots, null);
    else {
      assert.ok(p.vote.options.includes(p.vote.winner));
      assert.deepEqual(Object.keys(p.vote.ballots).sort(), p.vote.options.slice().sort());
    }
  }
  if (p.ask) {
    assert.ok(p.ask.startsAt <= p.ask.endsAt);
    assert.deepEqual(Object.keys(p.ask).sort(), ['endsAt', 'id', 'startsAt', 'step']);
  }
  if (p.reveal) {
    assert.equal(p.reveal.step, p.ask.step);
    assert.equal(p.reveal.id, p.ask.id);
    p.players.forEach((pl) => {
      const r = p.reveal.results[pl.pid];
      if (!r) return; // kom ind efter lukning
      assert.deepEqual(Object.keys(r).sort(), RESULT_KEYS);
      assert.ok(r.acc >= 0 && r.acc <= 1);
      assert.ok(r.t === null || (r.t >= 0 && Number.isFinite(r.t)));
      assert.equal(r.score, pl.score);
    });
  }
  if (ph === 'awards') assert.ok(p.awardNo >= 1 && p.awardNo <= p.awards.length);
  if (ph === 'podium') {
    assert.equal(p.podium.length, Math.min(3, p.players.length));
    assert.equal(p.awardNo, p.awards.length);
    const pids = p.awards.map((a) => a.pid);
    assert.equal(new Set(pids).size, pids.length, 'én pris pr. spiller');
  }
}

/** Tilfældige, men lovlige handlinger fra spillerne. */
function act(h, rnd, o = {}) {
  const p = h.pub();
  const skill = o.skill === undefined ? 0.6 : o.skill;
  for (const pid of Object.keys(h.docs)) {
    if (h.absent.has(pid)) continue;
    const d = h.docs[pid];
    if (p.phase === 'vote' && p.vote && !p.vote.winner && rnd() < 0.25) {
      h.set(pid, { vote: { step: p.vote.step, cat: p.vote.options[Math.floor(rnd() * p.vote.options.length)] } });
    }
    if (p.phase === 'round' && rnd() < 0.08) h.set(pid, { joker: { round: rnd() < 0.7 ? p.round.no : 0 } });
    if (p.phase === 'wager' && rnd() < 0.2) h.set(pid, { wager: { step: p.wager.step, amount: Math.round(rnd() * 1.3 * (p.wager.max[pid] || 500) - 50) } });
    if (p.phase === 'ask' && h.t >= p.ask.startsAt && (!d.in.ans || d.in.ans.step !== p.ask.step) && rnd() < (o.answerP || 0.1)) {
      const q = h.q(p.ask.id);
      h.set(pid, { ans: { step: p.ask.step, value: fakeValue(q.type, q, rnd, skill), t: h.t - p.ask.startsAt } });
    }
    if (o.fx && rnd() < 0.02) {
      const fx = (d.in.fx || []).slice(-7);
      fx.push({ id: pid + '-' + h.t, kind: rnd() < 0.5 ? 'rocket' : 'emoji', e: '🥂' });
      h.set(pid, { fx });
    }
  }
}

/** Spil et helt spil fra lobby til podie. Tjekker invarianter i hvert skridt. */
function playGame(o) {
  const h = setup(o);
  const rnd = mulberry32((o.seed || 1) * 31 + 5);
  for (let i = 0; i < o.n; i += 1) h.join();
  h.sync();
  if (o.mode !== 'solo') assert.equal(h.pub().players.length, Math.min(o.n, MAX_PLAYERS));
  h.cmd('length', o.length);
  if (o.cats) h.cmd('cats', o.cats);
  h.cmd('start');
  let prev = h.pub();
  const phases = [];
  let waited = 0;
  let guard = 0;
  while (h.pub().phase !== 'podium') {
    guard += 1;
    if (guard > 40000) throw new Error('Spillet blev aldrig færdigt (fase ' + h.pub().phase + ')');
    h.t += o.step || 500;
    act(h, rnd, o);
    h.sync();
    h.engine.tick();
    const p = h.pub();
    checkPublic(p, prev);
    if (p.phase !== prev.phase) phases.push(p.phase);
    // Venter fasen på værten? Så trykker værten "Videre" (eller vælger kategori).
    if (p.until === null && p.phase !== 'podium') {
      waited += o.step || 500;
      if (waited > 2000) {
        waited = 0;
        if (p.phase === 'vote' && !p.vote.winner && rnd() < 0.5) h.cmd('pick', p.vote.options[0]);
        else h.cmd('next');
      }
    } else waited = 0;
    prev = h.pub();
  }
  checkPublic(h.pub(), prev);
  return { h, phases, events: h.engine.drain() };
}

describe('engine: hele spil fra lobby til podie', () => {
  test('én kategori giver fem spørgsmål og en finale i samme tema uden afstemning', () => {
    for (const mode of ['fest', 'solo']) {
      const { h, phases } = playGame({ mode, n: 1, length: 'maraton', cats: ['sport'], bank: BIG });
      const { history } = h.engine.view();
      assert.equal(h.pub().settings.length, 'maraton');
      assert.ok(!phases.includes('vote'));
      assert.equal(history.length, 6);
      assert.ok(history.every((q) => q.cat === 'sport'));
      assert.equal(history[5].final, true);
      assert.equal(new Set(history.map((q) => q.id)).size, 6);
    }
  });
  test('maraton med fire kategorier à tretten spørgsmål har otte hele runder og finale', () => {
    const bank = makeBank({ n: 12, finals: CATS.length });
    const cats = CATS.slice(-4);
    const { h } = playGame({ mode: 'fest', n: 0, length: 'maraton', cats, bank });
    const { history } = h.engine.view();
    assert.equal(history.length, 49);
    assert.equal(new Set(history.map((q) => q.id)).size, 49);
    assert.ok(history.every((q) => cats.includes(q.cat)));
    assert.equal(history[48].final, true);
  });
  const lengths = Object.keys(LENGTHS).filter((id) => !LENGTHS[id].all); // "Det hele" har sin egen test (pause.test.mjs)
  const counts = [0, 1, 3, 8, 30];
  for (const length of lengths) {
    for (const n of counts) {
      test(`fest · ${length} · ${n} spillere`, () => {
        const bank = length === 'kvik' ? SAMPLES : BIG;
        const { h, phases } = playGame({ mode: 'fest', length, n, bank, seed: n * 13 + length.length, fx: n === 8 });
        const p = h.pub();
        const def = LENGTHS[length];
        const asks = phases.filter((x) => x === 'ask').length;
        const reveals = h.engine.view().history;
        assert.equal(reveals.length, asks);
        // Alle runder spilles (banken er stor nok), + finalen
        const finals = reveals.filter((x) => x.final);
        assert.equal(finals.length, 1, 'præcis ét finalespørgsmål');
        const rounds = new Set(reveals.filter((x) => !x.final).map((x) => x.round));
        assert.equal(rounds.size, def.rounds);
        // Ingen gentagelser i et spil
        const ids = reveals.map((x) => x.id);
        assert.equal(new Set(ids).size, ids.length, 'et spørgsmål blev stillet to gange');
        if (n === 0) {
          assert.ok(!phases.includes('scores') && !phases.includes('wager') && !phases.includes('awards'));
          assert.deepEqual(p.podium, []);
        } else {
          assert.ok(phases.includes('wager'));
          assert.equal(phases.includes('awards'), p.awards.length > 0);
          if (n < 3) assert.deepEqual(p.awards, []);
          if (n >= 3) assert.ok(p.awards.length <= (n <= 4 ? 3 : 4));
        }
        assert.ok(JSON.stringify(h.engine.snapshot()).length > 0);
      });
    }
  }
  for (const length of lengths) {
    test(`solo · ${length} · 1 spiller`, () => {
      const { h, phases } = playGame({ mode: 'solo', length, n: 1, bank: BIG, seed: 3 + length.length, skill: 0.8, answerP: 0.2 });
      assert.ok(!phases.includes('awards'));
      assert.deepEqual(h.pub().awards, []);
      assert.equal(h.pub().podium.length, 1);
    });
  }
  test('solo med 0 og 3 "spillere" kaster ikke', () => {
    playGame({ mode: 'solo', length: 'kvik', n: 0, bank: SAMPLES, seed: 11 });
    playGame({ mode: 'solo', length: 'kvik', n: 3, bank: SAMPLES, seed: 12 });
  });
});

/** Kør frem til en bestemt fase (værten trykker videre, når fasen venter). */
function goTo(h, phase, max = 20 * 60 * 1000) {
  return h.until((p) => {
    if (p.phase === phase) return true;
    if (p.until === null && p.phase !== 'lobby' && p.phase !== 'podium') h.cmd('next');
    return h.pub().phase === phase;
  }, max);
}

describe('engine: lobby og start', () => {
  test('startværdier', () => {
    const h = setup();
    const p = h.pub();
    checkPublic(p);
    assert.equal(p.phase, 'lobby');
    assert.equal(p.until, null);
    assert.equal(p.step, 0);
    assert.equal(p.seed, 'KXQT#1');
    assert.equal(p.bank, 'test-bank');
    assert.equal(p.game, 1);
    assert.equal(p.settings.auto, true);
    assert.deepEqual(p.settings.cats, CATS);
    assert.equal(p.awardNo, 0);
  });
  test('length kun i lobbyen og kun gyldige', () => {
    const h = setup({ bank: BIG }); // Maraton kræver otte hele runder og en finale.
    h.cmd('length', 'maraton');
    assert.equal(h.pub().settings.length, 'maraton');
    h.cmd('length', 'zzz');
    assert.equal(h.pub().settings.length, 'maraton');
    h.cmd('start');
    h.cmd('length', 'kvik');
    assert.equal(h.pub().settings.length, 'maraton');
    assert.equal(h.pub().phase, 'intro');
    assert.equal(h.pub().until, h.t + TIMING.INTRO);
  });
  test('spillere: farver, navne renses, højst 30, join-hændelser', () => {
    const h = setup();
    for (let i = 0; i < 35; i += 1) h.join(i === 0 ? '   Lange\u0000   navne der bliver ved  ' : undefined, { joinedAt: T0 + i });
    h.sync();
    const p = h.pub();
    assert.equal(p.players.length, 30);
    assert.equal(p.players[0].name.length <= 14, true);
    assert.ok(!p.players[0].name.includes('\u0000'));
    assert.equal(p.players[0].color, 'red');
    assert.equal(p.players[1].color, 'cyan');
    const joins = h.engine.drain().filter((e) => e.type === 'join');
    assert.equal(joins.length, 30);
  });
  test('public() er samme reference, indtil noget ændres; subscribe', () => {
    const h = setup();
    let calls = 0;
    const off = h.engine.subscribe(() => {
      calls += 1;
    });
    const a = h.pub();
    h.engine.tick();
    h.engine.sync({});
    assert.equal(h.pub(), a);
    assert.equal(calls, 0);
    h.join('Ida');
    h.sync();
    assert.notEqual(h.pub(), a);
    assert.equal(calls, 1);
    off();
    h.cmd('start');
    assert.equal(calls, 1);
  });
});

describe('engine: afstemning', () => {
  test('flest stemmer vinder, alle har stemt → +600 ms', () => {
    const h = setup({ bank: BIG });
    const [a, b, c] = [h.join('A'), h.join('B'), h.join('C')];
    h.sync();
    h.cmd('start');
    const p = goTo(h, 'vote');
    assert.equal(p.round.cat, null);
    assert.equal(p.round.qNo, 0);
    assert.equal(p.until, p.at + TIMING.VOTE);
    const [x, y] = p.vote.options;
    h.set(a, { vote: { step: p.vote.step, cat: x } });
    h.set(b, { vote: { step: p.vote.step, cat: y } });
    h.set(c, { vote: { step: p.vote.step, cat: y } });
    h.sync();
    assert.equal(h.pub().until, h.t + ALL_DONE_MS);
    assert.equal(h.pub().vote.winner, null);
    h.wait(ALL_DONE_MS);
    const q = h.pub();
    assert.equal(q.vote.winner, y);
    assert.deepEqual(q.vote.ballots[y], [b, c]);
    assert.deepEqual(q.vote.ballots[x], [a]);
    assert.equal(q.round.cat, y);
    assert.equal(q.until, h.t + TIMING.VOTE_RESULT);
    h.wait(TIMING.VOTE_RESULT);
    assert.equal(h.pub().phase, 'round');
    assert.equal(h.pub().round.cat, y);
  });

  test('man kan skifte stemme; forkert step og ukendt kategori ignoreres', () => {
    const h = setup({ bank: BIG });
    const [a, b] = [h.join('A'), h.join('B')];
    h.sync();
    h.cmd('start');
    const p = goTo(h, 'vote');
    const [x, y] = p.vote.options;
    h.set(a, { vote: { step: p.vote.step, cat: x } });
    h.set(b, { vote: { step: p.vote.step - 1, cat: y } });
    h.sync();
    h.set(a, { vote: { step: p.vote.step, cat: y } });
    h.set(b, { vote: { step: p.vote.step, cat: 'ukendt' } });
    h.sync();
    assert.deepEqual(h.engine.view().voted, [a]);
    h.wait(TIMING.VOTE);
    assert.equal(h.pub().vote.winner, y);
  });

  test('stemmelighed: sidstepladsen afgør (og ved lige sidsteplads: den sidst ankomne)', () => {
    const h = setup({ bank: BIG });
    const ps = ['A', 'B', 'C', 'D'].map((n, i) => h.join(n, { joinedAt: T0 + i }));
    h.sync();
    h.cmd('start');
    goTo(h, 'vote');
    // Giv spillerne point via snapshot (A 300, B 200, C 100, D 100)
    const snap = h.engine.snapshot();
    [300, 200, 100, 100].forEach((s, i) => {
      snap.players[ps[i]].score = s;
    });
    h.engine = h.make(JSON.parse(JSON.stringify(snap)));
    const p = h.pub();
    const [x, y, z] = p.vote.options;
    h.set(ps[0], { vote: { step: p.vote.step, cat: x } });
    h.set(ps[1], { vote: { step: p.vote.step, cat: x } });
    h.set(ps[2], { vote: { step: p.vote.step, cat: y } });
    h.set(ps[3], { vote: { step: p.vote.step, cat: z } });
    h.sync();
    h.wait(ALL_DONE_MS);
    assert.equal(h.pub().vote.winner, x, 'flest stemmer vinder trods placering');
    // Nyt spil: lige mange stemmer
    const h2 = setup({ bank: BIG, seed: 2 });
    const qs = ['A', 'B', 'C', 'D'].map((n, i) => h2.join(n, { joinedAt: T0 + i }));
    h2.sync();
    h2.cmd('start');
    goTo(h2, 'vote');
    const snap2 = h2.engine.snapshot();
    [300, 50, 100, 50].forEach((s, i) => {
      snap2.players[qs[i]].score = s;
    });
    h2.engine = h2.make(snap2);
    const p2 = h2.pub();
    const [u, v] = p2.vote.options;
    h2.set(qs[0], { vote: { step: p2.vote.step, cat: u } });
    h2.set(qs[1], { vote: { step: p2.vote.step, cat: u } }); // B: sidst (50), kom før D
    h2.set(qs[2], { vote: { step: p2.vote.step, cat: v } });
    h2.set(qs[3], { vote: { step: p2.vote.step, cat: v } }); // D: sidst (50), kom sidst → afgør
    h2.sync();
    h2.wait(ALL_DONE_MS);
    assert.equal(h2.pub().vote.winner, v);
    assert.equal(h2.engine.view().tiebreak, qs[3]);
    const tb = h2.engine.drain().filter((e) => e.type === 'tiebreak');
    assert.deepEqual(tb, [{ type: 'tiebreak', pid: qs[3], cat: v }]);
  });

  test('ingen stemmer → tilfældig blandt mulighederne', () => {
    const h = setup({ bank: BIG });
    h.join('A');
    h.sync();
    h.cmd('start');
    const p = goTo(h, 'vote');
    h.wait(TIMING.VOTE + 250);
    assert.ok(p.vote.options.includes(h.pub().vote.winner));
  });

  test('et kategoriskift begrænser også forsinkede længdevalg fra fjernbetjeningen', () => {
    const h = setup({ bank: BIG });
    h.cmd('length', 'maraton');
    assert.equal(h.pub().settings.length, 'maraton');
    h.cmd('cats', ['politik', 'sport']);
    assert.equal(h.pub().settings.length, 'klassisk');
    h.cmd('length', 'maraton');
    assert.equal(h.pub().settings.length, 'klassisk');
    h.cmd('length', 'kvik');
    assert.equal(h.pub().settings.length, 'kvik');
  });

  test('hver afstemning i et blandet spil har tre forskellige grupper, og vores egne er altid med', () => {
    const h = setup({ bank: BIG });
    h.cmd('start');
    const options = goTo(h, 'vote').vote.options;
    const groups = options.map((id) => CATEGORIES.find((c) => c.id === id).group || 'year');
    assert.equal(new Set(groups).size, 3);
    assert.equal(groups[0], 'family');
  });

  test('»Kun os« på Klassisk spiller alle fire personlige kategorier med alle spørgsmål', () => {
    const cats = CATEGORIES.filter((c) => c.group === 'family').map((c) => c.id);
    const own = QUESTIONS.filter((q) => cats.includes(q.cat));
    for (const seed of [1, 2, 3, 4, 5]) {
      const { h } = playGame({ mode: 'fest', n: 2, length: 'klassisk', cats, bank: QUESTIONS, seed });
      const ids = h.engine.view().history.map((q) => q.id);
      assert.equal(ids.length, own.length);
      assert.equal(new Set(ids).size, own.length);
    }
  });

  test('kategorier: ingen genbrug, før alle er spillet', () => {
    const h = setup({ bank: BIG });
    h.join('A');
    h.sync();
    h.cmd('length', 'maraton');
    h.cmd('start');
    const cats = [];
    for (let r = 0; r < 8; r += 1) {
      const p = goTo(h, 'round');
      cats.push(p.round.cat);
      goTo(h, r < 7 ? 'scores' : 'wager');
    }
    assert.equal(new Set(cats).size, 8);
  });
});

describe('engine: joker', () => {
  function toRound(h) {
    h.cmd('start');
    return goTo(h, 'round');
  }
  test('til/fra i rundeintroen, frysning og fordobling', () => {
    const h = setup({ bank: BIG });
    const [a, b, c] = [h.join('A'), h.join('B'), h.join('C')];
    h.sync();
    const p = toRound(h);
    const no = p.round.no;
    h.set(a, { joker: { round: no } });
    h.set(b, { joker: { round: no } });
    h.sync();
    assert.deepEqual(h.pub().round.jokers, [a, b]);
    h.set(b, { joker: { round: 0 } });
    h.set(c, { joker: { round: no + 1 } }); // forkert runde
    h.sync();
    assert.deepEqual(h.pub().round.jokers, [a]);
    const ev = h.engine.drain().filter((e) => e.type === 'joker');
    assert.deepEqual(ev.map((e) => [e.pid, e.on]), [[a, true], [b, true], [b, false]]);
    assert.equal(h.pub().players.find((x) => x.pid === a).joker, true, 'jokeren er ikke brugt endnu');
    const ask = goTo(h, 'ask');
    assert.deepEqual(ask.round.jokers, [a]);
    assert.equal(ask.players.find((x) => x.pid === a).joker, false);
    // Fortrydelse efter frysning tæller ikke
    h.set(a, { joker: { round: 0 } });
    h.set(b, { joker: { round: no } });
    h.sync();
    assert.deepEqual(h.pub().round.jokers, [a]);
    // a og b svarer ens → a får det dobbelte
    h.until((x) => h.t >= x.ask.startsAt);
    const q = h.q(ask.ask.id);
    const v = fakeValue(q.type, q, () => 0.1, 1);
    h.set(a, { ans: { step: ask.ask.step, value: v, t: 3000 } });
    h.set(b, { ans: { step: ask.ask.step, value: v, t: 3000 } });
    h.sync();
    const r = goTo(h, 'reveal').reveal.results;
    assert.equal(r[a].joker, true);
    assert.equal(r[b].joker, false);
    assert.equal(r[a].pts, r[b].pts * SCORING.JOKER_FACTOR);
    // Næste runde: a kan ikke sætte jokeren igen, b kan
    const p2 = goTo(h, 'round');
    h.set(a, { joker: { round: p2.round.no } });
    h.set(b, { joker: { round: p2.round.no } });
    h.set(c, { joker: { round: 0 } });
    h.sync();
    assert.deepEqual(h.pub().round.jokers, [b]);
  });
});

describe('engine: et spørgsmål', () => {
  function toAsk(o = {}) {
    const h = setup(Object.assign({ bank: BIG }, o));
    const pids = [];
    for (let i = 0; i < (o.n === undefined ? 3 : o.n); i += 1) pids.push(h.join());
    h.sync();
    h.cmd('start');
    const p = goTo(h, 'ask');
    return { h, pids, p, q: h.q(p.ask.id) };
  }
  const val = (q) => fakeValue(q.type, q, () => 0.3, 1);

  test('tidslinjen: optakt 4 s, svartid fra svarformen, until = endsAt + GRACE', () => {
    const { h, p, q } = toAsk();
    assert.equal(p.ask.startsAt, p.at + TIMING.LEAD_IN);
    const m = MECHANICS[q.type];
    const secs = q.secs || (m.secondsFor ? m.secondsFor(q) : m.seconds);
    assert.equal(p.ask.endsAt - p.ask.startsAt, secs * 1000);
    assert.equal(p.until, p.ask.endsAt + TIMING.GRACE);
    assert.equal(p.round.qNo, 1);
    assert.equal(h.engine.view().question.id, p.ask.id);
  });

  test('alle har svaret → endsAt = now + 600, og der lukkes ved endsAt uden at vente på poll', () => {
    const { h, pids, p, q } = toAsk();
    h.until((x) => h.t >= x.ask.startsAt + 2000);
    pids.forEach((pid) => h.set(pid, { ans: { step: p.ask.step, value: val(q), t: 2000 } }));
    h.engine.sync(JSON.parse(JSON.stringify(h.docs)), {}); // ingen polledAt
    const a = h.pub();
    assert.equal(a.ask.endsAt, h.t + ALL_DONE_MS);
    assert.equal(a.until, a.ask.endsAt);
    h.t += ALL_DONE_MS;
    h.engine.tick();
    assert.equal(h.pub().phase, 'reveal');
  });

  test('lukkereglen: venter på et inbox-svar sendt efter endsAt + GRACE (højst 3 s)', () => {
    const { h, pids, p, q } = toAsk();
    const g = p.ask.endsAt + TIMING.GRACE;
    // Tiden går uden inbox-svar sendt efter g
    h.t = g + 1;
    h.engine.sync({}, { polledAt: g - 200 });
    h.engine.tick();
    assert.equal(h.pub().phase, 'ask');
    // Svar skrevet ved endsAt (auto-afsendt kladde) dukker op i en inbox sendt EFTER g → med
    h.set(pids[0], { ans: { step: p.ask.step, value: val(q), t: 99999 } });
    h.t = g + 400;
    h.engine.sync(JSON.parse(JSON.stringify(h.docs)), { polledAt: g + 100 });
    const r = h.pub();
    assert.equal(r.phase, 'reveal');
    assert.notEqual(r.reveal.results[pids[0]].value, null);
    assert.equal(r.reveal.results[pids[0]].t, p.ask.endsAt - p.ask.startsAt, 't klemmes til T');
    assert.equal(r.reveal.results[pids[1]].value, null);
    assert.equal(r.reveal.results[pids[1]].t, null);
    // Fallback: uden poll lukkes ved g + 3000
    const b = toAsk({ seed: 5 });
    const g2 = b.p.ask.endsAt + TIMING.GRACE;
    b.h.t = g2 + CLOSE_FALLBACK - 1;
    b.h.engine.tick();
    assert.equal(b.h.pub().phase, 'ask');
    b.h.t += 1;
    b.h.engine.tick();
    assert.equal(b.h.pub().phase, 'reveal');
  });

  test('for sent svar, forkert step og dobbelt svar', () => {
    const { h, pids, p, q } = toAsk();
    const [a, b, c] = pids;
    h.until((x) => h.t >= x.ask.startsAt + 1000);
    const right = val(q);
    const wrong = fakeValue(q.type, q, () => 0.99, 0); // forkert svar
    h.set(a, { ans: { step: p.ask.step + 1, value: right, t: 1000 } });
    h.sync();
    assert.deepEqual(h.engine.view().answered, []);
    h.set(a, { ans: { step: p.ask.step, value: wrong, t: 1000 } });
    h.sync();
    h.set(a, { ans: { step: p.ask.step, value: right, t: 500 } }); // ændring ignoreres
    h.sync();
    assert.deepEqual(h.engine.view().answered, [a]);
    assert.equal(h.engine.drain().filter((e) => e.type === 'answer').length, 1);
    h.set(b, { ans: { step: p.ask.step, value: null, t: 1000 } }); // null tæller ikke
    h.sync();
    assert.deepEqual(h.engine.view().answered, [a]);
    goTo(h, 'reveal');
    const res = h.pub().reveal.results;
    assert.deepEqual(res[a].value, sanitizeValue(q, wrong));
    assert.equal(res[a].t, 1000);
    // for sent: efter lukning
    h.set(c, { ans: { step: p.ask.step, value: right, t: 100 } });
    h.sync();
    assert.equal(h.pub().reveal.results[c].value, null);
    assert.equal(h.pub().reveal.results[c].pts, 0);
  });

  test('fraværende spillere ventes der ikke på; back-hændelse', () => {
    const h = setup({ bank: BIG });
    const [a, b, c] = [h.join('A'), h.join('B'), h.join('C')];
    h.sync();
    h.absent.add(c);
    h.wait(TIMING.AWAY_AFTER + 1000);
    assert.equal(h.pub().players.find((x) => x.pid === c).away, true);
    assert.equal(h.pub().players.find((x) => x.pid === a).away, false);
    h.cmd('start');
    const p = goTo(h, 'ask');
    const q = h.q(p.ask.id);
    h.until((x) => h.t >= x.ask.startsAt + 500);
    h.set(a, { ans: { step: p.ask.step, value: val(q), t: 500 } });
    h.set(b, { ans: { step: p.ask.step, value: val(q), t: 500 } });
    h.sync();
    assert.equal(h.pub().ask.endsAt, h.t + ALL_DONE_MS, 'c er væk og ventes ikke på');
    h.engine.drain();
    h.absent.delete(c);
    h.docs[c].seenAt = h.t;
    h.sync();
    assert.equal(h.pub().players.find((x) => x.pid === c).away, false);
    assert.deepEqual(h.engine.drain().filter((e) => e.type === 'back'), [{ type: 'back', pid: c }]);
  });

  test('alle fraværende → uret kører ud', () => {
    const { h, pids, p } = toAsk();
    pids.forEach((pid) => {
      h.absent.add(pid);
      h.docs[pid].seenAt = h.t - TIMING.AWAY_AFTER - 10;
    });
    h.sync();
    h.wait(3000);
    assert.equal(h.pub().phase, 'ask');
    assert.equal(h.pub().ask.endsAt, p.ask.endsAt);
  });

  test('sen ankomst kan svare med det samme', () => {
    const { h, p, q } = toAsk();
    h.until((x) => h.t >= x.ask.startsAt + 1000);
    const late = h.join('Sen');
    h.set(late, { ans: { step: p.ask.step, value: val(q), t: 4000 } });
    h.sync();
    assert.ok(h.engine.view().answered.includes(late));
    const r = goTo(h, 'reveal').reveal.results[late];
    assert.ok(r.pts > 0);
  });

  test('stimebonus og point i resultatet', () => {
    const h = setup({ bank: BIG });
    const a = h.join('A');
    h.sync();
    h.cmd('start');
    const seen = [];
    for (let i = 0; i < 4; i += 1) {
      const p = goTo(h, 'ask');
      h.until((x) => h.t >= x.ask.startsAt);
      const q = h.q(p.ask.id);
      h.set(a, { ans: { step: p.ask.step, value: fakeValue(q.type, q, () => 0.1, 1), t: 0 } });
      h.sync();
      const r = goTo(h, 'reveal').reveal.results[a];
      seen.push(r);
    }
    // Er alle fire rigtige, er bonus 0, 0, 50, 100
    if (seen.every((r) => r.correct)) assert.deepEqual(seen.map((r) => r.bonus), [0, 0, 50, 100]);
    seen.forEach((r) => assert.equal(r.pts % 10, 0));
  });

  test('next i ask lukker straks; t-værdier klemmes', () => {
    const { h, pids, p, q } = toAsk();
    h.set(pids[0], { ans: { step: p.ask.step, value: val(q), t: -500 } });
    h.sync();
    h.cmd('next');
    const r = h.pub();
    assert.equal(r.phase, 'reveal');
    assert.equal(r.reveal.results[pids[0]].t, 0);
  });
});

describe('engine: finalen', () => {
  function toWager(scores) {
    const h = setup({ bank: SAMPLES });
    const pids = scores.map((_, i) => h.join('S' + i));
    h.sync();
    h.cmd('length', 'kvik');
    h.cmd('start');
    goTo(h, 'scores');
    // Spring frem til sidste runde og sæt scorerne
    const snap = h.engine.snapshot();
    snap.roundNo = snap.roundsOf;
    pids.forEach((pid, i) => {
      snap.players[pid].score = scores[i];
    });
    h.engine = h.make(snap);
    h.cmd('next');
    assert.equal(h.pub().phase, 'wager');
    return { h, pids };
  }

  test('indsats: max, klemning, +/− og gulv ved 0', () => {
    const { h, pids } = toWager([2000, 300, 800, 100]);
    const p = h.pub();
    const fq = h.q(h.engine.view().final.id);
    assert.equal(p.wager.cat, fq.cat);
    assert.equal(p.round.final, true);
    assert.equal(p.round.cat, fq.cat);
    assert.deepEqual(p.wager.max, { [pids[0]]: 2000, [pids[1]]: 500, [pids[2]]: 800, [pids[3]]: 500 });
    const step = p.wager.step;
    h.set(pids[0], { wager: { step, amount: 99999 } }); // → 2000
    h.set(pids[1], { wager: { step, amount: 500 } }); // taber alt (300) → 0
    h.set(pids[2], { wager: { step, amount: -40 } }); // → 0
    h.set(pids[3], { wager: { step: step - 1, amount: 400 } }); // forkert step → ikke afgivet = 0
    h.sync();
    assert.deepEqual(h.engine.view().wagers, { [pids[0]]: 2000, [pids[1]]: 500, [pids[2]]: 0 });
    assert.ok(!JSON.stringify(h.pub()).includes('99999'));
    h.wait(TIMING.WAGER);
    const ask = h.pub();
    assert.equal(ask.phase, 'ask');
    assert.equal(ask.round.final, true);
    assert.deepEqual(ask.wager, p.wager);
    h.until((x) => h.t >= x.ask.startsAt);
    h.set(pids[0], { ans: { step: ask.ask.step, value: fq.answer, t: 1000 } });
    h.set(pids[1], { ans: { step: ask.ask.step, value: (fq.answer + 1) % 4, t: 1000 } });
    h.set(pids[2], { ans: { step: ask.ask.step, value: fq.answer, t: 1000 } });
    h.sync();
    const r = goTo(h, 'reveal').reveal.results;
    assert.equal(r[pids[0]].pts, 2000);
    assert.equal(r[pids[0]].score, 4000);
    assert.equal(r[pids[1]].pts, -300);
    assert.equal(r[pids[1]].score, 0);
    assert.equal(r[pids[2]].pts, 0);
    assert.equal(r[pids[3]].pts, 0, 'intet svar, ingen indsats');
    Object.values(r).forEach((x) => {
      assert.equal(x.bonus, 0);
      assert.equal(x.joker, false);
    });
    // Priser (4 spillere) og podie
    const end = goTo(h, 'podium');
    assert.equal(end.podium[0], pids[0]);
  });

  test('alle har satset → +600 ms', () => {
    const { h, pids } = toWager([100, 200, 300]);
    const step = h.pub().wager.step;
    pids.forEach((pid) => h.set(pid, { wager: { step, amount: 100 } }));
    h.sync();
    assert.equal(h.pub().until, h.t + ALL_DONE_MS);
  });

  test('priser kun ved mindst 3 spillere', () => {
    for (const n of [1, 2, 3, 6]) {
      const { phases, h } = playGame({ mode: 'fest', length: 'kvik', n, bank: SAMPLES, seed: 40 + n, skill: 0.7, answerP: 0.3 });
      if (n < 3) {
        assert.ok(!phases.includes('awards'));
        assert.deepEqual(h.pub().awards, []);
      } else {
        assert.ok(h.pub().awards.length >= 0);
      }
    }
  });
});

describe('engine: kommandoer', () => {
  test('ctl fra værtens mobil: kun med rigtig nøgle, og hvert id én gang', () => {
    const h = setup({ bank: BIG });
    const a = h.join('Vært');
    h.sync();
    h.set(a, { ctl: { id: 'c1', cmd: 'start', key: 'forkert' } });
    h.sync();
    assert.equal(h.pub().phase, 'lobby');
    h.set(a, { ctl: { id: 'c2', cmd: 'length', arg: 'stor', key: HK } });
    h.sync();
    assert.equal(h.pub().settings.length, 'stor');
    h.set(a, { ctl: { id: 'c3', cmd: 'start', key: HK } });
    h.sync();
    assert.equal(h.pub().phase, 'intro');
    h.set(a, { ctl: { id: 'c4', cmd: 'next', key: HK } });
    h.sync();
    assert.equal(h.pub().phase, 'vote');
    const step = h.pub().step;
    h.sync();
    h.sync();
    assert.equal(h.pub().phase, 'vote', 'samme ctl-id må ikke udføres igen');
    assert.equal(h.pub().step, step);
    h.set(a, { ctl: { id: 'c5', cmd: 'kick', arg: a, key: HK } }); // kick er ikke tilladt fra mobilen
    h.sync();
    assert.equal(h.pub().players.length, 1);
    // Efter restore huskes set ctl-id'er
    const e2 = h.make(h.engine.snapshot());
    e2.sync(JSON.parse(JSON.stringify(h.docs)), { polledAt: h.t });
    assert.equal(e2.public().phase, 'vote');
  });

  test('"next" med mærke: et forældet tryk (dobbelttryk) springer intet over', () => {
    const h = setup({ bank: BIG, seed: 31 });
    const a = h.join('A');
    h.join('B');
    h.join('C');
    h.sync();
    h.cmd('length', 'kvik');
    h.cmd('auto', false);
    h.cmd('start');
    // Spillerne svarer undervejs (så der også er priser at dele ud til sidst).
    const rnd = mulberry32(7);
    const go = (phase) =>
      h.until((p) => {
        if (p.phase === phase) return true;
        if (p.until === null && p.phase !== 'lobby' && p.phase !== 'podium') h.cmd('next');
        return h.pub().phase === phase;
      }, 20 * 60 * 1000, 250, () => act(h, rnd, { answerP: 0.6, skill: 0.8 }));
    go('reveal');
    const seen = h.pub();
    // Dobbelttryk på storskærmen: begge tryk bærer mærket for det, værten så. (Uret står stille
    // i testen — mærket må altså ikke kun bygge på tiden.)
    h.cmd('next', { mark: viewMark(seen) });
    const after = h.pub();
    assert.notEqual(after.phase, 'reveal');
    h.cmd('next', { mark: viewMark(seen) });
    h.cmd('next', { mark: viewMark(seen) });
    assert.equal(viewMark(h.pub()), viewMark(after), 'det forældede tryk gør ingenting');
    // Fjernbetjeningen er bagud: to tryk fra mobilen med samme mærke → kun ét skridt.
    go('reveal');
    const seen2 = h.pub();
    h.set(a, { ctl: { id: 'n1', cmd: 'next', arg: { mark: viewMark(seen2) }, key: HK } });
    h.sync();
    const after2 = h.pub();
    assert.notEqual(viewMark(after2), viewMark(seen2), 'første tryk virker');
    h.set(a, { ctl: { id: 'n2', cmd: 'next', arg: { mark: viewMark(seen2) }, key: HK } });
    h.sync();
    assert.equal(viewMark(h.pub()), viewMark(after2), 'andet tryk (forældet) ignoreres');
    // Afstemningen: første tryk afgør, det forældede andet tryk springer ikke resultatet over.
    go('vote');
    const v = h.pub();
    assert.equal(v.vote.winner, null);
    h.cmd('next', { mark: viewMark(v) });
    assert.equal(h.pub().phase, 'vote');
    assert.notEqual(h.pub().vote.winner, null);
    h.cmd('next', { mark: viewMark(v) });
    assert.equal(h.pub().phase, 'vote', 'resultatet af afstemningen står stadig');
    // Finalen: et dobbelttryk i indsats-fasen må ikke lukke finalespørgsmålet uden svar.
    go('wager');
    const w = h.pub();
    h.cmd('next', { mark: viewMark(w) });
    assert.equal(h.pub().phase, 'ask');
    h.cmd('next', { mark: viewMark(w) });
    assert.equal(h.pub().phase, 'ask', 'finalen er stadig åben');
    // Priserne: ét tryk = én pris.
    go('awards');
    const aw = h.pub();
    assert.ok(aw.awards.length >= 2, 'mindst to priser med tre spillere');
    h.cmd('next', { mark: viewMark(aw) });
    h.cmd('next', { mark: viewMark(aw) });
    assert.equal(h.pub().phase, 'awards');
    assert.equal(h.pub().awardNo, aw.awardNo + 1, 'kun én pris frem');
    // Med det rigtige mærke — og helt uden mærke — virker "next" som altid.
    h.cmd('next', { mark: viewMark(h.pub()) });
    assert.equal(h.pub().awardNo, aw.awardNo + 2);
    h.cmd('next');
    assert.notEqual(viewMark(h.pub()), viewMark(aw));
    // Et forkert formet mærke er bare forældet (intet kastes, intet sker).
    const before = viewMark(h.pub());
    h.cmd('next', { mark: 42 });
    h.cmd('next', { mark: null });
    assert.equal(viewMark(h.pub()), before);
  });

  test('kick fjerner spilleren for altid', () => {
    const h = setup();
    const [a, b] = [h.join('A'), h.join('B')];
    h.sync();
    h.cmd('kick', a);
    h.sync();
    assert.deepEqual(h.pub().players.map((p) => p.pid), [b]);
    h.cmd('start');
    goTo(h, 'vote');
    h.sync();
    assert.deepEqual(h.pub().players.map((p) => p.pid), [b]);
    h.cmd('kick', 'findes-ikke');
  });

  test('gone fra inbox fjerner spilleren', () => {
    const h = setup();
    const [a] = [h.join('A'), h.join('B')];
    h.sync();
    h.engine.sync({}, { gone: [a] });
    assert.equal(h.pub().players.length, 1);
  });

  test('auto fra/til midt i faserne', () => {
    const h = setup({ bank: BIG });
    h.join('A');
    h.sync();
    h.cmd('start');
    const r = goTo(h, 'reveal');
    assert.ok(r.until > h.t);
    h.cmd('auto', false);
    assert.equal(h.pub().until, null);
    assert.equal(h.pub().settings.auto, false);
    h.wait(60000);
    assert.equal(h.pub().phase, 'reveal', 'venter på værten');
    h.cmd('auto', true);
    assert.ok(h.pub().until > h.t);
    h.cmd('auto'); // uden arg: skift
    assert.equal(h.pub().settings.auto, false);
    h.cmd('next');
    assert.notEqual(h.pub().phase, 'reveal');
    // scores
    const s = goTo(h, 'scores');
    assert.equal(s.until, null);
    h.cmd('auto', true);
    assert.equal(h.pub().until, h.t + TIMING.SCORES);
    h.wait(TIMING.SCORES);
    assert.equal(h.pub().phase, 'vote');
  });

  test('auto fra i priserne: next afslører én ad gangen', () => {
    const { h } = playGame({ mode: 'fest', length: 'kvik', n: 6, bank: SAMPLES, seed: 77, skill: 0.7, answerP: 0.3, fx: true });
    assert.ok(h.pub().awards.length >= 1, 'der burde være priser med 6 spillere');
    // Spil et nyt spil, stop i priserne
    h.cmd('again');
    h.cmd('start');
    const rnd = mulberry32(78);
    h.until((p) => {
      act(h, rnd, { answerP: 0.3, skill: 0.7, fx: true });
      return p.phase === 'awards';
    });
    h.cmd('auto', false);
    assert.equal(h.pub().until, null);
    const n = h.pub().awards.length;
    h.wait(30000);
    assert.equal(h.pub().awardNo, 1);
    for (let i = 2; i <= n; i += 1) {
      h.cmd('next');
      assert.equal(h.pub().awardNo, i);
    }
    h.cmd('auto', true);
    assert.equal(h.pub().until, h.t + TIMING.AWARD_EACH);
    h.wait(TIMING.AWARD_EACH);
    assert.equal(h.pub().phase, 'podium');
  });

  test('again → ny lobby med friske spørgsmål og 0 point', () => {
    const { h } = playGame({ mode: 'fest', length: 'kvik', n: 3, bank: BIG, seed: 88, answerP: 0.3 });
    const firstIds = h.engine.view().history.map((x) => x.id);
    h.cmd('again');
    const p = h.pub();
    assert.equal(p.phase, 'lobby');
    assert.equal(p.game, 2);
    assert.equal(p.seed, 'KXQT#2');
    assert.equal(p.players.length, 3);
    p.players.forEach((pl) => {
      assert.equal(pl.score, 0);
      assert.equal(pl.joker, true);
      assert.equal(pl.streak, 0);
    });
    const used = h.engine.usedIds();
    firstIds.forEach((id) => assert.ok(used.includes(id)));
    h.cmd('start');
    goTo(h, 'podium');
    const second = h.engine.view().history.map((x) => x.id);
    second.forEach((id) => assert.ok(!firstIds.includes(id), 'genbrugt: ' + id));
  });

  test('again virker kun fra podiet; end → podium', () => {
    const h = setup({ bank: BIG });
    h.join('A');
    h.sync();
    h.cmd('again');
    assert.equal(h.pub().game, 1);
    h.cmd('end');
    assert.equal(h.pub().phase, 'lobby');
    h.cmd('start');
    goTo(h, 'ask');
    h.cmd('end');
    const p = h.pub();
    assert.equal(p.phase, 'podium');
    assert.equal(p.podium.length, 1);
    assert.deepEqual(p.awards, []);
    checkPublic(p);
  });

  test('oplæser-tilstand (0 spillere): pick, ingen stilling/indsats/priser', () => {
    const h = setup({ bank: BIG });
    h.cmd('length', 'kvik');
    h.cmd('start');
    const v = goTo(h, 'vote');
    assert.equal(v.until, null, 'venter på værten');
    h.wait(60000);
    assert.equal(h.pub().phase, 'vote');
    h.cmd('pick', 'ukendt');
    assert.equal(h.pub().vote.winner, null);
    h.cmd('pick', v.vote.options[1]);
    assert.equal(h.pub().vote.winner, v.vote.options[1]);
    const phases = [];
    h.until((p) => {
      if (phases[phases.length - 1] !== p.phase) phases.push(p.phase);
      if (p.phase === 'vote' && p.until === null) h.cmd('pick', p.vote.options[0]);
      return p.phase === 'podium';
    });
    assert.ok(!phases.includes('scores') && !phases.includes('wager') && !phases.includes('awards'));
    const hist = h.engine.view().history;
    assert.equal(hist[hist.length - 1].final, true, 'finalen stilles som sidste spørgsmål');
  });

  test('ukendte kommandoer og skrald-argumenter kaster ikke', () => {
    const h = setup();
    ['zzz', null, undefined, 42, {}].forEach((c) => h.cmd(c, { x: 1 }));
    h.cmd('pick', null);
    h.cmd('length', { a: 1 });
    h.cmd('auto', 'ja');
    h.cmd('cats', ['sport', 'zzz']);
    assert.deepEqual(h.pub().settings.cats, ['sport']);
    checkPublic(h.pub());
  });
});

describe('engine: solo', () => {
  test('optakt 1500 ms, afstemning afgøres straks, auto fra, ingen priser', () => {
    const h = setup({ mode: 'solo', bank: BIG });
    const me = h.join('Mig');
    h.sync();
    const p0 = h.pub();
    assert.equal(p0.seed, 'SOLO#1');
    assert.equal(p0.settings.auto, false);
    h.cmd('start');
    const v = goTo(h, 'vote');
    assert.equal(v.until, null);
    h.set(me, { vote: { step: v.vote.step, cat: v.vote.options[0] } });
    h.sync();
    assert.equal(h.pub().vote.winner, v.vote.options[0]);
    const a = goTo(h, 'ask');
    assert.equal(a.ask.startsAt - a.at, SOLO_LEAD_IN);
    assert.equal(a.until, a.ask.endsAt);
    h.t = a.ask.endsAt;
    h.engine.tick();
    const r = h.pub();
    assert.equal(r.phase, 'reveal');
    assert.equal(r.until, null);
    assert.equal(r.players[0].away, false);
    // ctl ignoreres i solo
    h.set(me, { ctl: { id: 'x', cmd: 'next', key: HK } });
    h.sync();
    assert.equal(h.pub().phase, 'reveal');
  });
});

describe('engine: robusthed', () => {
  test('skrald i sync kaster aldrig', () => {
    const h = setup({ bank: BIG });
    const a = h.join('A');
    h.sync();
    const junk = [null, undefined, 0, 'x', [], [null, 1, 'a'], { x: null }, { y: 'z' }, { z: { in: 'zz' } }, { [a]: { in: { ans: 'x', vote: 5, joker: null, wager: [], fx: 'x', ctl: 7 } } }];
    junk.forEach((j) => h.engine.sync(j, { gone: 'x', polledAt: 'nu' }));
    h.engine.sync({ q: { pid: { evil: 1 }, name: 5 } });
    h.engine.sync({ ['x'.repeat(100)]: { name: 'lang', in: {} } });
    h.cmd('start');
    const p = goTo(h, 'ask');
    const ugly = [
      'tekst', 5.5, -1, 1e308, NaN, { choice: 'a' }, { lat: 1 }, [true, 'x', 3], { text: { a: 1 } },
      Array.from({ length: 5000 }, () => 1), { lat: 55, lon: 11, extra: 'x'.repeat(10000) },
    ];
    ugly.forEach((v, i) => {
      const pid = h.join('U' + i);
      h.sync();
      h.until((x) => h.t >= x.ask.startsAt);
      h.set(pid, { ans: { step: p.ask.step, value: v, t: 'langsomt' } });
    });
    h.sync();
    const r = goTo(h, 'reveal');
    checkPublic(r);
    assert.ok(JSON.stringify(r).length < 12000);
  });

  test('sanitizeValue pr. svarform', () => {
    const q = (type) => SAMPLES.find((x) => x.type === type);
    assert.equal(sanitizeValue(q('mc'), 2), 2);
    assert.equal(sanitizeValue(q('mc'), '2'), null);
    assert.deepEqual(sanitizeValue(q('pop'), 1), { choice: 1, popMs: null });
    assert.deepEqual(sanitizeValue(q('pop'), { choice: null, popMs: 1234.5 }), { choice: null, popMs: 1235 });
    assert.deepEqual(sanitizeValue(q('swipe'), [true, 'x', false]), [true, null, false]);
    assert.equal(sanitizeValue(q('slider'), Infinity), null);
    assert.deepEqual(sanitizeValue(q('order'), [0, 1.5, 2]), [0, null, 2]);
    assert.deepEqual(sanitizeValue(q('map'), { lat: 55.1234567, lon: 12 }), { lat: 55.12346, lon: 12 });
    assert.equal(sanitizeValue(q('wheel'), 13), 13);
    assert.deepEqual(sanitizeValue(q('pairs'), [3, null]), [3, null]);
    assert.deepEqual(sanitizeValue(q('letters'), 'abc'), { text: 'abc', solved: false });
    assert.equal(sanitizeValue({ type: 'zzz' }, 1), null);
  });

  test('ukendt svarform i banken og manglende mekanik kaster ikke', () => {
    const bank = BIG.map((q) => q);
    const h = setup({ bank });
    h.engine = createEngine({ mechanics: {}, questions: bank, categories: CATEGORIES, bankId: 'x', now: () => h.t, random: mulberry32(1), mode: 'fest', code: 'KXQT', hostKey: HK });
    h.join('A');
    h.sync();
    h.cmd('start');
    goTo(h, 'reveal');
    checkPublic(h.pub());
  });

  test('tom bank og bank uden finaler', () => {
    const h = setup({ bank: [] });
    h.join('A');
    h.sync();
    h.cmd('start');
    goTo(h, 'podium');
    const h2 = setup({ bank: makeBank({ n: 3, finals: 0 }) });
    h2.join('A');
    h2.sync();
    h2.cmd('start');
    goTo(h2, 'podium');
    assert.ok(h2.engine.view().history.some((x) => x.final), 'et mc-spørgsmål bruges som finale');
  });

  test('30 spillere: PublicState under 12 KB i alle faser', () => {
    let max = 0;
    const h = setup({ bank: BIG });
    for (let i = 0; i < 30; i += 1) h.join('Spiller med navn' + i);
    h.sync();
    h.cmd('length', 'kvik');
    h.cmd('start');
    const rnd = mulberry32(3);
    h.until((p) => {
      max = Math.max(max, JSON.stringify(p).length);
      act(h, rnd, { answerP: 0.5 });
      return p.phase === 'podium';
    });
    assert.ok(max < 12000, `størst: ${max} byte`);
  });

  test('ingen svar/stemmer/indsatser i PublicState, før de er afsløret', () => {
    const h = setup({ bank: BIG });
    const a = h.join('A');
    h.join('B');
    h.sync();
    h.cmd('start');
    const v = goTo(h, 'vote');
    h.set(a, { vote: { step: v.vote.step, cat: v.vote.options[0] } });
    h.sync();
    assert.equal(h.pub().vote.ballots, null);
    const p = goTo(h, 'ask');
    h.until((x) => h.t >= x.ask.startsAt);
    h.set(a, { ans: { step: p.ask.step, value: { text: 'HEMMELIGSVAR', solved: false }, t: 1 } });
    h.sync();
    assert.ok(!JSON.stringify(h.pub()).includes('HEMMELIGSVAR'));
  });

  test('fx: én hændelse pr. id, højst 3 pr. sekund, kun gyldige emoji', () => {
    const h = setup();
    const a = h.join('A');
    h.sync();
    h.engine.drain();
    h.set(a, { fx: [{ id: 'f1', kind: 'rocket' }, { id: 'f2', kind: 'emoji', e: '🥂' }, { id: 'f3', kind: 'emoji', e: 'BAD' }] });
    h.sync();
    h.sync();
    let ev = h.engine.drain().filter((e) => e.type === 'fx');
    assert.deepEqual(ev, [{ type: 'fx', pid: a, kind: 'rocket' }, { type: 'fx', pid: a, kind: 'emoji', e: '🥂' }]);
    h.set(a, { fx: Array.from({ length: 8 }, (_, i) => ({ id: 'g' + i, kind: 'rocket' })) });
    h.sync();
    ev = h.engine.drain().filter((e) => e.type === 'fx');
    assert.equal(ev.length, 1, 'to i samme sekund før, højst 3 pr. sekund');
    h.t += 1001;
    h.set(a, { fx: [{ id: 'h1', kind: 'rocket' }] });
    h.sync();
    assert.equal(h.engine.drain().filter((e) => e.type === 'fx').length, 1);
    // Efter restore: gamle fx-id'er giver ikke nye hændelser
    const e2 = h.make(h.engine.snapshot());
    e2.sync(JSON.parse(JSON.stringify(h.docs)), { polledAt: h.t });
    assert.equal(e2.drain().filter((e) => e.type === 'fx').length, 0);
  });

  test('hændelser: phase, answer, vote, wager', () => {
    const { h, events } = playGame({ mode: 'fest', length: 'kvik', n: 3, bank: SAMPLES, seed: 21, answerP: 0.3 });
    const types = new Set(events.map((e) => e.type));
    ['phase', 'join', 'answer', 'vote', 'wager'].forEach((t) => assert.ok(types.has(t), 'mangler ' + t));
    assert.ok(h);
  });
});

describe('engine: snapshot og restore', () => {
  test('i hver fase: snapshot → JSON → restore giver præcis samme spil', () => {
    const h = setup({ bank: BIG, seed: 9 });
    for (let i = 0; i < 5; i += 1) h.join();
    h.sync();
    h.cmd('length', 'kvik');
    h.cmd('start');
    const rnd = mulberry32(99);
    const tested = new Set();
    let last = '';
    h.until((p) => {
      act(h, rnd, { answerP: 0.2 });
      const key = p.phase + (p.vote && p.vote.winner ? '+' : '');
      if (key !== last) {
        last = key;
        tested.add(key);
        const json = JSON.stringify(h.engine.snapshot());
        const twin = h.make(json);
        assert.deepEqual(twin.public(), p, 'restore i ' + key);
        assert.deepEqual(twin.snapshot(), JSON.parse(json));
        assert.deepEqual(twin.view(), h.engine.view());
        // Begge kører videre med samme input og samme tilfældighed → identiske
        const r1 = mulberry32(h.t % 1000);
        const r2 = mulberry32(h.t % 1000);
        const a = h.make(json, { random: r1 });
        const b = h.make(json, { random: r2 });
        const t0 = h.t;
        for (let k = 0; k < 40; k += 1) {
          h.t += 500;
          const docs = JSON.parse(JSON.stringify(h.docs));
          a.sync(docs, { polledAt: h.t });
          b.sync(docs, { polledAt: h.t });
          a.tick();
          b.tick();
          if (k === 10) {
            a.command('next');
            b.command('next');
          }
        }
        assert.deepEqual(a.snapshot(), b.snapshot());
        h.t = t0;
      }
      return p.phase === 'podium';
    });
    ['lobby', 'intro', 'vote', 'vote+', 'round', 'ask', 'reveal', 'scores', 'wager', 'awards', 'podium']
      .filter((k) => k !== 'lobby')
      .forEach((k) => assert.ok(tested.has(k), 'ikke testet: ' + k));
  });

  test('genoptagelse efter 10 minutter fortsætter fornuftigt i alle faser', () => {
    const h = setup({ bank: BIG, seed: 4 });
    for (let i = 0; i < 3; i += 1) h.join();
    h.sync();
    h.cmd('length', 'kvik');
    h.cmd('start');
    const rnd = mulberry32(5);
    let last = '';
    h.until((p) => {
      act(h, rnd, { answerP: 0.2 });
      if (p.phase !== last) {
        last = p.phase;
        const snap = JSON.stringify(h.engine.snapshot());
        const saved = h.t;
        h.t += 10 * 60 * 1000;
        const e = h.make(snap);
        let prev = e.public();
        h.t += 1;
        e.tick();
        if (p.phase === 'ask' || p.phase === 'vote' || p.phase === 'wager') {
          // Regel 15: uden den første indbakke lukker en tidsfrist ikke (svarene kan ligge på serveren) …
          assert.equal(e.public().phase, p.phase, 'venter på første indbakke: ' + p.phase);
          assert.equal(e.public().step, prev.step);
          // … men så snart den er læst, går showet videre.
          e.sync(JSON.parse(JSON.stringify(h.docs)), { polledAt: h.t });
        }
        if (p.phase === 'ask') assert.notEqual(e.public().phase, 'ask', 'en overskredet deadline lukkes');
        if (p.phase !== 'lobby' && p.phase !== 'podium' && p.until !== null) {
          const np = e.public();
          const moved = np.phase !== prev.phase || np.awardNo !== prev.awardNo || (prev.vote && !prev.vote.winner && np.vote.winner);
          assert.ok(moved, 'fasen går videre: ' + p.phase);
        }
        prev = e.public();
        for (let k = 0; k < 20; k += 1) {
          h.t += 500;
          e.sync(JSON.parse(JSON.stringify(h.docs)), { polledAt: h.t });
          e.tick();
          checkPublic(e.public(), prev);
          prev = e.public();
        }
        h.t = saved;
      }
      return p.phase === 'podium';
    });
  });

  test('svar, stemmer og indsatser sendt, mens storskærmen var nede, tælles med efter restore', () => {
    // ASK: to spillere svarer rigtigt, mens storskærmen er væk; fristen udløber, før den er tilbage.
    const h = setup({ bank: BIG, seed: 21 });
    const [a, b] = [h.join('A'), h.join('B')];
    h.sync();
    h.cmd('length', 'kvik');
    h.cmd('auto', false);
    h.cmd('start');
    goTo(h, 'ask');
    const ask = h.pub().ask;
    const q = h.q(ask.id);
    const snap = JSON.stringify(h.engine.snapshot());
    h.t = ask.startsAt + 2000;
    h.set(a, { ans: { step: ask.step, value: fakeValue(q.type, q, mulberry32(1), 1), t: 2000 } });
    h.set(b, { ans: { step: ask.step, value: fakeValue(q.type, q, mulberry32(2), 1), t: 2000 } });
    h.t = ask.endsAt + TIMING.GRACE + 60 * 1000; // storskærmen kommer først tilbage et minut for sent
    const e = h.make(snap);
    e.tick();
    e.tick();
    assert.equal(e.public().phase, 'ask', 'lukker ikke, før indbakken er læst');
    e.sync(JSON.parse(JSON.stringify(h.docs)), { polledAt: h.t });
    assert.equal(e.public().phase, 'reveal');
    const res = e.public().reveal.results;
    assert.notEqual(res[a].value, null, 'A\'s svar er talt med');
    assert.notEqual(res[b].value, null, 'B\'s svar er talt med');
    assert.ok(res[a].pts > 0 && res[b].pts > 0, 'begge får point');

    // Uden net: efter RESTORE_WAIT lukker fristen alligevel (showet må aldrig hænge).
    const e2 = h.make(snap);
    e2.tick();
    assert.equal(e2.public().phase, 'ask');
    h.t += RESTORE_WAIT - 1;
    e2.tick();
    assert.equal(e2.public().phase, 'ask');
    h.t += 2;
    e2.tick();
    assert.equal(e2.public().phase, 'reveal', 'nødudgangen lukker efter RESTORE_WAIT');

    // VOTE: en stemme afgivet under nedetiden afgør afstemningen (ikke tilfældigheden).
    const v = setup({ bank: BIG, seed: 22 });
    const [x, y] = [v.join('X'), v.join('Y')];
    v.sync();
    v.cmd('length', 'kvik');
    v.cmd('start');
    goTo(v, 'vote');
    const vote = v.pub().vote;
    const vsnap = JSON.stringify(v.engine.snapshot());
    const want = vote.options[vote.options.length - 1];
    v.set(x, { vote: { step: vote.step, cat: want } });
    v.set(y, { vote: { step: vote.step, cat: want } });
    v.t = v.pub().until + 30 * 1000;
    const ve = v.make(vsnap);
    ve.tick();
    assert.equal(ve.public().vote.winner, null, 'afgør ikke, før indbakken er læst');
    ve.sync(JSON.parse(JSON.stringify(v.docs)), { polledAt: v.t });
    assert.equal(ve.public().vote.winner, want);

    // Solo har ingen indbakke og venter ikke.
    const so = setup({ bank: BIG, seed: 23, mode: 'solo' });
    so.join('Mig');
    so.sync();
    so.cmd('start');
    goTo(so, 'ask');
    const ssnap = JSON.stringify(so.engine.snapshot());
    so.t = so.pub().ask.endsAt + 1;
    const se = so.make(ssnap);
    se.tick();
    assert.equal(se.public().phase, 'reveal');
  });

  test('ugyldigt snapshot eller andet rum ignoreres', () => {
    const h = setup();
    for (const bad of ['{ikke json', 42, { sv: 99 }, { sv: 1, code: 'ZZZZ', mode: 'fest', phase: 'ask', players: {}, settings: {}, step: 1, game: 1 }, null]) {
      const e = h.make(bad);
      assert.equal(e.public().phase, 'lobby');
    }
    const ok = setup();
    ok.join('A');
    ok.sync();
    ok.cmd('start');
    const snap = ok.engine.snapshot();
    const solo = createEngine({ mechanics: MECHANICS, questions: SAMPLES, categories: CATEGORIES, mode: 'solo', code: 'KXQT', restore: snap, now: () => ok.t });
    assert.equal(solo.public().phase, 'lobby', 'andet mode → nyt spil');
  });
});

describe('engine: fuzz', () => {
  test('tilfældige tider, rækkefølger, skrald og kommandoer — invarianterne holder', () => {
    for (let seed = 1; seed <= 12; seed += 1) {
      const rnd = mulberry32(seed * 101);
      const h = setup({ bank: seed % 2 ? SAMPLES : BIG, seed, mode: seed % 5 === 0 ? 'solo' : 'fest' });
      const n = Math.floor(rnd() * 9);
      for (let i = 0; i < n; i += 1) h.join();
      h.sync();
      h.cmd('length', Object.keys(LENGTHS)[Math.floor(rnd() * 2)]);
      h.cmd('start');
      let prev = h.pub();
      for (let k = 0; k < 4000 && h.pub().phase !== 'podium'; k += 1) {
        h.t += Math.floor(rnd() * 1500);
        const r = rnd();
        if (r < 0.02) h.join();
        else if (r < 0.03) {
          const pids = Object.keys(h.docs);
          if (pids.length) h.cmd('kick', pids[Math.floor(rnd() * pids.length)]);
        } else if (r < 0.06) {
          const pids = Object.keys(h.docs);
          if (pids.length) {
            const pid = pids[Math.floor(rnd() * pids.length)];
            if (h.absent.has(pid)) h.absent.delete(pid);
            else h.absent.add(pid);
          }
        } else if (r < 0.08) h.cmd(['next', 'auto', 'pick', 'length', 'again', 'end', 'start'][Math.floor(rnd() * 7)], rnd() < 0.5 ? undefined : CATS[0]);
        else if (r < 0.1) {
          const pids = Object.keys(h.docs);
          if (pids.length) h.set(pids[0], { ans: { step: h.pub().step + Math.floor(rnd() * 3) - 1, value: [rnd(), 'x', null][Math.floor(rnd() * 3)], t: rnd() * 1e5 } });
        }
        act(h, rnd, { answerP: 0.15, fx: true });
        const polled = h.t - Math.floor(rnd() * 3000);
        if (rnd() < 0.8) h.sync(polled);
        if (rnd() < 0.9) h.engine.tick();
        const p = h.pub();
        checkPublic(p, prev);
        prev = p;
        if (p.phase === 'podium' && rnd() < 0.3) {
          h.cmd('again');
          h.cmd('start');
        }
      }
    }
  });
});
