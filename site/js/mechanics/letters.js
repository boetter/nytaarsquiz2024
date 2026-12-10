// ============================================================================
// "Bogstavbomben" (letters) — bordbomben er sprunget, og bogstaverne ligger
// spredt på bordet. Tryk en brik → den flyver ned i næste tomme felt; tryk på et
// udfyldt felt → brikken flyver tilbage. Fuldt og rigtigt ord låser straks.
//
// value = { text, solved }:
//   text   det, spilleren har lagt: ét tegn pr. felt ('_' = tomt felt), ' ' mellem
//          ordene; tomme felter til sidst skæres af. Fx "VINGE_AARD" eller "VING".
//   solved om ordet passer med facit efter normalizeLetters (judge.js).
// Mellemrum (og evt. bindestreg) i facit er IKKE brikker: normalizeLetters fjerner
// alt andet end A–Å, så de vises som luft (bindestreg som et fast tegn) mellem felterne.
//
// Brikkernes blanding og spredning er seedet (seed + ':' + q.id): ens overalt.
// ============================================================================

import { html, useState, useEffect, useLayoutEffect, useRef, useMemo } from '../vendor/preact-htm.js';
import { defineMechanic } from './contract.js';
import { normalizeLetters } from '../game/judge.js';
import { rngFrom, shuffleSeeded } from '../lib/rng.js';
import { cx, colorVar, clamp, CONFETTI } from '../lib/util.js';
import { seconds, num, plural } from '../lib/format.js';
import { useTimeline } from '../lib/hooks.js';
import { Avatar } from '../ui/kit.js';

const EMPTY = '_';

// ---------------------------------------------------------------------------
// Ren logik (ingen DOM) — testbar i Node
// ---------------------------------------------------------------------------

/**
 * Del facit op i felter. cells: { k: 'slot', i } | { k: 'gap' } | { k: 'dash' }.
 * @param {string} answer
 * @returns {{ letters: string[], cells: Array<{k:string,i?:number}> }}
 */
export function parseAnswer(answer) {
  const up = String(answer == null ? '' : answer).toLocaleUpperCase('da-DK');
  const letters = [];
  const cells = [];
  for (const ch of Array.from(up)) {
    const last = cells[cells.length - 1];
    if (normalizeLetters(ch)) {
      cells.push({ k: 'slot', i: letters.length });
      letters.push(ch);
    } else if (ch === '-' || ch === '‐' || ch === '–') {
      if (last && last.k === 'gap') cells.pop();
      if (cells.length) cells.push({ k: 'dash' });
    } else if (last && last.k === 'slot') {
      cells.push({ k: 'gap' });
    }
  }
  while (cells.length && cells[cells.length - 1].k !== 'slot') cells.pop();
  return { letters, cells };
}

/**
 * Brikkernes bogstaver i seedet, blandet rækkefølge — aldrig facit-rækkefølgen.
 * @returns {string[]}
 */
export function brickLetters(q, seed) {
  const { letters } = parseAnswer(q.answer);
  const target = letters.join('');
  const allSame = letters.every((c) => c === letters[0]);
  let out = letters;
  for (let k = 0; k < 40; k += 1) {
    out = shuffleSeeded(letters, `${seed}:${q.id}:bomb${k ? ':' + k : ''}`);
    if (allSame || out.join('') !== target) break;
  }
  if (!allSame && out.join('') === target) out = letters.slice(1).concat(letters[0]);
  return out;
}

/** Tekst ud fra felternes indhold (bogstav eller null pr. felt). */
export function encodeText(cells, slotChars) {
  let s = '';
  for (const c of cells) {
    if (c.k === 'slot') s += slotChars[c.i] || EMPTY;
    else s += c.k === 'dash' ? '-' : ' ';
  }
  return s.replace(/[\s_-]+$/, '');
}

/** Felternes indhold ud fra en tekst (omvendt af encodeText). */
export function decodeText(text, n) {
  const out = new Array(n).fill(null);
  const chars = Array.from(String(text || '').toLocaleUpperCase('da-DK')).filter((c) => c === EMPTY || normalizeLetters(c));
  for (let i = 0; i < n && i < chars.length; i += 1) out[i] = chars[i] === EMPTY ? null : chars[i];
  return out;
}

/** Fordel bogstaver på brikker: assign[slot] = brikindeks eller -1. */
function assignFrom(slotChars, bricks) {
  const used = new Array(bricks.length).fill(false);
  return slotChars.map((ch) => {
    if (!ch) return -1;
    const b = bricks.findIndex((x, j) => !used[j] && x === ch);
    if (b < 0) return -1;
    used[b] = true;
    return b;
  });
}

