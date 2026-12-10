// Registeret over alle svarformer. Hver svarform bor i sin egen fil; denne fil
// skal ikke ændres, når en pladsholder erstattes af den rigtige svarform.
import mc from './mc.js';
import pop from './pop.js';
import swipe from './swipe.js';
import slider from './slider.js';
import order from './order.js';
import map from './map.js';
import wheel from './wheel.js';
import pairs from './pairs.js';
import letters from './letters.js';

/** type → mekanik */
export const MECHANICS = Object.freeze({ mc, pop, swipe, slider, order, map, wheel, pairs, letters });

/**
 * @param {string} type
 * @returns {import('./contract.js').Mechanic}
 */
export function getMechanic(type) {
  const m = MECHANICS[type];
  if (!m) throw new Error(`Ukendt svarform "${type}"`);
  return m;
}

/** Svartid i ms for et spørgsmål: q.secs › mekanikkens secondsFor(q) › seconds. */
export function questionMs(q) {
  const m = getMechanic(q.type);
  const s = q.secs || (typeof m.secondsFor === 'function' ? m.secondsFor(q) : m.seconds);
  return s * 1000;
}

/** Afsløringens længde i ms for et spørgsmål: mekanikkens revealMsFor(q) › revealMs. */
export function revealMs(q) {
  const m = getMechanic(q.type);
  return typeof m.revealMsFor === 'function' ? m.revealMsFor(q) : m.revealMs;
}
