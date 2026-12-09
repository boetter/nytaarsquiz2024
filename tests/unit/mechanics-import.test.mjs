// Alle ni svarformer kan importeres i Node og har det, motoren skal bruge.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { MECHANICS, questionMs, revealMs } from '../../site/js/mechanics/index.js';
import { TYPES } from '../../site/js/game/schema.js';
import { SAMPLES } from '../../site/data/samples.js';
import { judge } from '../../site/js/game/judge.js';
import { fakeValue } from '../../site/js/mechanics/stub.js';
import { mulberry32 } from '../../site/js/lib/rng.js';

describe('mechanics: import i Node', () => {
  for (const type of TYPES) {
    test(`${type} har judge/answerText/seconds/revealMs`, async () => {
      const mod = await import(`../../site/js/mechanics/${type}.js`);
      const m = mod.default;
      assert.ok(m, 'default-eksport mangler');
      assert.equal(m.type, type);
      assert.equal(MECHANICS[type], m);
      assert.equal(typeof m.judge, 'function');
      assert.equal(typeof m.answerText, 'function');
      assert.ok(Number.isFinite(m.seconds) && m.seconds > 0, 'seconds');
      assert.ok(Number.isFinite(m.revealMs) && m.revealMs >= 0, 'revealMs');
      assert.equal(typeof m.autoLock, 'boolean');
      assert.ok(m.name && m.icon && m.verb);
      for (const fn of ['Input', 'Stage', 'Reveal']) assert.equal(typeof m[fn], 'function', fn);
    });
  }

  test('judge på mekanikken er den fælles bedømmelse, og fakeValue giver gyldige svar', () => {
    const rnd = mulberry32(7);
    SAMPLES.forEach((q) => {
      const m = MECHANICS[q.type];
      for (let i = 0; i < 10; i += 1) {
        const v = fakeValue(q.type, q, rnd, 1);
        assert.deepEqual(m.judge(q, v), judge(q, v));
        // fakeValue "rammer" Raketten inden for 0,4 × tol (acc ≥ 0,6) — ikke nødvendigvis "rigtigt" (≥ 0,8).
        if (q.type === 'slider') assert.ok(m.judge(q, v).acc >= 0.6 - 1e-9, q.id);
        else assert.equal(m.judge(q, v).correct, true, `${q.id}: fakeValue med skill 1 skal være rigtigt`);
      }
      assert.ok(m.answerText(q).length > 0);
    });
  });

  test('questionMs / revealMs giver tal for alle eksempler', () => {
    SAMPLES.forEach((q) => {
      assert.ok(questionMs(q) >= 5000, q.id);
      assert.ok(revealMs(q) >= 0, q.id);
    });
  });
});