/** Løsningen: hvilken brik hører i hvilket felt. */
function solution(letters, bricks) {
  return assignFrom(letters, bricks);
}

// ---------------------------------------------------------------------------
// Layout (beregnes i px ud fra fladens størrelse)
// ---------------------------------------------------------------------------
const SIZES = {
  phone: { maxBrick: 3.9, maxSlot: 3.3, minOne: 2.75, gap: 0.55, pad: 0.35, padBottom: 0.8 },
  tv: { maxBrick: 6.2, maxSlot: 5.6, minOne: 3.4, gap: 1.1, pad: 0.6, maxFinal: 7.2 },
};
const UNIT = { slot: 1, dash: 0.5, gap: 0.55 };
const SPACING = 0.1;

const unitsOf = (row) => row.reduce((a, c) => a + UNIT[c.k], 0) + SPACING * Math.max(0, row.length - 1);

function splitRows(cells, W, minOne) {
  const one = [cells];
  if (W / unitsOf(cells) >= minOne) return one;
  let best = null;
  const consider = (a, b) => {
    const s = W / Math.max(unitsOf(a), unitsOf(b));
    if (!best || s > best.s) best = { rows: [a, b], s };
  };
  cells.forEach((c, i) => { if (c.k === 'gap') consider(cells.slice(0, i), cells.slice(i + 1)); });
  const wordBest = best;
  // midt i et ord (kun hvis det giver tydeligt større felter)
  const n = cells.filter((c) => c.k === 'slot').length;
  let seen = 0;
  let cut = cells.length;
  for (let i = 0; i < cells.length; i += 1) {
    if (cells[i].k === 'slot') seen += 1;
    if (seen === Math.ceil(n / 2)) { cut = i + 1; break; }
  }
  const a = cells.slice(0, cut);
  const b = cells.slice(cut);
  while (b.length && b[0].k !== 'slot') b.shift();
  const midS = W / Math.max(unitsOf(a), unitsOf(b));
  // Ordbrud er pænest; bryd kun midt i et ord, hvis felterne ellers bliver for små at ramme.
  if (!wordBest || (wordBest.s < minOne * 0.85 && midS > wordBest.s * 1.1)) return [a, b];
  return wordBest.rows;
}

/**
 * @returns {{ B:number, scatter:Array<{x:number,y:number,r:number}>, slots:Array<{x:number,y:number}>, dashes:Array<{x:number,y:number}>,
 *   s:number, slotsTop:number, barTop:number, slotRows:number, zone:{w:number,h:number,cx:number,cy:number} }}
 */
