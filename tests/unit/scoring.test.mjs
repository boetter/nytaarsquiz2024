// Point, stime, joker, finale og placering (site/js/game/scoring.js).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  round10, questionPoints, streakBonus, scoreAnswer, wagerMax, clampWager, finalPoints, rankPlayers, rankMap, move,
} from '../../site/js/game/scoring.js';

const T = 20000;

describe('scoring: formlen 750·acc + 250·acc·(1 − t/T), afrundet til 10', () => {
  const table = [
    // acc, t, forventet
    [1, 0, 1000],
    [1, T, 750],
    [1, T / 2, 880], // 875 → 880 (halve op)
    [0.5, 0, 500],
    [0.5, T, 380], // 375 → 380
    [0.5, T / 2, 440], // 437,5 → 440
    [0.8, 4000, 760], // 600 + 0,8·250·0,8 = 600 + 160
    [0.2, 0, 200],
    [0.33, 10000, 290], // 247,5 + 41,25 = 288,75 → 290
    [0, 0, 0],
    [0, T, 0],
  ];
  for (const [acc, t, want] of table) {
    test(`acc ${acc}, t ${t} → ${want}`, () => {
      assert.equal(questionPoints(acc, t, T), want);
    });
  }
  test('t klemmes til 0 … T, null = hele tiden', () => {
    assert.equal(questionPoints(1, -500, T), 1000);
    assert.equal(questionPoints(1, T * 3, T), 750);
    assert.equal(questionPoints(1, null, T), 750);
  });
  test('skrald-acc giver 0 og over 1 klemmes', () => {
    assert.equal(questionPoints(NaN, 0, T), 0);
    assert.equal(questionPoints(undefined, 0, T), 0);
    assert.equal(questionPoints(2, 0, T), 1000);
    assert.equal(questionPoints(-1, 0, T), 0);
  });
  test('round10', () => {
    assert.equal(round10(874.9), 870);
    assert.equal(round10(875), 880);
    assert.equal(round10(0), 0);
  });
});

describe('scoring: stime', () => {
  const want = { 0: 0, 1: 0, 2: 0, 3: 50, 4: 100, 5: 150, 6: 200, 7: 200, 8: 200 };
  for (const k of Object.keys(want)) {
    test(`stime ${k} → bonus ${want[k]}`, () => assert.equal(streakBonus(Number(k)), want[k]));
  }
  test('rigtigt øger stimen, forkert nulstiller', () => {
    let streak = 0;
    const bonuses = [];
    for (let i = 0; i < 8; i += 1) {
      const r = scoreAnswer({ acc: 1, correct: true, t: T, T, streak, joker: false });
      streak = r.streak;
      bonuses.push(r.bonus);
      assert.equal(r.pts, 750 + r.bonus);
    }
    assert.deepEqual(bonuses, [0, 0, 50, 100, 150, 200, 200, 200]);
    const miss = scoreAnswer({ acc: 0.5, correct: false, t: T, T, streak, joker: false });
    assert.equal(miss.streak, 0);
    assert.equal(miss.bonus, 0);
    assert.equal(miss.pts, 380);
  });
});

describe('scoring: joker', () => {
  test('(point + bonus) × 2', () => {
    const r = scoreAnswer({ acc: 1, correct: true, t: 0, T, streak: 2, joker: true });
    assert.equal(r.streak, 3);
    assert.equal(r.bonus, 100);
    assert.equal(r.pts, (1000 + 50) * 2);
  });
  test('joker på 0 point er stadig 0', () => {
    assert.equal(scoreAnswer({ acc: 0, correct: false, t: 0, T, streak: 5, joker: true }).pts, 0);
  });
});

describe('scoring: finalen', () => {
  test('wagerMax: altid mindst 500', () => {
    assert.equal(wagerMax(0), 500);
    assert.equal(wagerMax(499), 500);
    assert.equal(wagerMax(4321), 4321);
    assert.equal(wagerMax(NaN), 500);
  });
  test('clampWager: klemning og skrald', () => {
    assert.equal(clampWager(-5, 500), 0);
    assert.equal(clampWager(9999, 500), 500);
    assert.equal(clampWager(250.4, 500), 250);
    assert.equal(clampWager('300', 500), 0);
    assert.equal(clampWager(null, 500), 0);
    assert.equal(clampWager(Infinity, 500), 0);
  });
  test('+indsats ved rigtigt, −indsats ved forkert, aldrig under 0', () => {
    assert.deepEqual(finalPoints(true, 400, 1000), { pts: 400, score: 1400 });
    assert.deepEqual(finalPoints(false, 400, 1000), { pts: -400, score: 600 });
    assert.deepEqual(finalPoints(false, 500, 200), { pts: -200, score: 0 });
    assert.deepEqual(finalPoints(true, 500, 0), { pts: 500, score: 500 });
    assert.deepEqual(finalPoints(false, 0, 300), { pts: 0, score: 300 });
  });
});

describe('scoring: placering', () => {
  test('delte pladser 1, 1, 3 og ankomst afgør rækkefølgen', () => {
    const r = rankPlayers([
      { pid: 'c', score: 500, joinedAt: 3 },
      { pid: 'a', score: 900, joinedAt: 2 },
      { pid: 'b', score: 900, joinedAt: 1 },
      { pid: 'd', score: 100, joinedAt: 0 },
      { pid: 'e', score: 100, joinedAt: 5 },
    ]);
    assert.deepEqual(r.map((x) => x.pid), ['b', 'a', 'c', 'd', 'e']);
    assert.deepEqual(r.map((x) => x.rank), [1, 1, 3, 4, 4]);
  });
  test('alle lige → alle nr. 1; tom liste', () => {
    const r = rankPlayers([{ pid: 'x', score: 0 }, { pid: 'y', score: 0 }, { pid: 'z', score: 0 }]);
    assert.deepEqual(r.map((x) => x.rank), [1, 1, 1]);
    assert.deepEqual(rankPlayers([]), []);
  });
  test('originalen røres ikke; rankMap', () => {
    const list = [{ pid: 'a', score: 1 }, { pid: 'b', score: 2 }];
    rankPlayers(list);
    assert.equal(list[0].pid, 'a');
    assert.deepEqual(rankMap(list), { a: 2, b: 1 });
  });
  test('move', () => {
    assert.equal(move(5, 3), 2);
    assert.equal(move(1, 4), -3);
    assert.equal(move(2, 2), 0);
    assert.equal(move(undefined, 2), 0);
  });
});
