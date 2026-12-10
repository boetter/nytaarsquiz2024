// SPØRGSMÅLSBANKEN — Nytårsquiz 2026.
//
// Spørgsmålene bor i én fil pr. kategori i data/questions/. Her samles de til én liste.
// Formatet står i js/game/schema.js; tjek banken med `npm run validate`.
// Vil du rette eller tilføje et spørgsmål, så gør det i kategoriens fil — id'er skal være unikke
// og må ikke genbruges til et andet spørgsmål (mobilerne husker, hvilke de har set).

import politik from './questions/politik.js';
import sport from './questions/sport.js';
import kultur from './questions/kultur.js';
import royal from './questions/royal.js';
import penge from './questions/penge.js';
import verden from './questions/verden.js';
import natur from './questions/natur.js';
import skaevt from './questions/skaevt.js';

export const QUESTIONS = [].concat(politik, sport, kultur, royal, penge, verden, natur, skaevt);