function computeLayout({ W, H, px, variant, cells, nBricks, rnd, barH = 0, reserve = 0, final = false }) {
  const S = SIZES[variant];
  const gap = S.gap * px;
  const pad = S.pad * px;
  const maxS = (final ? S.maxFinal || S.maxSlot : S.maxSlot) * px;
  const rows = splitRows(cells, W - 2 * pad, S.minOne * px);
  const maxUnits = Math.max(...rows.map(unitsOf));
  const avail = H - reserve;

  // Alt, der følger af feltstørrelsen s: felternes højde og placering, bunkens flade og brikkernes størrelse.
  const measure = (s) => {
    const rowGap = s * 0.22;
    const slotsH = rows.length * s + (rows.length - 1) * rowGap;
    const slotsTop = final ? Math.max(0, (avail - slotsH) * 0.7) : avail - (S.padBottom ? S.padBottom * px : pad) - slotsH;
    const barTop = slotsTop - gap - barH;
    // Spredningen: et gitter med tilfældig forskydning og hældning (seedet).
    const zoneH = Math.max(40, (barH ? barTop : slotsTop) - gap);
    // TV: hold bunken samlet om midten (højst ca. 64 % af bredden), så øjet kan gribe ordet.
    const rowW = maxUnits * s;
    const zoneW = variant === 'tv' ? Math.min(W, Math.max(W * 0.64, rowW * 1.05)) : W;
    let bestC = 1;
    let bestCell = 0;
    for (let c = 1; c <= nBricks; c += 1) {
      const r = Math.ceil(nBricks / c);
      const cell = Math.min(zoneW / c, zoneH / r);
      if (cell > bestCell + 0.5) { bestCell = cell; bestC = c; }
    }
    let B = Math.max(12, Math.min(S.maxBrick * px, bestCell * 0.8));
    // Trang bunke på mobilen (brikker under 48 px): lad dem fylde lidt mere af deres plads – de hælder så tilsvarende mindre.
    if (variant === 'phone' && B < 48) B = Math.max(B, Math.min(48, bestCell * 0.86));
    // Største hældning, hvor en drejet brik stadig kan være i sin plads: B·(cos t + sin t) ≤ pladsen
    const tilt = clamp((Math.asin(Math.min(1, bestCell / (B * Math.SQRT2))) * 180) / Math.PI - 45, 4, 15);
    return { rowGap, slotsTop, barTop, zoneH, zoneW, bestC, B, tilt };
  };

  let s = Math.max(10, Math.min(maxS, (W - 2 * pad) / maxUnits));
  let M = measure(s);
  // Lav mobilskærm og langt ord: felter i to rækker tager højden, og brikkerne bliver for små at ramme.
  // Felterne giver plads (dog aldrig under et ordentligt trykmål), til brikkerne er lige så store som dem.
  if (variant === 'phone' && !final) {
    const floor = Math.min(s, S.minOne * px);
    while (M.B < s && s > floor) {
      s = Math.max(floor, s - 1);
      M = measure(s);
    }
  }
  const { rowGap, slotsTop, barTop, zoneH, zoneW, B, tilt } = M;
  const spread = Math.cos((tilt * Math.PI) / 180) + Math.sin((tilt * Math.PI) / 180); // en drejet briks udstrækning
  let { bestC } = M;
  const zoneX = (W - zoneW) / 2;

  const slots = [];
  const dashes = [];
  rows.forEach((row, ri) => {
    const w = unitsOf(row) * s;
    let x = (W - w) / 2;
    const y = slotsTop + ri * (s + rowGap) + s / 2;
    row.forEach((c) => {
      const cw = UNIT[c.k] * s;
      if (c.k === 'slot') slots[c.i] = { x: x + cw / 2, y };
      if (c.k === 'dash') dashes.push({ x: x + cw / 2, y });
      x += cw + SPACING * s;
    });
  });

  // Er brikkerne alligevel kappet af maxBrick, så vælg flere rækker: det ligner mere en eksplosion.
  for (let c = bestC; c >= 1; c -= 1) {
    const r = Math.ceil(nBricks / c);
    if (Math.min(zoneW / c, zoneH / r) * 0.8 >= B * 0.98) bestC = c;
    else break;
  }
  const cols = bestC;
  const rowsN = Math.ceil(nBricks / cols);
  const cellW = zoneW / cols;
  const cellH = zoneH / rowsN;
  const scatter = [];
  for (let b = 0; b < nBricks; b += 1) {
    const row = Math.floor(b / cols);
    const inRow = row === rowsN - 1 ? nBricks - row * cols : cols;
    const col = b % cols;
    // forskyd hver anden række en smule, så det ikke ligner et gitter
    const off = (cols - inRow) / 2 + (inRow === cols && rowsN > 1 ? (row % 2 ? 0.22 : -0.22) * Math.min(1, (cellW - B) / B) : 0);
    const jx = rnd() * 2 - 1;
    const jy = rnd() * 2 - 1;
    const rot = (rnd() * 2 - 1) * tilt;
    const slackX = Math.max(0, (cellW - spread * B) / 2) + 0.06 * B;
    const slackY = Math.max(0, (cellH - spread * B) / 2) + 0.06 * B;
    const half = B * 0.62;
    const x = clamp((col + off + 0.5) * cellW + jx * slackX, half, zoneW - half);
    const y = clamp((row + 0.5) * cellH + jy * slackY, half, Math.max(half, zoneH - half));
    scatter.push({ x: x + zoneX, y, r: rot });
  }
  return { B, s, scatter, slots, dashes, slotsTop, barTop, slotRows: rows.length, zone: { w: zoneW, h: zoneH, cx: zoneX + zoneW / 2, cy: zoneH / 2 } };
}

const rootPx = () => (typeof document !== 'undefined' ? parseFloat(getComputedStyle(document.documentElement).fontSize) || 16 : 16);

/** Mål et elements indre størrelse (følger ændringer). */
function useBox() {
  const ref = useRef(null);
  const [box, setBox] = useState({ w: 0, h: 0, px: 16 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const read = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      const px = rootPx();
      setBox((o) => (Math.abs(o.w - w) < 0.5 && Math.abs(o.h - h) < 0.5 && o.px === px ? o : { w, h, px }));
    };
    read();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', read);
      return () => window.removeEventListener('resize', read);
    }
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, box];
}

