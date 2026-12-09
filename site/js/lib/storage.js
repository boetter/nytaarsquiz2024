// Sikker localStorage: virker også i privat tilstand, med fuld disk eller blokeret
// lager (falder tilbage til et hukommelseslager for resten af sidens levetid).

const memory = new Map();
let ls = null;
try {
  const probe = '__nq26_probe__';
  window.localStorage.setItem(probe, '1');
  window.localStorage.removeItem(probe);
  ls = window.localStorage;
} catch (e) {
  ls = null;
}

/**
 * Læs en JSON-værdi.
 * @template T
 * @param {string} key
 * @param {T} [fallback=null]
 * @returns {T}
 */
export function getJSON(key, fallback = null) {
  try {
    const raw = ls ? ls.getItem(key) : memory.has(key) ? memory.get(key) : null;
    if (raw == null) return fallback;
    return JSON.parse(raw);
  } catch (e) {
    return fallback;
  }
}

/**
 * Skriv en JSON-værdi. Returnerer true, hvis den blev gemt varigt.
 * @param {string} key
 * @param {*} value
 * @returns {boolean}
 */
export function setJSON(key, value) {
  let raw;
  try {
    raw = JSON.stringify(value);
  } catch (e) {
    return false;
  }
  memory.set(key, raw);
  if (!ls) return false;
  try {
    ls.setItem(key, raw);
    return true;
  } catch (e) {
    return false;
  }
}

/** @param {string} key */
export function remove(key) {
  memory.delete(key);
  if (!ls) return;
  try {
    ls.removeItem(key);
  } catch (e) {
    /* ignorér */
  }
}

/**
 * Opdatér en JSON-værdi med en funktion: update(key, (old) => new, fallback).
 * @template T
 * @param {string} key
 * @param {(old:T)=>T} fn
 * @param {T} [fallback]
 * @returns {T}
 */
export function update(key, fn, fallback = null) {
  const next = fn(getJSON(key, fallback));
  setJSON(key, next);
  return next;
}

/** true hvis data gemmes varigt (ikke kun i hukommelsen). */
export const persistent = !!ls;
