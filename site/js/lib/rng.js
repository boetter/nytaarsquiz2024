// Seedet tilfældighed: samme frø → samme resultat på TV, alle mobiler og i Node.
// Brug altid frøet `seed + ':' + q.id`, når noget skal blandes ens overalt.

/**
 * FNV-1a-hash af en streng (UTF-16-enheder) → uint32.
 * @param {string} str
 * @returns {number}
 */
export function hashString(str) {
  let h = 2166136261;
  const s = String(str);
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  // ekstra omrøring, så korte frø der ligner hinanden spredes godt
  h ^= h >>> 16;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909);
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * Mulberry32: lille, hurtig PRNG.
 * @param {number} seed uint32
 * @returns {() => number} funktion der giver 0 ≤ x < 1
 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** @param {string} str @returns {() => number} */
export function rngFrom(str) {
  return mulberry32(hashString(str));
}

/**
 * Bland en kopi af `array` (Fisher–Yates) med et frø. Originalen røres ikke.
 * @template T
 * @param {T[]} array
 * @param {string} seedStr
 * @returns {T[]}
 */
export function shuffleSeeded(array, seedStr) {
  const out = array.slice();
  const rnd = rngFrom(seedStr);
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rnd() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

/**
 * Bland indeksene 0..n-1 med et frø. Praktisk til svarmuligheder: order[pos] = indeks i originalen.
 * @param {number} n
 * @param {string} seedStr
 * @returns {number[]}
 */
export function shuffledIndices(n, seedStr) {
  const idx = [];
  for (let i = 0; i < n; i += 1) idx.push(i);
  return shuffleSeeded(idx, seedStr);
}

/**
 * Vælg ét element med et frø.
 * @template T
 * @param {T[]} array
 * @param {string} seedStr
 * @returns {T|undefined}
 */
export function pickSeeded(array, seedStr) {
  if (!array || !array.length) return undefined;
  return array[Math.floor(rngFrom(seedStr)() * array.length)];
}