/** Brikkernes kantfarver (seedet; aldrig to ens efter hinanden). */
function brickColors(n, seedStr) {
  const r = rngFrom(seedStr + ':colors');
  const out = [];
  for (let i = 0; i < n; i += 1) {
    let c = CONFETTI[Math.floor(r() * CONFETTI.length)];
    if (i && c === out[i - 1]) c = CONFETTI[(CONFETTI.indexOf(c) + 3) % CONFETTI.length];
    out.push(c);
  }
  return out;
}

const DEBRIS = Array.from({ length: 12 }, (_, i) => i);

// ---------------------------------------------------------------------------
// Brættet (deles af Input, Stage og Reveal)
// ---------------------------------------------------------------------------
/**
 * @param {Object} p
 * @param {Object} p.q
 * @param {string} p.seed
 * @param {'phone'|'tv'} p.variant
 * @param {number[]} p.assign        assign[slot] = brikindeks | -1
 * @param {(b:number)=>void} [p.onTap]
 * @param {boolean} [p.disabled]
 * @param {boolean} [p.final]        afsløringens slutopstilling: ordet stort i midten
 * @param {boolean} [p.gold]         ordet lyser guld
 * @param {number} [p.wrong]         tæller: skift → felterne ryster
 * @param {boolean} [p.boom]         eksplosionen ved montering
 * @param {boolean} [p.bob]          rolig tomgangsbevægelse (TV)
 * @param {number} [p.reserve]       px i bunden, der holdes fri (afsløringens podie)
 * @param {*} [p.bar]                indholdet af linjen over felterne (hint m.m.)
 * @param {boolean} [p.reduced]
 * @param {Object} [p.rootRef]
 */
