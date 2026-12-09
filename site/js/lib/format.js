// Dansk formatering af tal, enheder, tid og bøjning. Ingen Intl-afhængighed for
// det helt basale (så det er ens overalt), men Intl bruges ikke til noget kritisk.

export const MONTHS = Object.freeze(['januar', 'februar', 'marts', 'april', 'maj', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'december']);
export const MONTHS_SHORT = Object.freeze(['JAN', 'FEB', 'MAR', 'APR', 'MAJ', 'JUN', 'JUL', 'AUG', 'SEP', 'OKT', 'NOV', 'DEC']);

/**
 * Tal med dansk tusindtalsseparator og decimalkomma: 1234.5 → '1.234,5'.
 * @param {number} n
 * @param {number} [decimals] fast antal decimaler. Udelades: op til 2 decimaler, uden overflødige nuller.
 * @returns {string}
 */
export function num(n, decimals) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '–';
  let s;
  if (decimals === undefined) {
    s = String(Math.round(n * 100) / 100);
    if (s.indexOf('e') !== -1) s = n.toFixed(2);
  } else {
    s = n.toFixed(decimals);
  }
  const neg = s.charAt(0) === '-';
  if (neg) s = s.slice(1);
  const parts = s.split('.');
  let int = parts[0];
  let out = '';
  while (int.length > 3) {
    out = '.' + int.slice(-3) + out;
    int = int.slice(0, -3);
  }
  out = int + out;
  if (parts[1]) out += ',' + parts[1];
  if (neg && out !== '0') out = '−' + out;
  return out;
}

/**
 * Tal med enhed: (38,'mandater') → '38 mandater', (25,'%') → '25 %', (1374.4,'kr.') → '1.374,40 kr.'.
 * Kroner får altid to decimaler, hvis tallet ikke er helt.
 * @param {number} n
 * @param {string} [unit]
 * @returns {string}
 */
export function withUnit(n, unit) {
  if (!unit) return num(n);
  const isKr = /kr\.?$/.test(unit);
  const s = isKr && Math.round(n) !== n ? num(n, 2) : num(n);
  return s + ' ' + unit;
}

/** ms → '3,2 sek.' */
export function seconds(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '–';
  return num(Math.round(ms / 100) / 10, ms < 10000 ? 1 : 0) + ' sek.';
}

/** 3 → '3.' */
export function ordinal(n) {
  return num(n) + '.';
}

/**
 * Bøjning: plural(1,'spiller','spillere') → '1 spiller'.
 * @param {number} n
 * @param {string} one
 * @param {string} many
 * @param {boolean} [withNumber=true]
 */
export function plural(n, one, many, withNumber = true) {
  const word = n === 1 ? one : many;
  return withNumber ? num(n) + ' ' + word : word;
}

/** Point med fortegn: 870 → '+870', -200 → '−200'. */
export function signed(n) {
  if (n > 0) return '+' + num(n);
  return num(n);
}

/** Opremsning: ['Mette','Lars','Bedste'] → 'Mette, Lars og Bedste'. */
export function listJoin(items, word = 'og') {
  const a = items.filter(Boolean);
  if (a.length <= 1) return a.join('');
  return a.slice(0, -1).join(', ') + ' ' + word + ' ' + a[a.length - 1];
}

/** Måned 1–12 → 'april'. */
export function monthName(m) {
  return MONTHS[(m - 1 + 12) % 12] || '';
}

/** Domænet fra en URL uden www: 'https://www.dr.dk/x' → 'dr.dk'. */
export function domain(url) {
  const m = /^https?:\/\/([^/?#]+)/i.exec(String(url || ''));
  if (!m) return '';
  return m[1].replace(/^www\./i, '');
}
