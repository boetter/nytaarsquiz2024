// Årets priser (site/js/game/awards.js).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { computeAwards, awardCount, clarity, AWARD_DEFS } from '../../site/js/game/awards.js';

const MAPQ = { id: 'm1', type: 'map', lat: 57.72, lon: 10.58, place: 'Skagen', r0: 15, r1: 150 };
const SLQ = { id: 's1', type: 'slider', answer: 50, tol: 10, unit: '%' };
const MCQ = { id: 'c1', type: 'mc' };
const QS = { m1: MAPQ, s1: SLQ, c1: MCQ };
const getQ = (id) => QS[id] || null;

function res(o) {
  return Object.assign({ value: 0, acc: 0, correct: false, t: 10000, pts: 0, joker: false, rank: 1 }, o);
}

/** Lille, men komplet spil med fem spillere, hvor hver pris har en tydelig vinder. */
function scenario() {
  const players = [
    { pid: 'A', name: 'Anna', score: 9000, rank: 1, fx: 0 },
    { pid: 'B', name: 'Bo', score: 6000, rank: 2, fx: 40 },
    { pid: 'C', name: 'Carl', score: 4000, rank: 3, fx: 1 },
    { pid: 'D', name: 'Dorte', score: 3000, rank: 4, fx: 0 },
    { pid: 'E', name: 'Erik', score: 1000, rank: 5, fx: 2 },
  ];
  const history = [];
  for (let i = 0; i < 6; i += 1) {
    history.push({
      id: 'c1',
      type: 'mc',
      final: false,
      results: {
        A: res({ value: 0, correct: true, acc: 1, t: 1500 + i * 10, rank: 1 }),
        B: res({ value: 0, correct: i % 2 === 0, acc: 1, t: 9000, rank: 2 }),
        C: res({ value: 1, correct: false, t: 19000, rank: 3 }),
        D: res({ value: 0, correct: i > 1, acc: 1, t: 6000, rank: 4 }),
        E: res({ value: 0, correct: true, acc: 1, t: 2000, rank: 5 }),
      },
    });
  }
  history.push({
    id: 'm1',
    type: 'map',
    final: false,
    results: {
      A: res({ value: { lat: 57.7, lon: 10.6 }, acc: 1, correct: true }),
      B: res({ value: { lat: 55.0, lon: 12.0 }, acc: 0 }), // ca. 300 km væk
      C: res({ value: { lat: 57.5, lon: 10.4 }, acc: 0.9, correct: true }),
      D: res({ value: { lat: 56.5, lon: 9.5 }, acc: 0 }),
      E: res({ value: null, t: null }),
    },
  });
  history.push({
    id: 'c1',
    type: 'mc',
    final: true,
    results: { A: res({ correct: true }), B: res({}), C: res({}), D: res({}), E: res({}) },
  });
  return { players, history, wagers: { A: 500, B: 100, C: 0, D: 2400, E: 50 }, finalResults: { A: { correct: true }, D: { correct: false } }, getQ };
}