function Board({ q, seed, variant, assign, onTap, disabled, final, gold, wrong = 0, boom, bob, reserve = 0, bar, reduced, rootRef }) {
  const parsed = useMemo(() => parseAnswer(q.answer), [q.answer]);
  const bricks = useMemo(() => brickLetters(q, seed), [q.id, q.answer, seed]);
  const colors = useMemo(() => brickColors(bricks.length, seed + ':' + q.id), [q.id, seed, bricks.length]);
  const [ref, box] = useBox();
  const barRef = useRef(null);
  const [barH, setBarH] = useState(0);
  const [exploded, setExploded] = useState(!boom || reduced);
  const [settled, setSettled] = useState(!boom || reduced);

  useLayoutEffect(() => {
    const h = barRef.current ? barRef.current.offsetHeight : 0;
    if (Math.abs(h - barH) > 0.5) setBarH(h);
  });

  const L = useMemo(() => {
    if (!box.w || !box.h) return null;
    return computeLayout({
      W: box.w, H: box.h, px: box.px, variant, cells: parsed.cells, nBricks: bricks.length,
      rnd: rngFrom(`${seed}:${q.id}:scatter`), barH, reserve, final,
    });
  }, [box.w, box.h, box.px, variant, parsed, bricks.length, seed, q.id, barH, reserve, final]);

  // Eksplosionen: alle brikker starter i midten og flyver ud på næste billede.
  const ready = !!L;
  useEffect(() => {
    if (!ready || exploded) return undefined;
    let r2 = 0;
    const r1 = requestAnimationFrame(() => { r2 = requestAnimationFrame(() => setExploded(true)); });
    const t = setTimeout(() => setSettled(true), 1100);
    return () => { cancelAnimationFrame(r1); cancelAnimationFrame(r2); clearTimeout(t); };
  }, [ready]);

  const slotOf = useMemo(() => {
    const m = new Array(bricks.length).fill(-1);
    assign.forEach((b, i) => { if (b >= 0) m[b] = i; });
    return m;
  }, [assign, bricks.length]);
  const next = assign.indexOf(-1);
  const full = next === -1;

  const setRef = (el) => {
    ref.current = el;
    if (rootRef) rootRef.current = el;
  };

  // Eksplosionens "bølge" af forsinkelser (indefra og ud)
  const delays = useMemo(() => {
    const r = rngFrom(`${seed}:${q.id}:delay`);
    return bricks.map(() => Math.round(r() * 110));
  }, [bricks.length, seed, q.id]);

  // is-stacked: felterne står i to rækker (langt svar eller smal skærm) – på lave mobilskærme giver spørgsmålet
  // så plads (m-letters.css). Afhænger kun af fladens bredde, så det kan ikke svinge frem og tilbage.
  const stacked = variant === 'phone' && !!L && L.slotRows > 1;
  return html`<div ref=${setRef} class=${cx('m-letters-board', `is-${variant}`, final && 'is-final', gold && 'is-gold', wrong > 0 && (wrong % 2 ? 'is-shake-a' : 'is-shake-b'), bob && 'is-bob', disabled && 'is-disabled', stacked && 'is-stacked')}
      style=${L ? { '--s': L.s + 'px', '--B': L.B + 'px' } : null}>
    ${L ? html`
      ${boom && !reduced ? html`<div class="m-letters-boom" style=${{ left: L.zone.cx + 'px', top: L.zone.cy + 'px', '--bz': Math.min(L.zone.w, L.zone.h * 1.6) + 'px' }} aria-hidden="true">
        <svg class="m-letters-boom-star" viewBox="-50 -50 100 100">
          <polygon points="0,-48 9,-20 34,-34 22,-8 48,0 22,9 34,34 9,21 0,48 -9,21 -34,34 -22,9 -48,0 -22,-8 -34,-34 -9,-20" />
          <polygon class="is-inner" points="0,-30 6,-12 21,-21 13,-5 30,0 13,6 21,21 6,13 0,30 -6,13 -21,21 -13,6 -30,0 -13,-5 -21,-21 -6,-12" />
        </svg>
        ${DEBRIS.map((i) => html`<span key=${i} class="m-letters-debris" style=${{ '--a': (i * 30 + (i % 3) * 9) + 'deg', '--c': colorVar(CONFETTI[i % CONFETTI.length]), '--d': (0.55 + (i % 4) * 0.15) }}></span>`)}
      </div>` : null}
      <div class="m-letters-slots" aria-hidden="true">
        ${parsed.letters.map((_, i) => {
          const p = L.slots[i];
          return html`<span key=${i} class=${cx('m-letters-slot', i === next && onTap && !disabled && !full && 'is-next', assign[i] >= 0 && 'is-filled')}
            style=${{ transform: `translate3d(${p.x - L.s / 2}px, ${p.y - L.s / 2}px, 0)`, width: L.s + 'px', height: L.s + 'px' }}></span>`;
        })}
        ${L.dashes.map((p, i) => html`<span key=${'d' + i} class="m-letters-dash" style=${{ transform: `translate3d(${p.x}px, ${p.y}px, 0) translate(-50%, -50%)`, width: L.s * 0.32 + 'px' }}></span>`)}
      </div>
      ${bar ? html`<div class="m-letters-bar" ref=${barRef} style=${{ transform: `translateY(${Math.max(0, L.barTop)}px)` }}>${bar}</div>` : null}
      <div class="m-letters-layer">
        ${bricks.map((ch, b) => {
          const si = slotOf[b];
          let x; let y; let r; let k;
          if (!exploded) {
            x = L.zone.cx; y = L.zone.cy; r = L.scatter[b].r * 3; k = 0.25;
          } else if (si >= 0) {
            x = L.slots[si].x; y = L.slots[si].y; r = 0; k = L.s / L.B;
          } else {
            x = L.scatter[b].x; y = L.scatter[b].y; r = L.scatter[b].r; k = 1;
          }
          const style = {
            width: L.B + 'px',
            height: L.B + 'px',
            fontSize: L.B * 0.6 + 'px',
            transform: `translate3d(${x - L.B / 2}px, ${y - L.B / 2}px, 0) rotate(${r}deg) scale(${k})`,
            '--bc': colorVar(colors[b]),
            '--i': si >= 0 ? si : b,
            zIndex: si >= 0 ? 2 : 1,
          };
          if (!settled) {
            style.transitionDelay = delays[b] + 'ms';
            style.transitionDuration = '640ms';
          }
          return html`<button key=${b} type="button" class=${cx('m-letters-brick', si >= 0 && 'is-placed', !exploded && 'is-packed')}
              style=${style} disabled=${disabled || !onTap} tabIndex=${onTap ? 0 : -1}
              aria-label=${si >= 0 ? `${ch} i felt ${si + 1} – tryk for at fjerne` : `Bogstavet ${ch}`}
              onClick=${onTap ? () => onTap(b) : null}>
            <span class="m-letters-face" style=${{ animationDelay: bob ? (b * 0.37) % 3 + 's' : null }}><span class="m-letters-ch">${ch}</span></span>
          </button>`;
        })}
      </div>
    ` : null}
  </div>`;
}

