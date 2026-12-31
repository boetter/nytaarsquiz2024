// "Det hele" (alle spørgsmål) og pausen: ingen spørgsmål springes over, og et gemt spil kan åbnes
// igen dage senere med samme spillere, point og rækkefølge.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createEngine, CLAIM_AFTER } from '../../site/js/game/engine.js';
import { TIMING, LENGTHS, AVATARS, viewMark } from '../../site/js/game/protocol.js';
import { availableLengths, lengthText, questionCount } from '../../site/js/game/lengths.js';
import { nextRoundSize, allOptions } from '../../site/js/game/deck.js';
import { MECHANICS } from '../../site/js/mechanics/index.js';
import { CATEGORIES, CATEGORY_GROUPS } from '../../site/data/categories.js';
import { QUESTIONS } from '../../site/data/questions.js';
import { mulberry32 } from '../../site/js/lib/rng.js';

const T0 = 1_800_000_000_000;
const DAY = 24 * 3600 * 1000;
const CATS = CATEGORIES.map((c) => c.id);
const FAMILY = CATEGORY_GROUPS.find((g) => g.id === 'family').cats;

function game(o = {}) {
  const h = { t: T0, docs: {}, pubs: [] };
  h.make = (restore, extra) => createEngine({
    mechanics: MECHANICS, questions: o.questions || QUESTIONS, categories: CATEGORIES, bankId: 'b', now: () => h.t,
    random: mulberry32(o.seed || 7), mode: 'fest', code: 'KXQT', hostKey: 'noegle', used: [], restore, ...(extra || {}),
  });
  h.engine = h.make();
  h.pub = () => h.engine.public();
  h.cmd = (c, a) => h.engine.command(c, a);
  h.join = (pid, name) => {
    h.docs[pid] = { pid, name, avatar: AVATARS[0], joinedAt: h.t, seenAt: h.t, in: {} };
  };
  h.sync = () => h.engine.sync(JSON.parse(JSON.stringify(h.docs)), { polledAt: h.t });
  /** Alle vågne mobiler giver lyd fra sig, stemmer og svarer (lige pid'er rigtigt). */
  h.play = () => {
    const p = h.pub();
    for (const pid in h.docs) {
      if (h.docs[pid].asleep) continue;
      h.docs[pid].seenAt = h.t;
      if (p.phase === 'vote' && p.vote && !p.vote.winner) h.docs[pid].in.vote = { step: p.vote.step, cat: p.vote.options[0] };
      if (p.phase === 'ask' && h.t >= p.ask.startsAt) {
        const q = QUESTIONS.find((x) => x.id === p.ask.id);
        const right = q.type === 'mc' ? q.answer : q.type === 'pop' ? { choice: q.answer, popMs: 900 } : 0;
        h.docs[pid].in.ans = { step: p.ask.step, value: right, t: 1500 };
      }
    }
    h.sync();
    h.engine.tick();
  };
  h.until = (pred, max = 60 * 60 * 1000, step = 500) => {
    const end = h.t + max;
    while (!pred(h.pub())) {
      if (h.t > end) throw new Error('timeout i ' + h.pub().phase);
      h.t += step;
      h.play();
    }
    return h.pub();
  };
  return h;
}
const scores = (p) => Object.fromEntries(p.players.map((x) => [x.name.toLowerCase(), x.score]).sort());

/** Spil hele vejen med "Videre" (uden spillere går det hurtigt). */
function rush(h, stop = 5000) {
  const rounds = [];
  for (let i = 0; i < stop && h.pub().phase !== 'podium'; i += 1) {
    const p = h.pub();
    if (p.phase === 'round' && !rounds.some((r) => r.no === p.round.no)) rounds.push({ no: p.round.no, of: p.round.of, cat: p.round.cat, n: p.round.qOf });
    h.t += 1000;
    if (p.phase === 'vote' && !p.vote.winner) h.cmd('pick', p.vote.options[i % p.vote.options.length]);
    else h.cmd('next');
  }
  return rounds;
}

