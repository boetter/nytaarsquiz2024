// ============================================================================
// UDTRÆKKET af spørgsmål — rene funktioner. Tilfældigheden kommer udefra
// (`random`: () => 0..1), så motoren kan give sin egen (seedet i tests).
//
//  • pickFinal     finalespørgsmålet (helst ubrugt, `final: true`), reserveres ved spillets start.
//  • voteOptions   kategorierne til en afstemning (3, 2 eller 1).
//  • pickRound     rundens spørgsmål: ubrugte først, varierede svarformer
//                  (højst to ens, aldrig to ens i træk), let → svær.
//
// "Brugt" (`used`) er listen over spørgsmål, der har været stillet på denne enhed,
// ældst → nyest. Ubrugte foretrækkes; ellers de længst-siden-brugte.
// ============================================================================

/** En kategori skal have mindst så mange spørgsmål tilbage for at blive tilbudt. */
export const MIN_CAT_QUESTIONS = 3;

/** Højst så mange af samme svarform i én runde (når banken tillader det). */
export const MAX_SAME_TYPE = 2;

function rnd01(random) {
  const r = typeof random === 'function' ? Number(random()) : Math.random();
  return Number.isFinite(r) && r >= 0 && r < 1 ? r : 0;
}

/** Bland en kopi (Fisher–Yates). */
export function shuffle(list, random) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rnd01(random) * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

function toSet(x) {
  if (x instanceof Set) return x;
  return new Set(Array.isArray(x) ? x : []);
}

/** id → plads i used (0 = ældst). */
function usedIndex(used) {
  const m = new Map();
  (Array.isArray(used) ? used : []).forEach((id, i) => m.set(id, i));
  return m;
}

/**
 * Sortér efter friskhed: ubrugte (blandet) først, derefter brugte fra ældst til nyest.
 * @returns {{q:Object, fresh:boolean}[]}
 */
function byFreshness(list, used, random) {
  const idx = usedIndex(used);
  const fresh = shuffle(list.filter((q) => !idx.has(q.id)), random);
  const stale = shuffle(list.filter((q) => idx.has(q.id)), random);
  stale.sort((a, b) => idx.get(a.id) - idx.get(b.id));
  return fresh.map((q) => ({ q, fresh: true })).concat(stale.map((q) => ({ q, fresh: false })));
}

const isQ = (q) => q && typeof q === 'object' && typeof q.id === 'string' && typeof q.cat === 'string';

function countByCat(questions) {
  const counts = new Map();
  for (const q of questions) counts.set(q.cat, (counts.get(q.cat) || 0) + 1);
  return counts;
}

// Så mange runder kan `count` spørgsmål bære. En lille kategori (færre end perRound)
// giver én kortere runde med alt, hvad den har.
function roundsIn(count, perRound) {
  return Math.floor(count / perRound) || (count >= MIN_CAT_QUESTIONS ? 1 : 0);
}

// Hver runde skal kunne fyldes fra én kategori. Hvis der kun lige er nok til
// spillet, skal finalen om muligt tages fra en kategori, der kan undvære et spørgsmål.
function finalPlan(questions, perRound, rounds = Infinity) {
  let pool = questions.filter((q) => q.final === true);
  if (!pool.length) pool = questions.filter((q) => q.type === 'mc' && q.diff === 3);
  if (!pool.length) pool = questions.filter((q) => q.type === 'mc');
  if (!perRound || !pool.length) return { pool, capacity: 0 };

  const counts = countByCat(questions);
  let capacity = 0;
  for (const count of counts.values()) capacity += roundsIn(count, perRound);
  const spare = pool.filter((q) => {
    const count = counts.get(q.cat);
    return roundsIn(count - 1, perRound) === roundsIn(count, perRound);
  });
  if (!spare.length) capacity -= 1;
  else if (capacity <= rounds) pool = spare;
  return { pool, capacity };
}

/** Antal runder i de valgte kategorier med ét spørgsmål reserveret til finalen. */
export function maxRounds(questions, cats, perRound) {
  const chosen = toSet(cats);
  return finalPlan(questions.filter((q) => isQ(q) && chosen.has(q.cat)), perRound).capacity;
}

/**
 * Vælg finalespørgsmålet: et tilfældigt, helst ubrugt spørgsmål med `final: true`.
 * Findes intet med `final`, tages et svært mc-spørgsmål (ellers et vilkårligt mc).
 * @param {Object[]} questions
 * @param {{used?: string[], random?: () => number, exclude?: Iterable<string>, perRound?: number, rounds?: number}} [o]
 * @returns {Object|null}
 */
