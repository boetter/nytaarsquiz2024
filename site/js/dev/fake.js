// Falske data til harnessen: spillere, svar, resultater og lange grænse-spørgsmål.
import { SAMPLES } from '../../data/samples.js';
import { QUESTIONS } from '../../data/questions.js';
import { LIMITS } from '../game/schema.js';
import { AVATARS, PLAYER_COLORS, SCORING } from '../game/protocol.js';
import { getMechanic } from '../mechanics/index.js';
import { fakeValue } from '../mechanics/stub.js';
import { rngFrom } from '../lib/rng.js';
import { askMs } from '../ui/shells.js';

export const NAMES = [
  'Mette', 'Lars', 'Bedste', 'Onkel Kaj', 'Sofie', 'Mikkel', 'Freja', 'Søren', 'Tante Bodil', 'Jens',
  'Ida', 'Kasper', 'Nanna', 'Morfar', 'Lone', 'Emil', 'Line', 'Rasmus', 'Signe', 'Jonas',
  'Anne-Sofie', 'Peter', 'Maja', 'Hans Henrik', 'Karen', 'Ole', 'Camilla', 'Frederik', 'Astrid', 'Niels',
];

/**
 * @param {number} n
 * @returns {import('../game/protocol.js').PlayerPublic[]}
 */
export function makePlayers(n) {
  const r = rngFrom('players');
  const out = [];
  for (let i = 0; i < n; i += 1) {
    out.push({
      pid: 'p' + (i + 1),
      name: NAMES[i % NAMES.length],
      avatar: AVATARS[(i * 7) % AVATARS.length],
      color: PLAYER_COLORS[i % PLAYER_COLORS.length].name,
      score: Math.round(r() * 60) * 50,
      rank: 0,
      streak: Math.floor(r() * 4),
      joker: r() < 0.5,
      away: n > 3 && i === n - 2 && n % 2 === 0,
    });
  }
  out.sort((a, b) => b.score - a.score);
  out.forEach((p, i) => { p.rank = i + 1; });
  return out;
}

const FILL = 'Mette og Lars diskuterede længe, om Bedste virkelig havde ret, da hun påstod, at Onkel Kaj engang vandt en hel gris i bankospil i Skærbæk forsamlingshus, mens fyrværkeriet allerede knaldede over havnen og alle ventede på midnat og kransekagen';

/** Tekst på præcis n tegn (til grænsetest). */
export function textOf(n, start = '') {
  let s = start;
  while (s.length < n) s += (s ? ' ' : '') + FILL;
  return s.slice(0, n - 1).replace(/\s$/, 'e') + '.';
}
const qText = (n) => textOf(n).slice(0, n - 1) + '?';

/**
 * Lav en "lang" udgave af et spørgsmål med tekster ved grænserne i LIMITS.
 * @param {Object} base
 * @param {string} [variant] 'quote' | 'emoji'
 */
export function longVersion(base, variant) {
  const q = JSON.parse(JSON.stringify(base));
  q.id = base.id + '-lang' + (variant ? '-' + variant : '');
  q.q = qText(LIMITS.q);
  q.fact = textOf(LIMITS.fact);
  if (q.options) {
    q.options = q.options.map((o, i) => textOf(LIMITS.option - i, ['Svarmulighed ', 'Endnu en mulighed ', 'Den tredje ', 'Og den fjerde '][i]));
    delete q.quote;
    delete q.emoji;
    if (variant === 'quote') q.quote = textOf(LIMITS.quote);
    if (variant === 'emoji') q.emoji = '🦆👶🦢🎆🍾';
  }
  if (q.cards) {
    q.cards = Array.from({ length: 6 }, (_, i) => ({ t: textOf(LIMITS.card - i * 3, `Kort ${i + 1}: `), a: i % 3 !== 1, why: textOf(LIMITS.why) }));
    q.yes = 'Det er sandt';
    q.no = 'Ren skrøne';
  }
  if (q.items) q.items = q.items.map((it, i) => ({ t: textOf(LIMITS.orderText - i), note: textOf(LIMITS.orderNote) }));
  if (q.left) {
    q.left = q.left.map((t, i) => textOf(LIMITS.pairText - i, `${i + 1} `));
    q.right = q.right.map((t, i) => textOf(LIMITS.pairText - i, `${'ABCD'[i]} `));
  }
  if (q.place) q.place = textOf(LIMITS.place);
  if (q.hint) q.hint = textOf(LIMITS.hint);
  return q;
}

