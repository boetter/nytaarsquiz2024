// Personlige spørgsmål (own) og kildekravet i site/js/game/schema.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateQuestion } from '../../site/js/game/schema.js';
import { questionById } from '../../site/js/game/bank.js';

test('own erstatter src: enten en kilde eller familien selv, aldrig begge eller ingen', () => {
  const { src, ...q } = questionById('sport-07');
  assert.deepEqual(validateQuestion({ ...q, src }), []);
  assert.deepEqual(validateQuestion({ ...q, own: true }), []);
  assert.equal(validateQuestion(q).length, 1);
  assert.equal(validateQuestion({ ...q, src, own: true }).length, 1);
  assert.equal(validateQuestion({ ...q, src, own: 'ja' }).length, 1);
});
