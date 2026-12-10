// Adgang til spørgsmålsbanken + et fingeraftryk, så storskærm og mobiler kan
// opdage, hvis de har hentet forskellige udgaver af banken (PublicState.bank).

import { QUESTIONS } from '../../data/questions.js';
import { SAMPLES } from '../../data/samples.js';

export { QUESTIONS };

const byId = new Map(QUESTIONS.map((q) => [q.id, q]));
// Eksemplerne (id'er med "x-") bruges kun af udviklings-harness og tests; de kan slås op, men er ikke med i banken.
const sampleById = new Map(SAMPLES.map((q) => [q.id, q]));

/** @returns {Object|null} */
export function questionById(id) {
  return byId.get(id) || sampleById.get(id) || null;
}

function fingerprint(list) {
  let h = 2166136261;
  for (const q of list) {
    const s = JSON.stringify(q);
    for (let i = 0; i < s.length; i += 1) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
  }
  return `${list.length}-${(h >>> 0).toString(36)}`;
}

export const BANK_ID = fingerprint(QUESTIONS);
