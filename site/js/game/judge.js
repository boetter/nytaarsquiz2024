// ============================================================================
// BEDØMMELSEN af et svar — ét sted, så storskærm, mobil, solo og tests er enige.
//
// Ren logik uden DOM (kører også i Node). Svarformerne skriver IKKE deres egen
// bedømmelse: `defineMechanic` (mechanics/contract.js) hænger `judge` og
// `answerText` herfra på hver svarform.
//
// Formatet på `value` pr. svarform står i protocol.js / byggebriefen:
//   mc       indeks i q.options (ikke den blandede position)
//   pop      { choice: indeks | null, popMs: ms til proppen sprang }
//   swipe    [true|false|null, …] pr. kort i q.cards-rækkefølge
//   slider   tallet
//   order    indeks i q.items i spillerens rækkefølge (top → bund)
//   map      { lat, lon }
//   wheel    måned 1–12
//   pairs    [indeks i q.right | null, …] pr. plads i q.left
//   letters  { text, solved }
// ============================================================================

import { num, withUnit, monthName } from '../lib/format.js';

/** @typedef {import('../mechanics/contract.js').Judgement} Judgement */

/** Bedømmelsen af et manglende svar. */
export const NO_ANSWER = Object.freeze({ acc: 0, correct: false, label: 'Intet svar' });

/** Et svar tæller som "rigtigt" (stime, priser), når præcisionen er mindst så høj. */
export const CORRECT_FROM = 0.8;

/** Kort: inden for så mange km tæller nålen som "rigtig" (dog mindst spørgsmålets r0). */
export const MAP_CORRECT_KM = 40;
export const MAP_R0 = 15;
export const MAP_R1 = 150;

/** Årshjulet: point for at ramme præcis, én ved siden af, to ved siden af. */
export const WHEEL_ACC = Object.freeze([1, 0.5, 0.2]);

const EPS = 1e-9;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/**
 * Afstand i km mellem to punkter (storcirkel, haversine).
 * @param {number} lat1 @param {number} lon1 @param {number} lat2 @param {number} lon2
 */
