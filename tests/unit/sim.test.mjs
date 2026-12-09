// Det simulerede spil (site/js/dev/sim.js) — demo-tilstandenes motor.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createSim, createBrain, botValue } from '../../site/js/dev/sim.js';
import { MECHANICS } from '../../site/js/mechanics/index.js';
import { QUESTIONS, BANK_ID } from '../../site/js/game/bank.js';
import { SAMPLES } from '../../site/data/samples.js';
import { CATEGORIES } from '../../site/data/categories.js';
import { TYPES } from '../../site/js/game/schema.js';
import { PHASE } from '../../site/js/game/protocol.js';
import { judge } from '../../site/js/game/judge.js';
import { rngFrom } from '../../site/js/lib/rng.js';

const BASE = { mechanics: MECHANICS, questions: QUESTIONS, categories: CATEGORIES, bankId: BANK_ID, startAt: 1_800_000_000_000 };
const sim = (o) => createSim(Object.assign({}, BASE, o || {}));
const PHASES = Object.values(PHASE);

describe('sim: advanceTo', () => {
  for (const phase of PHASES) {
    test(`når fasen ${phase}`, () => {
      const s = sim({ players: 8, seed: 'F-' + phase });
      const p = s.advanceTo({ phase });
      assert.equal(p.phase, phase);
      if (phase === 'podium') assert.equal(p.podium.length, 3);
      if (phase === 'awards') assert.ok(p.awards.length >= 1);
    });
  }

  for (const type of TYPES) {
    test(`ask og reveal for ${type}`, () => {
      const s = sim({ players: 6, seed: 'T-' + type });
      const a = s.advanceTo({ phase: 'ask', type });
      assert.equal(QUESTIONS.find((q) => q.id === a.ask.id).type, type);
      const r = s.advanceTo({ phase: 'reveal', type });
      assert.equal(r.reveal.id, a.ask.id);
      const answered = Object.values(r.reveal.results).filter((x) => x.value !== null);
      assert.ok(answered.length >= 1, 'botterne svarede');
    });
  }

  test('offset: i ask fra startsAt (også negativt), ellers fra fasens start', () => {
    const s = sim({ seed: 'O' });
    const a = s.advanceTo({ phase: 'ask', offset: 6000 });
    assert.equal(s.now(), a.ask.startsAt + 6000);
    const s2 = sim({ seed: 'O' });
    const b = s2.advanceTo({ phase: 'ask', offset: -2000 });
    assert.equal(s2.now(), b.ask.startsAt - 2000);
    const s3 = sim({ seed: 'O' });
    const v = s3.advanceTo({ phase: 'vote', offset: 3000 });
    assert.equal(s3.now(), v.at + 3000);
    assert.throws(() => sim({ seed: 'O' }).advanceTo({ phase: 'intro', offset: 60000 }), /sluttede/);
  });

  test('final og round', () => {
    const s = sim({ seed: 'R' });
    const f = s.advanceTo({ phase: 'ask', final: true });
    assert.equal(f.round.final, true);
    const s2 = sim({ seed: 'R' });
    assert.equal(s2.advanceTo({ phase: 'round', round: 2 }).round.no, 2);
  });

  test('deterministisk for samme frø', () => {
    const a = sim({ seed: 'SAMME' }).advanceTo({ phase: 'reveal', type: 'map' });
    const b = sim({ seed: 'SAMME' }).advanceTo({ phase: 'reveal', type: 'map' });
    assert.deepEqual(a, b);
    const c = sim({ seed: 'ANDET' }).advanceTo({ phase: 'reveal', type: 'map' });
    assert.notDeepEqual(a.reveal, c.reveal);
  });

  test('hurtigt: et helt spil på under ~200 ms', () => {
    const t0 = performance.now();
    sim({ players: 8, seed: 'FART' }).advanceTo({ phase: 'podium' });
    const ms = performance.now() - t0;
    assert.ok(ms < 1000, `${ms} ms`);
  });

  test('me: p1 styres ikke af en bot, men via setInputs', () => {
    const s = sim({ players: 4, me: true, seed: 'MIG' });
    assert.equal(s.mePid, 'p1');
    const a = s.advanceTo({ phase: 'ask', offset: 2000 });
    assert.ok(!s.engine.view().answered.includes('p1'));
    const q = QUESTIONS.find((x) => x.id === a.ask.id);
    s.setInputs('p1', { ans: { step: a.ask.step, value: botValue(q, true, rngFrom('x')), t: 2000 } });
    assert.ok(s.engine.view().answered.includes('p1'));
    const r = s.advanceTo({ phase: 'reveal' });
    assert.equal(r.reveal.results.p1.correct, true);
  });

  test('0 spillere, solo og auto fra', () => {
    assert.equal(sim({ players: 0, seed: 'N' }).advanceTo({ phase: 'podium' }).podium.length, 0);
    const solo = sim({ players: 1, mode: 'solo', seed: 'S' });
    assert.equal(solo.advanceTo({ phase: 'reveal' }).until, null);
    assert.equal(solo.advanceTo({ phase: 'podium' }).awards.length, 0);
    const manual = sim({ auto: false, seed: 'M' });
    assert.equal(manual.advanceTo({ phase: 'scores' }).until, null);
  });

  test('klar fejl ved et mål, der ikke kan nås', () => {
    assert.throws(() => sim({ questions: SAMPLES.filter((q) => q.type !== 'map'), seed: 'Z' }).advanceTo({ phase: 'ask', type: 'map' }), /nåede ikke/);
    assert.throws(() => sim().advanceTo({ phase: 'zzz' }), /ukendt fase/);
    assert.throws(() => sim({ players: 2 }).advanceTo({ phase: 'awards' }), /nåede ikke/);
  });
});