describe('Det hele', () => {
  test('hvert spørgsmål i banken stilles præcis én gang, og finalen er det sidste', () => {
    for (const seed of [1, 2, 3]) {
      const h = game({ seed });
      h.cmd('length', 'alt');
      assert.equal(h.pub().settings.length, 'alt');
      h.cmd('start');
      const rounds = rush(h);
      const ids = h.engine.view().history.map((x) => x.id);
      assert.equal(ids.length, QUESTIONS.length);
      assert.equal(new Set(ids).size, QUESTIONS.length);
      assert.equal(h.engine.view().history.at(-1).final, true);
      // Antallet af runder er kendt fra start, og ingen runde er for lang eller kun ét spørgsmål.
      assert.ok(rounds.every((r) => r.of === rounds.length), 'antallet af runder skiftede undervejs');
      assert.ok(rounds.every((r) => r.n >= 2 && r.n <= LENGTHS.alt.perRound), JSON.stringify(rounds.map((r) => r.n)));
      // Emnerne skifter: aldrig samme kategori to gange i træk.
      rounds.forEach((r, i) => i && assert.notEqual(r.cat, rounds[i - 1].cat, `runde ${r.no}`));
    }
  });

  test('kan også spilles med få kategorier, men vælges ikke af sig selv, når andet er muligt', () => {
    assert.deepEqual(availableLengths(QUESTIONS, FAMILY.slice(0, 2)), ['alt']);
    assert.ok(!availableLengths(QUESTIONS, [CATS[0]]).includes('alt'));
    const h = game();
    h.cmd('cats', FAMILY);
    h.cmd('length', 'maraton'); // for langt til de fire små
    assert.notEqual(h.pub().settings.length, 'alt');
    h.cmd('cats', FAMILY.slice(0, 2));
    assert.equal(h.pub().settings.length, 'alt');
    h.cmd('start');
    rush(h);
    assert.equal(h.engine.view().history.length, questionCount(QUESTIONS, FAMILY.slice(0, 2)));
    assert.equal(lengthText('alt', QUESTIONS, CATS), QUESTIONS.length + ' spørgsmål');
    assert.equal(lengthText('klassisk', QUESTIONS, CATS), 'ca. 30 min.');
  });

  test('runderne i en kategori er lige store', () => {
    const split = (n) => {
      const out = [];
      for (let left = n; left > 0; left -= out.at(-1)) out.push(nextRoundSize(left, 6));
      return out;
    };
    assert.deepEqual(split(16), [6, 5, 5]);
    assert.deepEqual(split(7), [4, 3]);
    assert.deepEqual(split(6), [6]);
    assert.deepEqual(split(0), []);
    assert.deepEqual(allOptions({ cats: ['a'], questions: [{ id: 'x', cat: 'a' }], asked: [], perRound: 6, last: 'a' }), ['a']);
  });
});

describe('pause', () => {
  test('midt i et spørgsmål: spørgsmålet og facit spilles færdigt, så begynder pausen', () => {
    const h = game();
    h.join('p1', 'Alfred');
    h.sync();
    h.cmd('start');
    h.until((p) => p.phase === 'ask');
    h.cmd('pause');
    assert.equal(h.pub().phase, 'ask');
    assert.equal(h.pub().pausing, true);
    h.cmd('pause'); // fortrudt
    assert.equal(h.pub().pausing, false);
    h.cmd('pause');
    h.cmd('pause', true); // to tryk fra fjernbetjeningen er stadig én pause
    assert.equal(h.pub().pausing, true);
    h.until((p) => p.phase === 'reveal');
    const p = h.until((x) => x.phase !== 'reveal');
    assert.equal(p.phase, 'pause');
    assert.deepEqual(p.pause, { from: 'reveal', done: 1, of: null });
    assert.equal(p.until, null);
    const before = JSON.stringify(scores(p));
    h.t += 3 * 3600 * 1000;
    h.engine.tick();
    assert.equal(h.pub().phase, 'pause', 'uret må ikke røre en pause');
    h.cmd('next', { mark: viewMark(h.pub()) });
    assert.equal(h.pub().phase, 'ask');
    assert.equal(h.pub().round.qNo, 2);
    assert.equal(JSON.stringify(scores(h.pub())), before);
  });

  test('uden auto går pausen også i gang af sig selv efter facit', () => {
    const h = game();
    h.cmd('auto', false);
    h.cmd('start');
    h.until((p) => p.phase === 'vote');
    h.cmd('next');
    h.until((p) => p.phase === 'ask');
    h.cmd('pause');
    h.until((p) => p.phase === 'pause', 3 * 60 * 1000);
  });

  test('fra hver fase: Fortsæt begynder scenen forfra med friske frister og intet tabt', () => {
    for (const from of ['intro', 'vote', 'round', 'scores', 'wager']) {
      const h = game();
      h.join('p1', 'Alfred');
      h.join('p2', 'Hugo');
      h.sync();
      h.cmd('cats', CATS.filter((c) => !FAMILY.includes(c))); // hele runder, så antallet er kendt
      h.cmd('length', 'kvik');
      h.cmd('start');
      const at = h.until((p) => p.phase === from);
      const rounds = at.round && at.round.no;
      h.cmd('pause');
      assert.equal(h.pub().phase, 'pause', from);
      assert.equal(h.pub().pause.from, from);
      h.t += 5 * DAY;
      h.play();
      h.cmd('next');
      const p = h.pub();
      assert.equal(p.phase, from === 'intro' || from === 'scores' ? 'vote' : from, from);
      assert.ok(p.until > h.t + 5000, from + ': fristen er frisk');
      assert.deepEqual(scores(p), scores(at), from);
      if (rounds && from !== 'scores') assert.equal(p.round.no, rounds, from);
      h.until((x) => x.phase === 'podium');
      assert.equal(h.engine.view().history.length, 13, from);
    }
  });

  test('der er intet at holde pause fra i lobbyen, ved priserne og på podiet', () => {
    const h = game();
    h.cmd('pause');
    assert.equal(h.pub().phase, 'lobby');
    h.cmd('start');
    h.cmd('pause');
    h.cmd('end');
    assert.equal(h.pub().phase, 'podium');
    assert.equal(h.pub().pause, null);
    h.cmd('pause');
    assert.equal(h.pub().phase, 'podium');
  });

  test('gemt, lukket og åbnet igen to uger senere: hele banken bliver spillet, og pointene holder', () => {
    let h = game();
    h.join('p1', 'Alfred');
    h.join('p2', 'Hugo');
    h.sync();
    h.cmd('length', 'alt');
    h.cmd('start');
    const seen = [];
    let sessions = 0;
    for (const stopAt of [20, 90, 200]) {
      h.until((p) => p.phase === 'reveal' && h.engine.view().history.length >= stopAt, 12 * 3600 * 1000, 2000);
      h.cmd('pause');
      const p = h.until((x) => x.phase === 'pause');
      const snap = JSON.stringify(h.engine.snapshot());
      assert.ok(snap.length < 300_000, 'to spilleres gemte spil fylder ' + snap.length);
      assert.equal(p.pause.of, QUESTIONS.length);
      assert.equal(p.pause.done, h.engine.view().history.length);
      const kept = scores(p);
      h.t += 14 * DAY;
      h.engine = h.make(snap, { pauseOnRestore: true });
      assert.equal(h.pub().phase, 'pause');
      assert.ok(h.pub().players.every((x) => x.away));
      h.play();
      assert.deepEqual(scores(h.pub()), kept);
      assert.ok(h.pub().players.every((x) => !x.away));
      h.cmd('next');
      sessions += 1;
    }
    h.until((p) => p.phase === 'podium', 12 * 3600 * 1000, 2000);
    h.engine.view().history.forEach((x) => seen.push(x.id));
    assert.equal(sessions, 3);
    assert.equal(seen.length, QUESTIONS.length);
    assert.equal(new Set(seen).size, QUESTIONS.length);
  });

  test('lukket midt i et spørgsmål uden at trykke pause: spørgsmålet stilles forfra, ingen får nul for det', () => {
    const h = game();
    h.join('p1', 'Alfred');
    h.sync();
    h.cmd('start');
    h.until((p) => p.phase === 'reveal');
    const p = h.until((x) => x.phase === 'ask' && x.round.qNo === 2);
    const snap = h.engine.snapshot();
    h.t += 3 * DAY;
    h.engine = h.make(snap, { pauseOnRestore: true });
    assert.equal(h.pub().phase, 'pause');
    assert.equal(h.pub().pause.done, 1);
    assert.equal(h.pub().ask, null);
    h.play();
    h.cmd('next');
    assert.equal(h.pub().ask.id, p.ask.id);
    assert.ok(h.pub().ask.step > p.ask.step, 'gamle svar må ikke tælle');
    assert.ok(h.pub().ask.startsAt > h.t);
    assert.deepEqual(scores(h.pub()), scores(p));
    // Et almindeligt F5 kører videre uden pause.
    assert.equal(h.make(snap).public().phase, 'ask');
  });

  test('spørgsmål fra et andet spil i mellemtiden er stadig husket som brugt', () => {
    const h = game();
    h.cmd('start');
    h.until((p) => p.phase === 'ask' || (p.phase === 'vote' && (h.cmd('next'), false)));
    const own = h.pub().ask.id;
    const e = h.make(h.engine.snapshot(), { used: ['andet-spil', own] });
    assert.deepEqual(e.usedIds().slice().sort(), ['andet-spil', own].sort());
  });
});

