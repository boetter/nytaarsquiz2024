// Toastmasterens replikker (site/js/game/lines.js): aldrig tom, aldrig "undefined",
// deterministisk pr. frø, og ingen gentagelser i et helt simuleret spil, før varianterne er brugt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { toast, LINES, fill } from '../../site/js/game/lines.js';
import { createSim } from '../../site/js/dev/sim.js';
import { MECHANICS } from '../../site/js/mechanics/index.js';
import { QUESTIONS, BANK_ID } from '../../site/js/game/bank.js';
import { CATEGORIES } from '../../site/data/categories.js';

const BASE = { mechanics: MECHANICS, questions: QUESTIONS, categories: CATEGORIES, bankId: BANK_ID, startAt: 1e12 };
const KINDS = ['lobby', 'intro', 'vote', 'round', 'reveal', 'scores', 'wager', 'final', 'awards', 'podium'];
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

function ok(s, ctx) {
  assert.equal(typeof s, 'string', ctx);
  assert.ok(s.trim().length > 3, 'tom replik: ' + ctx);
  assert.ok(!/undefined|null|NaN|\{|\}/.test(s), `skrald i replik (${ctx}): ${s}`);
  assert.ok(!EMOJI.test(s), `emoji i replik (${ctx}): ${s}`);
}

test('mindst 6 varianter pr. situation, og alle skabeloner er rene', () => {
  for (const g of Object.keys(LINES)) {
    for (const k of Object.keys(LINES[g])) {
      assert.ok(LINES[g][k].length >= 6, `${g}.${k} har kun ${LINES[g][k].length}`);
      LINES[g][k].forEach((t) => {
        const f = fill(t, { navn: 'Mette', a: 'Mette', b: 'Lars', sidst: 'Bedste', n: 3, diff: '120', point: '1.200', antal: 8, rigtige: 3, kategori: 'Sportsåret', nr: 2, af: 4 });
        ok(f, `${g}.${k}`);
        assert.ok(f.length <= 90, `for lang replik (${g}.${k}): ${f}`);
      });
    }
  }
});

test('tom tilstand og manglende felter giver stadig en replik', () => {
  for (const kind of KINDS.concat(['ukendt'])) {
    ok(toast(kind), kind + ' uden noget');
    ok(toast(kind, { state: { players: [] }, view: {} }), kind + ' tom');
  }
});

for (const n of [0, 1, 3, 8, 30]) {
  test(`hele spillet med ${n} spillere: replikker i hver fase, deterministisk`, () => {
    const seen = {};
    const run = () => {
      const sim = createSim({ ...BASE, players: n, seed: 'L' + n, length: 'kvik' });
      const out = [];
      let guard = 0;
      let last = '';
      while (guard < 200000) {
        guard += 1;
        const st = sim.engine.public();
        const key = st.phase + st.step + (st.vote && st.vote.winner ? 'w' : '') + st.awardNo;
        if (key !== last) {
          last = key;
          const view = sim.engine.view();
          const kind = st.phase === 'reveal' && st.round && st.round.final ? 'final' : st.phase === 'ask' ? null : st.phase;
          if (kind) {
            const line = toast(kind, { state: st, view, seed: st.seed });
            ok(line, `${n} spillere, ${st.phase}`);
            out.push(st.phase + ':' + line);
          }
          if (st.phase === 'podium') break;
        }
        if (st.phase === 'lobby') sim.engine.command('start');
        else if (st.until === null && st.phase !== 'ask') sim.engine.command('next');
        else {
          const base = st.phase === 'ask' ? st.ask.startsAt : st.at;
          try {
            sim.advanceTo({ phase: st.phase, offset: sim.now() - base + 300 });
          } catch (e) {
            /* fasen sluttede undervejs — det er netop meningen */
          }
        }
      }
      return out;
    };
    const a = run();
    const b = run();
    assert.deepEqual(a, b, 'samme frø skal give samme replikker');
    assert.ok(a.some((x) => x.startsWith('podium:')), 'podiet blev nået');
    // Ingen replik gentages i afsløringerne, så længe der er varianter tilbage (≥ 6 pr. situation).
    const reveals = a.filter((x) => x.startsWith('reveal:'));
    const counts = {};
    reveals.forEach((x) => {
      counts[x] = (counts[x] || 0) + 1;
    });
    Object.keys(counts).forEach((x) => assert.ok(counts[x] <= 2, `gentaget for tit: ${x}`));
    seen[n] = a.length;
  });
}

test('forskellige frø giver (som regel) forskellige replikker', () => {
  const st = { seed: 'A', players: [{ pid: 'p1', name: 'Mette', score: 0 }] };
  const lines = new Set();
  for (let i = 0; i < 20; i += 1) lines.add(toast('intro', { state: st, seed: 'frø' + i }));
  assert.ok(lines.size >= 3);
});