describe('awards', () => {
  test('awardCount: 0 under 3 spillere, 3 ved 3–4, 4 ved 5+', () => {
    assert.equal(awardCount(0), 0);
    assert.equal(awardCount(2), 0);
    assert.equal(awardCount(3), 3);
    assert.equal(awardCount(4), 3);
    assert.equal(awardCount(5), 4);
    assert.equal(awardCount(30), 4);
  });

  test('ingen priser under 3 spillere', () => {
    const sc = scenario();
    sc.players = sc.players.slice(0, 2);
    assert.deepEqual(computeAwards(sc), []);
  });

  test('højst én pris pr. spiller, vinderen får ingen, fire priser ved fem spillere', () => {
    const aw = computeAwards(scenario());
    assert.equal(aw.length, 4);
    const pids = aw.map((a) => a.pid);
    assert.equal(new Set(pids).size, pids.length);
    assert.ok(!pids.includes('A'), 'vinderen fik en pris');
    aw.forEach((a) => {
      assert.ok(a.id && a.emoji && a.title && a.text);
      assert.match(a.title, /^Årets /);
    });
  });

  test('tydeligste vinder vælges, og teksterne har dansk talformat', () => {
    const aw = computeAwards(scenario());
    const by = Object.fromEntries(aw.map((a) => [a.id, a]));
    // Bo sendte 40 raketter – suveræn fyrværker
    assert.equal(by.fyrvaerker && by.fyrvaerker.pid, 'B');
    assert.match(by.fyrvaerker.text, /40 raketter/);
    // Dorte satsede 2.400
    assert.equal(by.gambler && by.gambler.pid, 'D');
    assert.match(by.gambler.text, /2\.400 point/);
    assert.match(by.gambler.text, /tabte/);
    // Erik: hurtigste rigtige (A er vinder og udelukket)
    assert.equal(by.lynet && by.lynet.pid, 'E');
    assert.match(by.lynet.text, /2,0\ssek\./);
  });

  test('vinderen får en pris, hvis der ikke er andre kandidater', () => {
    const players = [
      { pid: 'A', score: 900, rank: 1, fx: 50 },
      { pid: 'B', score: 100, rank: 2, fx: 0 },
      { pid: 'C', score: 50, rank: 3, fx: 0 },
    ];
    const aw = computeAwards({ players, history: [], wagers: {}, getQ });
    assert.equal(aw.length, 1);
    assert.equal(aw[0].pid, 'A');
    assert.equal(aw[0].id, 'fyrvaerker');
  });

  test('vildfarelse på kort og skyder', () => {
    const players = [
      { pid: 'A', score: 900, rank: 1 },
      { pid: 'B', score: 100, rank: 2 },
      { pid: 'C', score: 50, rank: 3 },
    ];
    const history = [
      { id: 's1', type: 'slider', results: { A: res({ value: 50 }), B: res({ value: 95 }), C: res({ value: 70 }) } },
    ];
    const aw = computeAwards({ players, history, getQ });
    const v = aw.find((a) => a.id === 'vildfarelse');
    assert.ok(v);
    assert.equal(v.pid, 'B');
    assert.match(v.text, /95\s% – facit var 50\s%/);
    const def = AWARD_DEFS.find((d) => d.id === 'vildfarelse');
    const mapText = def.text({ kind: 'map', km: 1312.4, place: 'Skagen' });
    assert.match(mapText, /1\.312 km fra Skagen/);
  });

  test('stime og comeback', () => {
    const players = [
      { pid: 'A', score: 900, rank: 1 },
      { pid: 'B', score: 800, rank: 2 },
      { pid: 'C', score: 50, rank: 3 },
      { pid: 'D', score: 10, rank: 4 },
    ];
    const history = [];
    for (let i = 0; i < 7; i += 1) {
      history.push({
        id: 'c1',
        results: {
          A: res({ correct: i < 2, rank: 1, t: null }),
          B: res({ correct: i >= 1, rank: i < 4 ? 4 : 2, t: null }),
          C: res({ correct: false, rank: 2, t: null }),
          D: res({ correct: i === 3, rank: 3, t: null }),
        },
      });
    }
    const aw = computeAwards({ players, history, getQ });
    const by = Object.fromEntries(aw.map((a) => [a.id, a]));
    // B har både stime (6) og comeback (4 → 2): kun én af dem
    const bAwards = aw.filter((a) => a.pid === 'B');
    assert.equal(bAwards.length, 1);
    assert.equal(by.stime && by.stime.pid, 'B');
    assert.match(by.stime.text, /6 rigtige i træk/);
    const cb = AWARD_DEFS.find((d) => d.id === 'comeback');
    const list = cb.rank({ players, history, pids: players.map((p) => p.pid) });
    assert.deepEqual(list.map((e) => [e.pid, e.from, e.to]), [['B', 4, 2]]);
    assert.match(cb.text(list[0]), /Fra 4\.-pladsen til 2\.-pladsen/);
  });

  test('clarity', () => {
    assert.equal(clarity({ v: 10 }, { v: 5 }, true), 0.5);
    assert.equal(clarity({ v: 2 }, { v: 4 }, false), 0.5);
    assert.equal(clarity({ v: 3 }, { v: 3 }, true), 0);
    assert.equal(clarity({ v: 3 }, null, true), 0.6);
    assert.equal(clarity(null, null, true), -1);
  });

  test('robust over for tom historik og skrald', () => {
    const players = [{ pid: 'A', score: 0, rank: 1 }, { pid: 'B', score: 0, rank: 1 }, { pid: 'C', score: 0, rank: 1 }];
    assert.deepEqual(computeAwards({ players, history: [] }), []);
    assert.deepEqual(computeAwards({ players, history: [null, { results: null }, { id: 'zz', results: { A: null } }] }), []);
  });
});