/** Alle spørgsmål af en type (eksempler + lange varianter + de rigtige fra banken). */
export function questionsOfType(type) {
  const list = SAMPLES.filter((q) => q.type === type);
  if (!list.length) return [];
  const out = list.slice();
  out.push(longVersion(list[0]));
  if (type === 'mc') {
    out.push(longVersion(list[0], 'quote'));
    out.push(longVersion(list[0], 'emoji'));
  }
  for (const q of QUESTIONS) if (q.type === type && !out.some((x) => x.id === q.id)) out.push(q);
  return out;
}

/** Find spørgsmål ud fra type og id ('long', 'long-quote', 'long-emoji' er genveje). */
export function findQuestion(type, id) {
  const list = questionsOfType(type);
  if (!list.length) return null;
  if (!id) return list[0];
  if (id === 'long') return longVersion(list[0]);
  if (id === 'long-quote' || id === 'long-emoji') return longVersion(list[0], id.slice(5));
  return list.find((q) => q.id === id) || SAMPLES.find((q) => q.id === id) || QUESTIONS.find((q) => q.id === id) || list[0];
}

/** Point efter reglerne i protocol.js. */
export function pointsFor(acc, t, T, streak = 0, joker = false) {
  let pts = SCORING.BASE * acc + SCORING.SPEED * acc * (1 - Math.min(1, (t || T) / T));
  let bonus = 0;
  if (acc > 0 && streak >= SCORING.STREAK_FROM) bonus = Math.min(SCORING.STREAK_MAX, (streak - SCORING.STREAK_FROM + 1) * SCORING.STREAK_STEP);
  pts = Math.round(pts) + bonus;
  if (joker) pts *= SCORING.JOKER_FACTOR;
  return { pts, bonus };
}

/**
 * Plausible svar fra alle spillere (nogle rigtige, nogle forkerte, én uden svar).
 * @returns {import('../mechanics/contract.js').RevealEntry[]}
 */
export function makeEntries(q, players, seed = 'dev') {
  const m = getMechanic(q.type);
  const T = askMs(q, m);
  return players.map((p, i) => {
    const r = rngFrom(seed + ':' + q.id + ':' + p.pid);
    const none = players.length >= 2 && i === players.length - 1;
    const value = none ? null : fakeValue(q.type, q, r, 0.35 + 0.45 * r());
    const result = m.judge(q, value);
    const t = none ? null : Math.round(T * (0.2 + 0.7 * r()));
    const { pts } = pointsFor(result.acc, t, T);
    return { player: p, value, result, pts, t };
  });
}

/** Ét svar + resultat til PhoneMine: kind = 'right' | 'wrong' | 'close' | 'none'. */
export function makeMine(q, kind = 'right', opts = {}) {
  const m = getMechanic(q.type);
  const T = askMs(q, m);
  let value = null;
  if (kind !== 'none') {
    const skill = kind === 'right' ? 1 : kind === 'wrong' ? 0 : 0.5;
    const r = rngFrom('mine:' + q.id + ':' + kind);
    value = fakeValue(q.type, q, r, skill);
    if (kind === 'close' && Array.isArray(value)) value = value.map((v, i) => (i === 0 ? (q.cards ? !q.cards[0].a : v) : (q.cards ? q.cards[i].a : v)));
  }
  const j = m.judge(q, value);
  const streak = opts.streak != null ? opts.streak : j.correct ? 4 : 0;
  const { pts, bonus } = pointsFor(j.acc, Math.round(T * 0.35), T, streak, !!opts.joker);
  return { value, result: Object.assign({}, j, { pts, bonus, joker: !!opts.joker, streak, t: Math.round(T * 0.35), score: 4200 + pts, rank: 2, move: 1 }) };
}