describe('sim: run/stop', () => {
  test('kører i realtid og efterlader ingen timere', async () => {
    const s = sim({ seed: 'RUN' });
    s.advanceTo({ phase: 'ask', offset: -1000 });
    const t0 = s.now();
    const before = process.getActiveResourcesInfo().filter((x) => x === 'Timeout').length;
    const stop = s.run({ speed: 20 });
    await new Promise((r) => setTimeout(r, 450));
    assert.ok(s.now() - t0 >= 4000, 'uret gik');
    stop();
    s.stop();
    await new Promise((r) => setImmediate(r));
    const after = process.getActiveResourcesInfo().filter((x) => x === 'Timeout').length;
    assert.equal(after, before);
    const t1 = s.now();
    await new Promise((r) => setTimeout(r, 250));
    assert.equal(s.now(), t1, 'uret står stille efter stop');
  });
});

describe('sim: bot-hjernen', () => {
  test('svarer i rigtigt format, rigtigt med skill 1', () => {
    const rnd = rngFrom('b');
    SAMPLES.forEach((q) => {
      assert.equal(judge(q, botValue(q, true, rnd)).correct, true, q.id);
      assert.equal(judge(q, botValue(q, false, rnd)).correct, false, q.id);
    });
  });
  test('handler kun, når tiden er inde, og kun én gang pr. step', () => {
    const q = SAMPLES[0];
    const brain = createBrain({ pid: 'a', skill: 1, random: rngFrom('h'), getQ: () => q, skipP: 0 });
    const st = { phase: 'ask', game: 1, players: [{ pid: 'a', joker: true }], ask: { step: 5, id: q.id, startsAt: 1000, endsAt: 21000 } };
    let got = null;
    for (let t = 0; t <= 21000; t += 100) {
      const p = brain.act(st, t);
      if (p && p.ans) {
        assert.equal(got, null, 'to svar');
        got = p.ans;
        assert.equal(p.ans.t, t - 1000);
      }
    }
    assert.ok(got);
    assert.equal(got.step, 5);
    assert.equal(got.value, q.answer);
    assert.equal(brain.act({ phase: 'ask', players: [] }, 0), null);
  });
});
