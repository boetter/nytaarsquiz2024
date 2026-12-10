// Efterprøver bedømmelsen (site/js/game/judge.js) mod reglerne i BRIEF.md §6.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  judge, answerText, NO_ANSWER, CORRECT_FROM, distanceKm, falloff, monthDistance, normalizeLetters,
} from '../../site/js/game/judge.js';
import { SAMPLES } from '../../site/data/samples.js';
import { TYPES } from '../../site/js/game/schema.js';

const first = (type) => SAMPLES.find((q) => q.type === type);
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

const GARBAGE = [undefined, null, NaN, Infinity, -1, 99, 1.5, '0', '', 'abc', true, false, {}, [], [null], { lat: 'x' }, () => 1, Symbol.iterator];

describe('judge: alle svarformer', () => {
  test('alle ni typer har en eksempelopgave', () => {
    TYPES.forEach((t) => assert.ok(first(t), t));
  });
  test('intet svar → NO_ANSWER', () => {
    SAMPLES.forEach((q) => {
      assert.deepEqual(judge(q, null), NO_ANSWER);
      assert.deepEqual(judge(q, undefined), NO_ANSWER);
    });
  });
  test('skrald kaster aldrig og giver acc 0..1', () => {
    SAMPLES.forEach((q) => {
      GARBAGE.forEach((g) => {
        const j = judge(q, g);
        assert.ok(j.acc >= 0 && j.acc <= 1, `${q.type}: ${String(g)} → ${j.acc}`);
        assert.equal(typeof j.correct, 'boolean');
        assert.equal(typeof j.label, 'string');
      });
    });
  });
  test('answerText findes for alle', () => {
    SAMPLES.forEach((q) => assert.ok(answerText(q).length > 0, q.id));
  });
  test('ukendt type kaster (motoren fanger det)', () => {
    assert.throws(() => judge({ type: 'zzz' }, 1));
  });
});

describe('judge: mc og pop — 1/0', () => {
  const q = first('mc');
  test('mc rigtig/forkert', () => {
    assert.deepEqual(judge(q, q.answer), { acc: 1, correct: true, label: String(q.options[q.answer]) });
    const wrong = (q.answer + 1) % 4;
    assert.equal(judge(q, wrong).acc, 0);
    assert.equal(judge(q, wrong).correct, false);
    assert.equal(judge(q, 4).acc, 0);
  });
  test('pop med { choice, popMs }, rent indeks og aldrig sprunget', () => {
    const p = first('pop');
    assert.equal(judge(p, { choice: p.answer, popMs: 2000 }).correct, true);
    assert.equal(judge(p, p.answer).correct, true);
    const never = judge(p, { choice: null, popMs: null });
    assert.equal(never.acc, 0);
    assert.equal(never.label, 'Fik aldrig proppen af');
  });
});

describe('judge: swipe — andel rigtige kort, rigtigt = alle', () => {
  const q = first('swipe');
  const right = q.cards.map((c) => c.a);
  test('alle rigtige', () => {
    const j = judge(q, right);
    assert.equal(j.acc, 1);
    assert.equal(j.correct, true);
    assert.equal(j.label, `${q.cards.length} af ${q.cards.length}`);
  });
  test('én forkert, én ubesvaret', () => {
    const v = right.slice();
    v[0] = !v[0];
    v[1] = null;
    const j = judge(q, v);
    near(j.acc, (q.cards.length - 2) / q.cards.length);
    assert.equal(j.correct, false);
  });
});

describe('judge: slider — 1 inden for exact, lineært til 0 ved tol, rigtigt ved acc ≥ 0,8', () => {
  const base = { ...first('slider'), answer: 100, exact: 2, tol: 12, min: 0, max: 200, step: 1, unit: '' };
  test('præcis, inden for exact, halvvejs, ved tol, forbi tol', () => {
    assert.equal(judge(base, 100).acc, 1);
    assert.equal(judge(base, 102).acc, 1);
    assert.equal(judge(base, 98).acc, 1);
    near(judge(base, 107).acc, 0.5);
    assert.equal(judge(base, 112).acc, 0);
    assert.equal(judge(base, 150).acc, 0);
  });
  test('grænsen for "rigtigt" er acc ≥ 0,8', () => {
    assert.equal(CORRECT_FROM, 0.8);
    assert.equal(judge(base, 104).correct, true); // acc 0,8
    assert.equal(judge(base, 105).correct, false); // acc 0,7
  });
  test('uden exact: fuldt hus kun præcis', () => {
    const q = { ...base, exact: undefined };
    assert.equal(judge(q, 100).acc, 1);
    assert.ok(judge(q, 101).acc < 1);
  });
});