function HintTag({ q, n, msg }) {
  return html`<span class="m-letters-hint">
    ${q.hint ? html`<span class="m-letters-hint-tag">${q.hint}</span>` : null}
    <span class=${cx('m-letters-count', msg && 'is-msg')} key=${msg || 'n'}>${msg || plural(n, 'bogstav', 'bogstaver')}</span>
  </span>`;
}

// ---------------------------------------------------------------------------
// Mobil
// ---------------------------------------------------------------------------
const WRONG_LINES = ['Ikke helt – byt rundt!', 'Næsten … prøv igen!', 'Bomben griner. Prøv igen!'];

function Input({ q, seed, value, onChange, onSubmit, locked, ctx }) {
  const parsed = useMemo(() => parseAnswer(q.answer), [q.answer]);
  const bricks = useMemo(() => brickLetters(q, seed), [q.id, q.answer, seed]);
  const n = parsed.letters.length;
  const [assign, setAssign] = useState(() => assignFrom(decodeText(value && value.text, n), bricks));
  const [wrong, setWrong] = useState(0);
  const [msg, setMsg] = useState('');
  const solved = !!(value && value.solved) || (assign.indexOf(-1) === -1 && normalizeLetters(assign.map((b) => bricks[b]).join('')) === normalizeLetters(q.answer));
  const boom = useMemo(() => !(value && value.text), []);
  const st = useRef({ assign, solved });
  st.current = { assign, solved };
  const msgTimer = useRef(0);
  useEffect(() => () => clearTimeout(msgTimer.current), []);

  // Kladde udefra (fx genindlæsning)
  useEffect(() => {
    if (!value || typeof value.text !== 'string') return;
    const cur = encodeText(parsed.cells, st.current.assign.map((b) => (b >= 0 ? bricks[b] : null)));
    if (cur !== value.text) setAssign(assignFrom(decodeText(value.text, n), bricks));
  }, [value && value.text]);

  const commit = (next) => {
    setAssign(next);
    const chars = next.map((b) => (b >= 0 ? bricks[b] : null));
    const text = encodeText(parsed.cells, chars);
    const isFull = next.indexOf(-1) === -1;
    if (isFull && normalizeLetters(text) === normalizeLetters(q.answer)) {
      ctx.sfx('ding');
      ctx.buzz([20, 50, 20, 50, 60]);
      onSubmit({ text, solved: true });
      return;
    }
    onChange(text ? { text, solved: false } : null);
    if (isFull) {
      ctx.sfx('buzz');
      ctx.buzz([40, 60, 40]);
      setWrong((w) => w + 1);
      setMsg(WRONG_LINES[wrong % WRONG_LINES.length]);
      clearTimeout(msgTimer.current);
      msgTimer.current = setTimeout(() => setMsg(''), 1800);
    }
  };

  const tap = (b) => {
    const { assign: cur, solved: done } = st.current;
    if (locked || done) return;
    const next = cur.slice();
    const at = next.indexOf(b);
    if (at >= 0) {
      next[at] = -1;
      ctx.sfx('swipe');
      ctx.buzz(8);
    } else {
      const free = next.indexOf(-1);
      if (free < 0) return;
      next[free] = b;
      ctx.sfx('tick');
      ctx.buzz(12);
    }
    commit(next);
  };

  const clear = () => {
    if (locked || st.current.solved) return;
    if (st.current.assign.every((b) => b < 0)) return;
    ctx.sfx('whoosh');
    ctx.buzz(16);
    commit(new Array(n).fill(-1));
  };

  // Tastatur (solo på computer): bogstav → næste brik med det bogstav, Backspace → fjern sidste.
  useEffect(() => {
    if (locked || typeof window === 'undefined') return undefined;
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      const { assign: cur, solved: done } = st.current;
      if (done) return;
      if (e.key === 'Backspace') {
        let last = -1;
        cur.forEach((b, i) => { if (b >= 0) last = i; });
        if (last >= 0) tap(cur[last]);
      } else if (e.key === 'Delete' || e.key === 'Escape') {
        clear();
      } else if (e.key && e.key.length === 1) {
        const ch = e.key.toLocaleUpperCase('da-DK');
        if (!normalizeLetters(ch)) return;
        const b = bricks.findIndex((x, j) => x === ch && cur.indexOf(j) < 0);
        if (b >= 0) tap(b);
        else ctx.buzz(30);
      } else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [locked, bricks]);

  const placed = assign.filter((b) => b >= 0).length;
  const bar = html`<div class="m-letters-barrow">
    <${HintTag} q=${q} n=${n} msg=${msg} />
    <button type="button" class="m-letters-clear" onClick=${clear} disabled=${locked || solved || placed === 0}>
      <span class="m-letters-clear-icon" aria-hidden="true">↺</span><span>Ryd</span>
    </button>
  </div>`;

  return html`<div class=${cx('m-letters-in', locked && 'is-locked', solved && 'is-solved')}>
    <${Board} q=${q} seed=${seed} variant="phone" assign=${assign} onTap=${tap} disabled=${locked || solved}
      gold=${solved} wrong=${wrong} boom=${boom} bar=${bar} reduced=${ctx.reducedMotion} />
  </div>`;
}

function MiniWord({ cells, chars, tone, marks }) {
  return html`<div class=${cx('m-letters-mini', `is-${tone}`)}>
    ${cells.map((c, k) => {
      if (c.k === 'gap') return html`<span key=${k} class="m-letters-mini-gap"></span>`;
      if (c.k === 'dash') return html`<span key=${k} class="m-letters-mini-dash">-</span>`;
      const ch = chars[c.i];
      return html`<span key=${k} class=${cx('m-letters-mini-b', !ch && 'is-empty', marks && ch && (marks[c.i] ? 'is-ok' : 'is-bad'))}>${ch || ''}</span>`;
    })}
  </div>`;
}

function Mine({ q, value, result }) {
  const parsed = parseAnswer(q.answer);
  const n = parsed.letters.length;
  const mineChars = decodeText(value && value.text, n);
  const solved = !!(result && result.correct);
  const t = result && typeof result.t === 'number' ? result.t : null;
  const none = !value || !value.text;
  const marks = mineChars.map((c, i) => c === parsed.letters[i]);
  return html`<div class="m-letters-mineview">
    ${solved
      ? html`<div class="m-letters-mine-row">
          <span class="m-letters-mine-label">Dit ord</span>
          <${MiniWord} cells=${parsed.cells} chars=${parsed.letters} tone="gold" />
          <span class="m-letters-mine-note">${t !== null ? `Løst på ${seconds(t)}` : 'Løst!'}</span>
        </div>`
      : html`
        <div class="m-letters-mine-row">
          <span class="m-letters-mine-label">Dit forsøg</span>
          ${none
            ? html`<span class="m-letters-mine-none">Ingen brikker lagt</span>`
            : html`<${MiniWord} cells=${parsed.cells} chars=${mineChars} tone="paper" marks=${marks} />`}
        </div>
        <div class="m-letters-mine-row">
          <span class="m-letters-mine-label">Ordet var</span>
          <${MiniWord} cells=${parsed.cells} chars=${parsed.letters} tone="gold" />
        </div>`}
  </div>`;
}

// ---------------------------------------------------------------------------
// TV
// ---------------------------------------------------------------------------
function TvBar({ q, n }) {
  return html`<div class="m-letters-barrow is-tv"><${HintTag} q=${q} n=${n} /></div>`;
}

function Stage({ q, seed, ctx }) {
  const parsed = useMemo(() => parseAnswer(q.answer), [q.answer]);
  const n = parsed.letters.length;
  const assign = useMemo(() => new Array(n).fill(-1), [n]);
  return html`<div class="m-letters-tv">
    <${Board} q=${q} seed=${seed} variant="tv" assign=${assign} boom bob bar=${html`<${TvBar} q=${q} n=${n} />`} reduced=${ctx.reducedMotion} />
  </div>`;
}

const T_LEAD = 700;
const T_FLY_TOTAL = 2600;
const T_FLY_MAX = 300;
const stepMs = (n) => Math.min(T_FLY_MAX, Math.round(T_FLY_TOTAL / Math.max(1, n)));

function Podium({ entries, show }) {
  const answered = entries.filter((e) => e.value !== null && e.value !== undefined);
  const solvers = entries.filter((e) => e.result && e.result.correct)
    .sort((a, b) => (a.t == null ? 1e12 : a.t) - (b.t == null ? 1e12 : b.t));
  const rest = entries.filter((e) => !(e.result && e.result.correct));
  const MAX = solvers.length > 8 ? 6 : 8;
  const shown = solvers.slice(0, MAX);
  const more = solvers.length - shown.length;
  if (!entries.length) return html`<div class=${cx('m-letters-podium', show && 'is-in')}></div>`;
  return html`<div class=${cx('m-letters-podium', show && 'is-in', shown.length > 4 && 'is-many')}>
    <div class="m-letters-pod-row">
      ${solvers.length
        ? html`<span class="m-letters-pod-label">Løste den:</span>
          <div class="m-letters-pod-list">
            ${shown.map((e, i) => html`<span key=${e.player.pid} class=${cx('m-letters-pod-p', i === 0 && 'is-first')} style=${{ '--i': i }}>
              <${Avatar} emoji=${e.player.avatar} color=${e.player.color} size=${i === 0 ? 'md' : 'sm'} />
              <span class="m-letters-pod-name">${e.player.name}</span>
              <span class="m-letters-pod-t">${typeof e.t === 'number' ? seconds(e.t) : ''}</span>
            </span>`)}
            ${more > 0 ? html`<span class="m-letters-pod-more" style=${{ '--i': shown.length }}>+${num(more)} mere</span>` : null}
          </div>`
        : html`<span class="m-letters-pod-label is-none">${answered.length ? 'Ingen løste den. Bomben vandt.' : 'Ingen nåede at lægge en brik. Bomben vandt.'}</span>`}
    </div>
    ${rest.length && solvers.length ? html`<div class="m-letters-pod-rest">
      <span>Nåede det ikke:</span>
      ${rest.slice(0, 22).map((e) => html`<${Avatar} key=${e.player.pid} emoji=${e.player.avatar} color=${e.player.color} size="xs" title=${e.player.name} />`)}
      ${rest.length > 22 ? html`<span>+${num(rest.length - 22)}</span>` : null}
    </div>` : null}
  </div>`;
}

function Reveal({ q, seed, entries, ctx }) {
  const parsed = useMemo(() => parseAnswer(q.answer), [q.answer]);
  const bricks = useMemo(() => brickLetters(q, seed), [q.id, q.answer, seed]);
  const n = parsed.letters.length;
  const sol = useMemo(() => solution(parsed.letters, bricks), [parsed, bricks]);
  const st = stepMs(n);
  const T_GOLD = T_LEAD + n * st + 250;
  const T_POD = T_GOLD + 700;
  const marks = useMemo(() => {
    const m = [];
    for (let i = 0; i < n; i += 1) m.push(T_LEAD + i * st);
    m.push(T_GOLD, T_POD);
    return m;
  }, [n]);
  const step = useTimeline(marks);
  const rootRef = useRef(null);
  const [vh, setVh] = useState(0);

  useLayoutEffect(() => {
    const el = rootRef.current;
    if (el) setVh(el.clientHeight);
  }, []);

  useEffect(() => {
    if (step < 0) return;
    if (step < n) ctx.sfx(step === n - 1 ? 'ding' : 'pop');
    else if (step === n) {
      ctx.sfx('fanfare');
      const el = rootRef.current;
      if (!el || typeof window === 'undefined') return;
      const r = el.getBoundingClientRect();
      const solvers = entries.filter((e) => e.result && e.result.correct).length;
      const x = (r.left + r.width / 2) / window.innerWidth;
      const y = (r.top + r.height * 0.34) / window.innerHeight;
      ctx.fx.burst({ x, y, color: ['#FFC53D', '#FFE08F', '#FFF9EC'], size: 1.3, shape: 'peony' });
      ctx.fx.confetti({ x, y, count: Math.min(220, 70 + solvers * 14), power: 1.1 });
    } else if (step === n + 1) ctx.sfx('tally');
  }, [step]);

  const assign = sol.map((b, i) => (i <= step ? b : -1));
  const done = step >= n;
  const reserve = vh * 0.3;
  return html`<div class="m-letters-tv is-reveal">
    <${Board} q=${q} seed=${seed} variant="tv" assign=${assign} final=${done} gold=${done} reserve=${reserve}
      rootRef=${rootRef} bar=${html`<${TvBar} q=${q} n=${n} />`} reduced=${ctx.reducedMotion} />
    <div class="m-letters-podwrap" style=${{ height: reserve + 'px' }}>
      <${Podium} entries=${entries} show=${step >= n + 1} />
    </div>
  </div>`;
}

export default defineMechanic({
  type: 'letters',
  name: 'Bogstavbomben',
  icon: '💥',
  verb: 'Saml ordet af brikkerne',
  seconds: 40,
  autoLock: true,
  revealMs: 6500,
  revealMsFor: (q) => {
    const n = parseAnswer(q.answer).letters.length;
    return Math.max(5200, T_LEAD + n * stepMs(n) + 250 + 700 + 1500);
  },
  Input,
  Stage,
  Reveal,
  Mine,
});
