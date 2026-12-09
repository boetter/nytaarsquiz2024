// Spar på kaldene, når showet står stille: storskærmens inbox-tempo (tv/runtime.js)
// og "der sker noget"-mærket (protocol.js: liveMark).
import test from 'node:test';
import assert from 'node:assert/strict';
import { pollInterval, IDLE_SLOW, IDLE_SLOWER, IDLE_FORGOTTEN } from '../../site/js/tv/runtime.js';
import { liveMark } from '../../site/js/game/protocol.js';

test('storskærmen henter i fuldt tempo, mens der er liv', () => {
  assert.equal(pollInterval('lobby', 0), 1200);
  assert.equal(pollInterval('lobby', IDLE_SLOW), 1200);
  assert.equal(pollInterval('ask', 0), 800);
  assert.equal(pollInterval('reveal'), 2500); // uden idleMs: som før
  assert.equal(pollInterval('podium', 1000), 2500);
});

test('en lobby eller et podie uden liv hentes sjældnere — trin for trin', () => {
  for (const phase of ['lobby', 'intro', 'reveal', 'scores', 'awards', 'podium']) {
    assert.equal(pollInterval(phase, IDLE_SLOW + 1), 4000, phase);
    assert.equal(pollInterval(phase, IDLE_SLOWER + 1), 8000, phase);
    assert.equal(pollInterval(phase, IDLE_FORGOTTEN + 1), 60000, phase);
  }
  // En glemt storskærm koster højst 1.440 kald i døgnet (≈ 0,3 kreditter) mod 72.000 i fuldt tempo
  assert.ok((24 * 3600 * 1000) / pollInterval('lobby', IDLE_FORGOTTEN + 1) <= 1440);
});

test('faser med nedtælling kører altid i fuldt tempo', () => {
  for (const phase of ['vote', 'round', 'ask', 'wager']) {
    assert.ok(pollInterval(phase, IDLE_FORGOTTEN * 2) <= 900, phase);
  }
});

test('liveMark: ændrer sig ved ny fase, ny spiller og værtens valg — ikke når en mobil sover', () => {
  const base = {
    phase: 'lobby', step: 0, at: 1000, game: 1,
    settings: { length: 'klassisk', auto: true, cats: [] },
    players: [{ pid: 'a', name: 'A', score: 0, rank: 1, away: false }, { pid: 'b', name: 'B', score: 0, rank: 1, away: false }],
  };
  const m = liveMark(base);
  const with_ = (patch) => liveMark({ ...base, ...patch });
  // ikke liv: en mobil falder i søvn, point og rækkefølge flytter sig
  assert.equal(with_({ players: [{ ...base.players[0], away: true }, base.players[1]] }), m);
  assert.equal(with_({ players: [{ ...base.players[1], score: 500 }, base.players[0]] }), m);
  // liv
  assert.notEqual(with_({ phase: 'intro' }), m);
  assert.notEqual(with_({ step: 1 }), m);
  assert.notEqual(with_({ at: 2000 }), m);
  assert.notEqual(with_({ game: 2 }), m);
  assert.notEqual(with_({ settings: { ...base.settings, length: 'kvik' } }), m);
  assert.notEqual(with_({ settings: { ...base.settings, auto: false } }), m);
  assert.notEqual(with_({ players: base.players.concat([{ pid: 'c' }]) }), m);
  assert.notEqual(with_({ players: [base.players[0]] }), m);
  // tåler en tilstand uden spillere/indstillinger — og et rum, der endnu ingen tilstand har
  assert.equal(typeof liveMark({ phase: 'lobby', step: 0, at: 0, game: 0 }), 'string');
  assert.equal(liveMark(null), '');
  assert.equal(liveMark(undefined), '');
});