describe('judge: order — max(2·(rigtige par / alle par) − 1, ½·(på plads / antal))', () => {
  const q = first('order');
  const n = q.items.length;
  const pairs = (n * (n - 1)) / 2;
  test('rigtig rækkefølge', () => {
    const j = judge(q, q.items.map((_, i) => i));
    assert.equal(j.acc, 1);
    assert.equal(j.correct, true);
  });
  test('omvendt → kun den midterste (ved ulige antal) tæller; ét nabo-bytte → 1 − 2/par', () => {
    near(judge(q, q.items.map((_, i) => n - 1 - i)).acc, n % 2 ? 0.5 / n : 0);
    const v = q.items.map((_, i) => i);
    [v[0], v[1]] = [v[1], v[0]];
    const j = judge(q, v);
    near(j.acc, Math.max((2 * (pairs - 1)) / pairs - 1, (0.5 * (n - 2)) / n));
    assert.equal(j.correct, false);
  });
  test('"2 af 4 på plads" giver altid point, også når parrene går lige op', () => {
    const q4 = { type: 'order', items: [{ t: 'a' }, { t: 'b' }, { t: 'c' }, { t: 'd' }] };
    const j = judge(q4, [0, 3, 2, 1]);
    assert.equal(j.label, '2 af 4 på plads');
    near(j.acc, 0.25);
    assert.equal(j.correct, false);
    // Ingen på plads og flest par forkert: stadig 0.
    assert.equal(judge(q4, [3, 2, 1, 0]).acc, 0);
    assert.equal(judge(q4, [1, 0, 3, 2]).label, '0 af 4 på plads');
    near(judge(q4, [1, 0, 3, 2]).acc, 1 / 3);
  });
  test('ugyldige permutationer → intet svar', () => {
    assert.deepEqual(judge(q, [0, 0, 1, 2, 3].slice(0, n)), NO_ANSWER);
    assert.deepEqual(judge(q, [0, 1]), NO_ANSWER);
  });
});

describe('judge: map — 1 inden for r0, lineært til 0 ved r1, rigtigt ≤ 40 km', () => {
  const q = { ...first('map'), lat: 56.0, lon: 10.0, r0: 15, r1: 150 };
  // ca. 1 breddegrad = 111,2 km
  const north = (km) => ({ lat: q.lat + km / 111.195, lon: q.lon });
  test('afstande', () => {
    assert.equal(judge(q, north(0)).acc, 1);
    assert.equal(judge(q, north(14)).acc, 1);
    near(judge(q, north(82.5)).acc, 0.5, 0.01);
    assert.equal(judge(q, north(160)).acc, 0);
  });
  test('rigtigt ≤ 40 km', () => {
    assert.equal(judge(q, north(39)).correct, true);
    assert.equal(judge(q, north(41)).correct, false);
  });
  test('standardradier 15/150 km', () => {
    const d = { ...q, r0: undefined, r1: undefined };
    assert.equal(judge(d, north(14)).acc, 1);
    assert.equal(judge(d, north(151)).acc, 0);
  });
  test('distanceKm: København–Aarhus ≈ 157 km', () => {
    const km = distanceKm(55.676, 12.568, 56.157, 10.211);
    assert.ok(km > 150 && km < 165, String(km));
  });
});

describe('judge: wheel — præcis 1, én ved siden af 0,5, to 0,2, ellers 0', () => {
  const q = { ...first('wheel'), answer: 1 };
  test('rundt om årsskiftet', () => {
    assert.equal(judge(q, 1).acc, 1);
    assert.equal(judge(q, 1).correct, true);
    assert.equal(judge(q, 12).acc, 0.5);
    assert.equal(judge(q, 2).acc, 0.5);
    assert.equal(judge(q, 11).acc, 0.2);
    assert.equal(judge(q, 3).acc, 0.2);
    assert.equal(judge(q, 7).acc, 0);
    assert.equal(judge(q, 12).correct, false);
    assert.equal(judge(q, 13).acc, 0);
    assert.equal(monthDistance(12, 1), 1);
    assert.equal(monthDistance(6, 12), 6);
  });
});

describe('judge: pairs — andel rigtige par, rigtigt = alle', () => {
  const q = first('pairs');
  test('alle, halvdelen, ingen', () => {
    assert.equal(judge(q, [0, 1, 2, 3]).acc, 1);
    assert.equal(judge(q, [0, 1, 2, 3]).correct, true);
    assert.equal(judge(q, [0, 1, 3, 2]).acc, 0.5);
    assert.equal(judge(q, [null, null, null, null]).acc, 0);
    assert.equal(judge(q, [0, 1, 3, 2]).correct, false);
  });
});

describe('judge: letters — 1/0, løst', () => {
  const q = first('letters');
  test('store/små bogstaver og mellemrum er ligegyldige', () => {
    assert.equal(judge(q, { text: q.answer.toLowerCase(), solved: true }).correct, true);
    assert.equal(judge(q, { text: q.answer.split('').join(' '), solved: false }).acc, 1);
    assert.equal(judge(q, { text: q.answer.slice(1), solved: true }).acc, 0);
    assert.equal(judge(q, { text: '', solved: true }).correct, false);
    assert.equal(normalizeLetters('æ ø-å!'), 'ÆØÅ');
  });
});

describe('judge: hjælpere', () => {
  test('falloff', () => {
    assert.equal(falloff(0, 0, 10), 1);
    near(falloff(5, 0, 10), 0.5);
    assert.equal(falloff(10, 0, 10), 0);
    assert.equal(falloff(3, 3, 10), 1);
  });
});
