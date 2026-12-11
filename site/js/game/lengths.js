// Samme valgmuligheder i lobbyen og på værtens mobil.
import { LENGTHS } from './protocol.js';
import { maxRounds } from './deck.js';

export function availableLengths(questions, cats) {
  if (!cats || !cats.length) return Object.keys(LENGTHS);
  if (cats.length === 1) return [];
  return Object.values(LENGTHS)
    .filter((l) => maxRounds(questions, cats, l.perRound) >= l.rounds)
    .map((l) => l.id);
}
