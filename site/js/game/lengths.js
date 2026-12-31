// Samme valgmuligheder i lobbyen og på værtens mobil.
import { LENGTHS } from './protocol.js';
import { maxRounds } from './deck.js';

/** En temarunde (én kategori) er højst så lang. */
export const THEME_QUESTIONS = 5;
const WORDS = ['Nul', 'Ét', 'To', 'Tre', 'Fire', 'Fem'];

/** Antal spørgsmål i en temarunde: fem, eller alt undtagen finalen i en lille kategori. */
export function themeQuestions(questions, cat) {
  return Math.max(0, Math.min(THEME_QUESTIONS, questions.filter((q) => q.cat === cat).length - 1));
}

/** 'Fem spørgsmål og en finale' */
export function themeText(questions, cat) {
  return WORDS[themeQuestions(questions, cat)] + ' spørgsmål og en finale';
}

export function availableLengths(questions, cats) {
  if (!cats || !cats.length) return Object.keys(LENGTHS);
  if (cats.length === 1) return [];
  return Object.values(LENGTHS)
    .filter((l) => maxRounds(questions, cats, l.perRound) >= l.rounds)
    .map((l) => l.id);
}