export function pickFinal(questions, o) {
  const opts = o || {};
  const ex = toSet(opts.exclude ? Array.from(opts.exclude) : []);
  const all = (questions || []).filter((q) => isQ(q) && !ex.has(q.id));
  const { pool } = finalPlan(all, opts.perRound, opts.rounds);
  if (!pool.length) return null;
  return byFreshness(pool, opts.used, opts.random)[0].q;
}

/**
 * Spørgsmål i en kategori, der endnu kan stilles i dette spil.
 * @param {Object[]} questions
 * @param {string} cat
 * @param {Iterable<string>} [asked]  id'er stillet i dette spil
 * @param {string|null} [finalId]     det reserverede finalespørgsmål
 */
export function remainingInCat(questions, cat, asked, finalId) {
  const a = toSet(asked ? Array.from(asked) : []);
  return (questions || []).filter((q) => isQ(q) && q.cat === cat && !a.has(q.id) && q.id !== finalId);
}

/**
 * Kategorierne til en afstemning.
 * Foretræk hele runder, dernæst uspillede kategorier. En kategori med færre spørgsmål
 * end perRound tæller som hel, så længe ingen af dem er stillet. Giv om muligt plads til
 * flere grupper (børn, forældre, året der gik) blandt valgmulighederne; gruppen `pin`
 * får altid en plads, så længe den har noget uspillet.
 * @param {{cats: string[], played?: string[], questions: Object[], asked?: Iterable<string>,
 *          finalId?: string|null, random?: () => number, max?: number, perRound?: number,
 *          groupByCat?: Map<string,string|undefined>, pin?: string}} o
 * @returns {string[]}  0–3 kategori-id'er (0 = banken er brugt op)
 */
export function voteOptions(o) {
  const max = o.max || 3;
  const cats = (o.cats || []).filter((c, i, arr) => typeof c === 'string' && arr.indexOf(c) === i);
  const played = toSet(o.played || []);
  const asked = new Set(o.asked || []);
  const all = (o.questions || []).filter((q) => isQ(q) && q.id !== o.finalId);
  const totals = countByCat(all);
  const counts = countByCat(all.filter((q) => !asked.has(q.id)));
  const unplayed = cats.filter((c) => !played.has(c));
  const whole = (c) => Math.min(o.perRound || MIN_CAT_QUESTIONS, Math.max(totals.get(c) || 0, 2));
  for (const need of [whole, () => MIN_CAT_QUESTIONS, () => 1]) {
    for (const pool of [unplayed, cats]) {
      const options = shuffle(pool.filter((c) => counts.get(c) >= need(c)), o.random);
      if (options.length) return mixGroups(options, o, max);
    }
  }
  return [];
}

/** Højst `max` valgmuligheder: én fra hver gruppe først, og gruppen `pin` forrest. */
function mixGroups(options, o, max) {
  if (!o.groupByCat || options.length <= max) return options.slice(0, max);
  const first = new Map();
  const rest = [];
  for (const cat of options) {
    const group = o.groupByCat.get(cat);
    if (first.has(group)) rest.push(cat);
    else first.set(group, cat);
  }
  const pinned = o.pin && first.get(o.pin);
  if (pinned) first.delete(o.pin);
  return [...(pinned ? [pinned] : []), ...first.values(), ...rest].slice(0, max);
}

// --- Alle spørgsmål ("Det hele") -------------------------------------------------
// En kategori deles i lige store runder på højst `perRound` spørgsmål (16 → 6, 5, 5),
// så ingen runde ender med et enkelt spørgsmål til overs.

/** Størrelsen på kategoriens næste runde, når der er `left` spørgsmål tilbage i den. */
export function nextRoundSize(left, perRound) {
  return left > 0 ? Math.ceil(left / Math.ceil(left / perRound)) : 0;
}

/** kategori-id → runder tilbage, når alle spørgsmål skal spilles (kun kategorier med noget tilbage). */
export function roundsLeft(o) {
  const out = new Map();
  for (const cat of o.cats || []) {
    const n = remainingInCat(o.questions, cat, o.asked, o.finalId).length;
    if (n) out.set(cat, Math.ceil(n / o.perRound));
  }
  return out;
}

