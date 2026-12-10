// ============================================================================
// POINT, STIME, JOKER, FINALE-INDSATS OG PLACERING — rene funktioner.
//
// Reglerne (FLOW.md §5, protocol.js → SCORING):
//   points = 750 × acc + 250 × acc × (1 − t/T), afrundet til nærmeste 10.
//   Stime: rigtigt → stime + 1, ellers 0. Bonus +50 pr. rigtig fra og med den
//   3. i træk, højst +200. Joker: (points + bonus) × 2.
//   Finalen: rigtigt +indsats, ellers −indsats; ingen kan ende under 0.
//   Placering: score faldende; lige mange point deler plads (1, 1, 3 …);
//   indbyrdes rækkefølge: tidligst ankommet først.
// ============================================================================

import { SCORING } from './protocol.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** Afrund til nærmeste 10 (halve rundes op). */
export function round10(x) {
  return Math.round(x / 10) * 10;
}

/**
 * Grundpoint + fartpoint for ét svar (uden stime og joker).
 * @param {number} acc  præcision 0..1
 * @param {number|null} t  svartid i ms (null/ugyldig = hele tiden)
 * @param {number} T    svartid i alt (ms)
 * @returns {number}
 */
export function questionPoints(acc, t, T) {
  const a = isNum(acc) ? clamp(acc, 0, 1) : 0;
  if (a <= 0) return 0;
  const total = isNum(T) && T > 0 ? T : 1;
  const tt = isNum(t) ? clamp(t, 0, total) : total;
  return round10(SCORING.BASE * a + SCORING.SPEED * a * (1 - tt / total));
}

/**
 * Stimebonus for en stime af given længde (stimen EFTER dette svar).
 * 1–2 → 0, 3 → 50, 4 → 100, 5 → 150, 6+ → 200.
 */
export function streakBonus(streak) {
  if (!isNum(streak) || streak < SCORING.STREAK_FROM) return 0;
  return Math.min(SCORING.STREAK_MAX, (streak - SCORING.STREAK_FROM + 1) * SCORING.STREAK_STEP);
}

/**
 * Point for et almindeligt spørgsmål.
 * @param {{acc:number, correct:boolean, t:number|null, T:number, streak:number, joker:boolean}} a
 *        streak = stimen FØR spørgsmålet
 * @returns {{pts:number, bonus:number, streak:number}}  bonus er inkl. jokerens fordobling
 */
export function scoreAnswer(a) {
  const streak = a.correct ? (a.streak || 0) + 1 : 0;
  const base = questionPoints(a.acc, a.t, a.T);
  const bonus = a.correct ? streakBonus(streak) : 0;
  const f = a.joker ? SCORING.JOKER_FACTOR : 1;
  return { pts: (base + bonus) * f, bonus: bonus * f, streak };
}

/** Højeste tilladte indsats i finalen. */
export function wagerMax(score) {
  return Math.max(isNum(score) ? Math.floor(score) : 0, SCORING.WAGER_MIN_MAX);
}

/** Klem en indsats til et helt tal 0 … max (skrald → 0). */
export function clampWager(amount, max) {
  if (!isNum(amount)) return 0;
  return clamp(Math.round(amount), 0, isNum(max) ? Math.max(0, Math.floor(max)) : 0);
}

/**
 * Finalens point.
 * @param {boolean} correct
 * @param {number} amount  indsatsen (klemt)
 * @param {number} score   scoren før finalen
 * @returns {{pts:number, score:number}}  pts = den faktiske ændring (kan være negativ, men aldrig under −score)
 */
export function finalPoints(correct, amount, score) {
  const s = isNum(score) ? score : 0;
  const a = isNum(amount) && amount > 0 ? Math.round(amount) : 0;
  const next = correct ? s + a : Math.max(0, s - a);
  return { pts: next - s, score: next };
}

/**
 * Sortér spillere efter placering og giv dem en plads.
 * Forventer objekter med { pid, score, joinedAt?, order? } — returnerer en NY liste
 * af { pid, score, rank } i placeringsrækkefølge (originalerne røres ikke).
 * Delte pladser: 1, 1, 3. Indbyrdes: joinedAt, så order, så pid.
 * @template {{pid:string, score:number, joinedAt?:number, order?:number}} P
 * @param {P[]} players
 * @returns {{pid:string, score:number, rank:number}[]}
 */
export function rankPlayers(players) {
  const list = (players || []).slice();
  list.sort((a, b) => {
    const sa = isNum(a.score) ? a.score : 0;
    const sb = isNum(b.score) ? b.score : 0;
    if (sb !== sa) return sb - sa;
    const ja = isNum(a.joinedAt) ? a.joinedAt : 0;
    const jb = isNum(b.joinedAt) ? b.joinedAt : 0;
    if (ja !== jb) return ja - jb;
    const oa = isNum(a.order) ? a.order : 0;
    const ob = isNum(b.order) ? b.order : 0;
    if (oa !== ob) return oa - ob;
    return a.pid < b.pid ? -1 : a.pid > b.pid ? 1 : 0;
  });
  const out = [];
  for (let i = 0; i < list.length; i += 1) {
    const score = isNum(list[i].score) ? list[i].score : 0;
    const rank = i > 0 && out[i - 1].score === score ? out[i - 1].rank : i + 1;
    out.push({ pid: list[i].pid, score, rank });
  }
  return out;
}

/** pid → plads. */
export function rankMap(players) {
  const m = {};
  rankPlayers(players).forEach((r) => {
    m[r.pid] = r.rank;
  });
  return m;
}

/**
 * Ændring i placering: +2 = to pladser op. Ukendt før-plads → 0.
 * @param {number|undefined} before
 * @param {number} after
 */
export function move(before, after) {
  if (!isNum(before) || !isNum(after)) return 0;
  return before - after;
}