export function distanceKm(lat1, lon1, lat2, lon2) {
  const R = 6371.0088;
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Præcision, der er 1 inden for `full`, falder lineært og er 0 fra `zero`. */
export function falloff(err, full, zero) {
  if (err <= full + EPS) return 1;
  if (err >= zero - EPS) return 0;
  return clamp01(1 - (err - full) / (zero - full));
}

/** Afstand mellem to måneder rundt på hjulet (0–6). */
export function monthDistance(a, b) {
  const d = Math.abs(a - b) % 12;
  return Math.min(d, 12 - d);
}

/** Sammenlign bogstavsvar uden hensyn til mellemrum og store/små bogstaver. */
export function normalizeLetters(text) {
  return String(text == null ? '' : text).toLocaleUpperCase('da-DK').replace(/[^A-ZÆØÅ]/g, '');
}

function choice(q, index) {
  if (!Number.isInteger(index) || index < 0 || index >= q.options.length) return NO_ANSWER;
  const correct = index === q.answer;
  return { acc: correct ? 1 : 0, correct, label: String(q.options[index]) };
}

const JUDGES = {
  mc(q, value) {
    return choice(q, value);
  },

  pop(q, value) {
    // Tåler også et rent indeks. Sprang proppen aldrig, er der intet valg.
    const index = value !== null && typeof value === 'object' ? value.choice : value;
    if (index === null || index === undefined) return { acc: 0, correct: false, label: 'Fik aldrig proppen af' };
    return choice(q, index);
  },

  swipe(q, value) {
    if (!Array.isArray(value)) return NO_ANSWER;
    const n = q.cards.length;
    let hits = 0;
    for (let i = 0; i < n; i += 1) if (typeof value[i] === 'boolean' && value[i] === q.cards[i].a) hits += 1;
    return { acc: hits / n, correct: hits === n, label: `${hits} af ${n}` };
  },

  slider(q, value) {
    if (!isNum(value)) return NO_ANSWER;
    const acc = falloff(Math.abs(value - q.answer), isNum(q.exact) ? q.exact : 0, q.tol);
    return { acc, correct: acc >= CORRECT_FROM - EPS, label: withUnit(value, q.unit) };
  },

  order(q, value) {
    const n = q.items.length;
    if (!Array.isArray(value) || value.length !== n) return NO_ANSWER;
    const pos = new Array(n).fill(-1);
    for (let k = 0; k < n; k += 1) {
      const idx = value[k];
      if (!Number.isInteger(idx) || idx < 0 || idx >= n || pos[idx] !== -1) return NO_ANSWER;
      pos[idx] = k;
    }
    let pairs = 0;
    let good = 0;
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        pairs += 1;
        if (pos[i] < pos[j]) good += 1;
      }
    }
    let inPlace = 0;
    for (let k = 0; k < n; k += 1) if (value[k] === k) inPlace += 1;
    const correct = good === pairs;
    // Rigtige par mod forkerte: 1 for den rigtige rækkefølge, 0 for tilfældig eller værre.
    // Men det, tavlen roser ("2 af 4 på plads"), skal altid give point: hver ring på
    // sin plads er mindst en halv andel værd.
    const byPairs = Math.max(0, (2 * good) / pairs - 1);
    return {
      acc: Math.max(byPairs, (0.5 * inPlace) / n),
      correct,
      label: correct ? 'Helt rigtig' : `${inPlace} af ${n} på plads`,
    };
  },

  map(q, value) {
    if (!value || !isNum(value.lat) || !isNum(value.lon)) return NO_ANSWER;
    const km = distanceKm(value.lat, value.lon, q.lat, q.lon);
    const r0 = isNum(q.r0) ? q.r0 : MAP_R0;
    const r1 = isNum(q.r1) ? q.r1 : MAP_R1;
    return {
      acc: falloff(km, r0, r1),
      // "Rigtigt" må aldrig give 0 point: grænsen er 40 km (mindst r0), men altid inden for r1.
      correct: km <= Math.max(MAP_CORRECT_KM, r0) && km < r1,
      label: km < 1 ? 'Lige i plet' : `${num(Math.round(km))} km fra`,
    };
  },

  wheel(q, value) {
    if (!Number.isInteger(value) || value < 1 || value > 12) return NO_ANSWER;
    const d = monthDistance(value, q.answer);
    return { acc: WHEEL_ACC[d] || 0, correct: d === 0, label: cap(monthName(value)) };
  },

  pairs(q, value) {
    if (!Array.isArray(value)) return NO_ANSWER;
    const n = q.left.length;
    let hits = 0;
    for (let i = 0; i < n; i += 1) if (value[i] === i) hits += 1;
    return { acc: hits / n, correct: hits === n, label: `${hits} af ${n}` };
  },

  letters(q, value) {
    if (!value || typeof value !== 'object') return NO_ANSWER;
    const guess = normalizeLetters(value.text);
    const correct = guess.length > 0 && guess === normalizeLetters(q.answer);
    return { acc: correct ? 1 : 0, correct, label: correct ? 'Løst' : 'Ikke løst' };
  },
};

const ANSWERS = {
  mc: (q) => String(q.options[q.answer]),
  pop: (q) => String(q.options[q.answer]),
  swipe(q) {
    const yes = q.cards.filter((c) => c.a).length;
    return `${yes} × ${(q.yes || 'Sandt').toLowerCase()}, ${q.cards.length - yes} × ${(q.no || 'Skrøne').toLowerCase()}`;
  },
  slider: (q) => withUnit(q.answer, q.unit),
  order: (q) => q.items.map((it) => it.t).join(' → '),
  map: (q) => String(q.place),
  wheel: (q) => cap(monthName(q.answer)),
  pairs: (q) => q.left.map((l, i) => `${l} – ${q.right[i]}`).join(' · '),
  letters: (q) => String(q.answer),
};

/**
 * Bedøm et svar.
 * @param {Object} q      spørgsmålet
 * @param {*} value       spillerens svar (null/undefined = intet svar)
 * @returns {Judgement}
 */
export function judge(q, value) {
  if (value === null || value === undefined) return NO_ANSWER;
  const fn = JUDGES[q.type];
  if (!fn) throw new Error(`Ukendt svarform "${q.type}"`);
  return fn(q, value);
}

/**
 * Facit som tekst (kort for de fleste svarformer; for Kransekagen og
 * Serpentinerne hele løsningen — den kan være lang, så lad den brydes).
 * @param {Object} q
 * @returns {string}
 */
export function answerText(q) {
  const fn = ANSWERS[q.type];
  if (!fn) throw new Error(`Ukendt svarform "${q.type}"`);
  return fn(q);
}

/** Har svarformen en bedømmelse her? (Bruges af defineMechanic.) */
export function hasJudge(type) {
  return Object.prototype.hasOwnProperty.call(JUDGES, type);
}