/**
 * Afstemningen, når alle spørgsmål skal spilles: kategorierne med flest runder tilbage først,
 * så emnerne bliver ved med at skifte til det sidste. Ikke den samme to gange i træk,
 * medmindre den er den eneste tilbage.
 * @param {{cats: string[], questions: Object[], asked?: Iterable<string>, finalId?: string|null, perRound: number,
 *          last?: string|null, random?: () => number, max?: number, groupByCat?: Map<string,string|undefined>, pin?: string}} o
 * @returns {string[]}
 */
export function allOptions(o) {
  const left = roundsLeft(o);
  const other = Array.from(left.keys()).filter((c) => c !== o.last);
  const options = shuffle(other.length ? other : Array.from(left.keys()), o.random);
  options.sort((a, b) => left.get(b) - left.get(a));
  // Har én kategori så mange runder tilbage, at de andre kun lige kan skille dem ad, er det dens tur nu.
  let total = 0;
  left.forEach((n) => {
    total += n;
  });
  if (options.length > 1 && left.get(options[0]) > Math.ceil((total - 1) / 2)) return [options[0]];
  return mixGroups(options, o, o.max || 3);
}

/** Antal par af naboer med samme svarform. */
function adjacentDupes(list) {
  let n = 0;
  for (let i = 1; i < list.length; i += 1) if (list[i].type === list[i - 1].type) n += 1;
  return n;
}

/** Antal par (i<j), hvor sværhedsgraden falder. */
function inversions(list) {
  let n = 0;
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) if ((list[i].diff || 2) > (list[j].diff || 2)) n += 1;
  }
  return n;
}

function cost(list) {
  return adjacentDupes(list) * 1000 + inversions(list);
}

/**
 * Bedste rækkefølge: ingen ens svarformer i træk (hvis muligt), og så stigende
 * sværhedsgrad som muligt. Ved lige godt vinder den første i den givne rækkefølge.
 * @param {Object[]} list
 */
export function arrange(list) {
  const n = list.length;
  if (n <= 1) return list.slice();
  // Start fra en stabil sortering efter sværhedsgrad.
  const start = list.map((q, i) => ({ q, i }));
  start.sort((a, b) => (a.q.diff || 2) - (b.q.diff || 2) || a.i - b.i);
  const base = start.map((x) => x.q);
  if (n > 7) return greedyArrange(base);
  let best = base;
  let bestCost = cost(base);
  if (bestCost === 0) return base;
  const used = new Array(n).fill(false);
  const cur = [];
  (function perm() {
    if (bestCost === 0) return;
    if (cur.length === n) {
      const c = cost(cur);
      if (c < bestCost) {
        bestCost = c;
        best = cur.slice();
      }
      return;
    }
    for (let i = 0; i < n; i += 1) {
      if (used[i]) continue;
      used[i] = true;
      cur.push(base[i]);
      perm();
      cur.pop();
      used[i] = false;
    }
  })();
  return best;
}

function greedyArrange(base) {
  const left = base.slice();
  const out = [];
  while (left.length) {
    const prev = out.length ? out[out.length - 1].type : null;
    let k = left.findIndex((q) => q.type !== prev);
    if (k < 0) k = 0;
    out.push(left.splice(k, 1)[0]);
  }
  return out;
}

/**
 * Rundens spørgsmål fra én kategori.
 * @param {Object[]} questions
 * @param {string} cat
 * @param {number} perRound
 * @param {{asked?: Iterable<string>, used?: string[], finalId?: string|null, random?: () => number}} [o]
 * @returns {Object[]}  i den rækkefølge, de skal stilles (kan være kortere end perRound)
 */
export function pickRound(questions, cat, perRound, o) {
  const opts = o || {};
  const pool = byFreshness(remainingInCat(questions, cat, opts.asked, opts.finalId), opts.used, opts.random);
  const k = Math.min(Math.max(0, perRound | 0), pool.length);
  const chosen = [];
  const taken = new Set();
  const typeCount = {};
  const passes = [
    (x) => x.fresh && !typeCount[x.q.type],
    (x) => x.fresh && (typeCount[x.q.type] || 0) < MAX_SAME_TYPE,
    (x) => !x.fresh && !typeCount[x.q.type],
    (x) => !x.fresh && (typeCount[x.q.type] || 0) < MAX_SAME_TYPE,
    (x) => x.fresh,
    () => true,
  ];
  for (const ok of passes) {
    for (const x of pool) {
      if (chosen.length >= k) break;
      if (taken.has(x.q.id) || !ok(x)) continue;
      taken.add(x.q.id);
      typeCount[x.q.type] = (typeCount[x.q.type] || 0) + 1;
      chosen.push(x.q);
    }
  }
  return arrange(chosen);
}
