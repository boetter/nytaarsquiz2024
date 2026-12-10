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

/**
 * Vælg finalespørgsmålet: et tilfældigt, helst ubrugt spørgsmål med `final: true`.
 * Findes intet med `final`, tages et svært mc-spørgsmål (ellers et vilkårligt mc).
 * @param {Object[]} questions
 * @param {{used?: string[], random?: () => number, exclude?: Iterable<string>}} [o]
 * @returns {Object|null}
 */
export function pickFinal(questions, o) {
  const opts = o || {};
  const ex = toSet(opts.exclude ? Array.from(opts.exclude) : []);
  const all = (questions || []).filter((q) => isQ(q) && !ex.has(q.id));
  let pool = all.filter((q) => q.final === true);
  if (!pool.length) pool = all.filter((q) => q.type === 'mc' && q.diff === 3);
  if (!pool.length) pool = all.filter((q) => q.type === 'mc');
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
 * Trækkes blandt `cats`, der ikke er spillet i dette spil (er alle spillet: forfra),
 * og som har mindst MIN_CAT_QUESTIONS spørgsmål tilbage (findes ingen sådan: mindst ét).
 * @param {{cats: string[], played?: string[], questions: Object[], asked?: Iterable<string>,
 *          finalId?: string|null, random?: () => number, max?: number}} o
 * @returns {string[]}  0–3 kategori-id'er (0 = banken er brugt op)
 */
export function voteOptions(o) {
  const max = o.max || 3;
  const cats = (o.cats || []).filter((c, i, arr) => typeof c === 'string' && arr.indexOf(c) === i);
  const played = toSet(o.played || []);
  const count = (c) => remainingInCat(o.questions, c, o.asked, o.finalId).length;
  const pick = (list) => shuffle(list, o.random).slice(0, max);
  const unplayed = cats.filter((c) => !played.has(c));
  for (const pool of [unplayed, cats]) {
    const good = pool.filter((c) => count(c) >= MIN_CAT_QUESTIONS);
    if (good.length) return pick(good);
  }
  for (const pool of [unplayed, cats]) {
    const some = pool.filter((c) => count(c) > 0);
    if (some.length) return pick(some);
  }
  return [];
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
