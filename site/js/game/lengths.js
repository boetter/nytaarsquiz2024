// Samme valgmuligheder i lobbyen og på værtens mobil.
import { LENGTHS } from './protocol.js';
import { maxRounds } from './deck.js';
import { num } from '../lib/format.js';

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
    .filter((l) => maxRounds(questions, cats, l.perRound) >= (l.all ? 1 : l.rounds))
    .map((l) => l.id);
}

/** Antal spørgsmål i de valgte kategorier (finalen er ét af dem). */
export function questionCount(questions, cats) {
  return questions.filter((q) => !cats || !cats.length || cats.includes(q.cat)).length;
}

/** Kort tekst under en længde: "ca. 30 min." – eller "252 spørgsmål", når alt skal med. */
export function lengthText(id, questions, cats) {
  const l = LENGTHS[id] || LENGTHS.klassisk;
  return l.all ? num(questionCount(questions, cats)) + ' spørgsmål' : l.blurb.replace(/^hele året – /, '');
}