describe('samme gæst på en ny mobil', () => {
  function paused() {
    const h = game();
    h.join('gammel', 'Alfred');
    h.join('hugo', 'Hugo');
    h.sync();
    h.cmd('start');
    h.until((p) => p.phase === 'scores');
    h.cmd('pause');
    return h;
  }

  test('samme navn overtager plads, point og historik efter en lang pause', () => {
    const h = paused();
    const before = scores(h.pub());
    const right = h.engine.view().history.map((x) => x.results.gammel);
    assert.ok(before.alfred > 0);
    h.docs.gammel.asleep = true;
    h.t += DAY;
    h.join('ny', ' alfred ');
    h.play();
    assert.deepEqual(scores(h.pub()), before);
    assert.equal(h.pub().players.length, 2);
    assert.ok(h.pub().players.some((p) => p.pid === 'ny' && !p.away));
    assert.deepEqual(h.engine.view().history.map((x) => x.results.ny), right);
    // Vågner den gamle mobil, bliver der ikke to af samme gæst.
    h.docs.gammel.asleep = false;
    h.play();
    assert.equal(h.pub().players.length, 2);
    h.cmd('next');
    h.until((p) => p.phase === 'podium');
    assert.ok(scores(h.pub()).alfred > before.alfred);
  });

  test('to gæster med samme navn er to gæster, når den første er vågen eller kun lige er gået', () => {
    for (const gap of [0, TIMING.AWAY_AFTER + 5000, CLAIM_AFTER - 5000]) {
      const h = paused();
      h.docs.gammel.asleep = true;
      h.t += gap;
      h.join('ny', 'Alfred');
      h.play();
      assert.equal(h.pub().players.length, 3, String(gap));
      assert.equal(h.pub().players.find((p) => p.pid === 'ny').score, 0);
    }
  });
});
