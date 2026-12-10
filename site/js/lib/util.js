// Små hjælpere uden afhængigheder.

/**
 * Klassenavne: cx('a', cond && 'b', { c: true, d: false }, ['e']) → 'a b c e'.
 * @returns {string}
 */
export function cx(...args) {
  const out = [];
  for (const a of args) {
    if (!a) continue;
    if (typeof a === 'string' || typeof a === 'number') out.push(a);
    else if (Array.isArray(a)) {
      const s = cx(...a);
      if (s) out.push(s);
    } else if (typeof a === 'object') {
      for (const k in a) if (a[k]) out.push(k);
    }
  }
  return out.join(' ');
}

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
/** Omvendt lerp: hvor langt v er mellem a og b (0..1, ikke klemt). */
export const invLerp = (a, b, v) => (b === a ? 0 : (v - a) / (b - a));

/**
 * Haptik. Gør ingenting, hvor navigator.vibrate ikke findes (fx iOS).
 * @param {number|number[]} [pattern=12]
 */
export function buzz(pattern = 12) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(pattern);
  } catch (e) {
    /* ignorér */
  }
}

/** @param {number} ms @returns {Promise<void>} */
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** CSS-variabel for en konfettifarve: 'red' → 'var(--c-red)'. Hex og var() passerer uændret. */
export function colorVar(name) {
  if (!name) return 'var(--gold)';
  if (name.charAt(0) === '#' || name.indexOf('var(') === 0) return name;
  return 'var(--c-' + name + ')';
}

/** Konfettifarvernes navne i en rækkefølge, der ser pæn ud ved siden af hinanden. */
export const CONFETTI = Object.freeze(['red', 'cyan', 'yellow', 'green', 'violet', 'orange', 'pink', 'blue']);
