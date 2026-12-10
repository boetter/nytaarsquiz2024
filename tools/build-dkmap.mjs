#!/usr/bin/env node
// ============================================================================
// Bygger site/data/dkmap.js — danmarkskortet til svarformen "Danmarkskortet".
//
// Kilder (hentes manuelt til en midlertidig mappe; de hører IKKE til i repoet):
//   1. GSHHG 2.3.7, fuld opløsning, niveau 1 (kyster):  GSHHS_shp/f/GSHHS_f_L1.shp
//      https://www.soest.hawaii.edu/pwessel/gshhg/gshhg-shp-2.3.7.zip
//      © Wessel & Smith, University of Hawaii / NOAA — LGPL v3 (se licens-teksten i dkmap.js).
//   2. Natural Earth 10m admin 0 countries (public domain) — kun til at afgøre, hvilket land
//      en ø hører til, og til den dansk-tyske landegrænse, der skærer Jylland fri af Tyskland.
//      https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_countries.geojson
//
// Kørsel (fra repo-roden):
//   node tools/build-dkmap.mjs --shp <sti>/GSHHS_f_L1.shp --ne <sti>/ne_10m_admin_0_countries.geojson
//        [--out site/data/dkmap.js] [--eps 1] [--debug <sti>.svg]
//
// Koordinatsystem: ækvirektangulær projektion med cos(56°)-korrektion (afstande passer omkring 56° N).
// Bornholm flyttes ind i en indsat ramme øverst til højre (samme målestok, ren forskydning), så kortet
// bliver højere end bredt og udnytter mobilens flade. project/unproject håndterer rammen entydigt.
// ============================================================================

import fs from 'node:fs';
import path from 'node:path';

// ---------------------------------------------------------------------------
// Faste rammer (skal svare til konstanterne, der skrives i dkmap.js)
// ---------------------------------------------------------------------------
const LAT_MAX = 57.86;
const LAT_MIN = 54.44;
const LON_MIN = 7.88;
const LON_MAX = 12.95; // en stribe af Skåne, så Øresund kan ses
const K = Math.cos((56 * Math.PI) / 180);
const VIEW_W = 1000;
const S = VIEW_W / ((LON_MAX - LON_MIN) * K); // enheder pr. breddegrad
const VIEW_H = Math.round((LAT_MAX - LAT_MIN) * S);

// Bornholm-zonen (geografisk) og rammen den lægges i (i kortets enheder)
const BH = { lonMin: 14.6, lonMax: 15.26, latMin: 54.955, latMax: 55.355 };
const BH_SPLIT_LON = 14.0; // alt øst for denne længde hører til Bornholm-rammen
const INSET_PAD = 10; // luft mellem rammen og kortets kant (enheder)
const INSET_SCALE = 2; // Bornholm tegnes i dobbelt målestok (større trykflade på mobilen)

const bhW = (BH.lonMax - BH.lonMin) * K * S * INSET_SCALE;
const bhH = (BH.latMax - BH.latMin) * S * INSET_SCALE;
const INSET = {
  x: Math.round(VIEW_W - INSET_PAD - bhW),
  y: INSET_PAD,
  w: Math.round(bhW),
  h: Math.round(bhH),
};
const rawX = (lon) => (lon - LON_MIN) * K * S;
const rawY = (lat) => (LAT_MAX - lat) * S;

function project(lat, lon) {
  if (lon >= BH_SPLIT_LON) {
    return { x: INSET.x + (lon - BH.lonMin) * K * S * INSET_SCALE, y: INSET.y + (BH.latMax - lat) * S * INSET_SCALE };
  }
  return { x: rawX(lon), y: rawY(lat) };
}

// ---------------------------------------------------------------------------
// Argumenter
// ---------------------------------------------------------------------------
const args = process.argv.slice(2);
const arg = (name, def) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : def;
};
const SHP = arg('shp');
const NE = arg('ne');
const OUT = arg('out', 'site/data/dkmap.js');
const EPS = parseFloat(arg('eps', '1'));
const DEBUG = arg('debug');
const MIN_KM2 = parseFloat(arg('minkm2', '3'));
if (!SHP || !NE) {
  console.error('Brug: node tools/build-dkmap.mjs --shp GSHHS_f_L1.shp --ne ne_10m_admin_0_countries.geojson [--out site/data/dkmap.js]');
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Shapefile (polygoner, type 5) — minimal læser
// ---------------------------------------------------------------------------
const REGION = { lonMin: 6.5, lonMax: 16.6, latMin: 53.4, latMax: 58.7 };

function readShp(file) {
  const buf = fs.readFileSync(file);
  const rings = [];
  let off = 100;
  while (off + 8 <= buf.length) {
    const lenWords = buf.readInt32BE(off + 4);
    const c = off + 8;
    off = c + lenWords * 2;
    const type = buf.readInt32LE(c);
    if (type !== 5) continue;
    const xmin = buf.readDoubleLE(c + 4);
    const ymin = buf.readDoubleLE(c + 12);
    const xmax = buf.readDoubleLE(c + 20);
    const ymax = buf.readDoubleLE(c + 28);
    if (xmax < REGION.lonMin || xmin > REGION.lonMax || ymax < REGION.latMin || ymin > REGION.latMax) continue;
    const nParts = buf.readInt32LE(c + 36);
    const nPts = buf.readInt32LE(c + 40);
    const partsAt = c + 44;
    const ptsAt = partsAt + nParts * 4;
    for (let p = 0; p < nParts; p += 1) {
      const a = buf.readInt32LE(partsAt + p * 4);
      const b = p + 1 < nParts ? buf.readInt32LE(partsAt + (p + 1) * 4) : nPts;
      const ring = new Array(b - a);
      for (let i = a; i < b; i += 1) {
        ring[i - a] = [buf.readDoubleLE(ptsAt + i * 16), buf.readDoubleLE(ptsAt + i * 16 + 8)];
      }
      rings.push(ring);
    }
  }
  return rings;
}

// ---------------------------------------------------------------------------
// Geometri-hjælpere (ringe som [[lon, lat], …]; første punkt gentages evt. sidst)
// ---------------------------------------------------------------------------
const open = (r) => (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.slice(0, -1) : r.slice());

/** Sutherland–Hodgman mod et akseparallelt rektangel. */
function clipRect(ring, box) {
  let out = open(ring);
  const edges = [
    (p) => p[0] >= box.x0, (p) => p[0] <= box.x1, (p) => p[1] >= box.y0, (p) => p[1] <= box.y1,
  ];
  const cut = [
    (a, b) => [box.x0, a[1] + ((b[1] - a[1]) * (box.x0 - a[0])) / (b[0] - a[0])],
    (a, b) => [box.x1, a[1] + ((b[1] - a[1]) * (box.x1 - a[0])) / (b[0] - a[0])],
    (a, b) => [a[0] + ((b[0] - a[0]) * (box.y0 - a[1])) / (b[1] - a[1]), box.y0],
    (a, b) => [a[0] + ((b[0] - a[0]) * (box.y1 - a[1])) / (b[1] - a[1]), box.y1],
  ];
  for (let e = 0; e < 4; e += 1) {
    const inside = edges[e];
    const input = out;
    out = [];
    if (!input.length) break;
    let prev = input[input.length - 1];
    for (const cur of input) {
      const ci = inside(cur);
      const pi = inside(prev);
      if (ci) {
        if (!pi) out.push(cut[e](prev, cur));
        out.push(cur);
      } else if (pi) out.push(cut[e](prev, cur));
      prev = cur;
    }
  }
  return out;
}

function pointInRing(pt, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Areal i km² (lokal ækvirektangulær tilnærmelse). */
function areaKm2(ring) {
  let a = 0;
  let lat = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    lat += ring[i][1];
  }
  lat /= ring.length;
  return Math.abs(a / 2) * 111.2 * 111.2 * Math.cos((lat * Math.PI) / 180);
}

/** Afstand (grov, i km) fra punkt til nærmeste kant af en ring. */
function distToRingKm(pt, ring) {
  const kx = 111.2 * Math.cos((pt[1] * Math.PI) / 180);
  const ky = 111.2;
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const ax = (ring[j][0] - pt[0]) * kx;
    const ay = (ring[j][1] - pt[1]) * ky;
    const bx = (ring[i][0] - pt[0]) * kx;
    const by = (ring[i][1] - pt[1]) * ky;
    const dx = bx - ax;
    const dy = by - ay;
    const l2 = dx * dx + dy * dy;
    let t = l2 ? -(ax * dx + ay * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    const px = ax + t * dx;
    const py = ay + t * dy;
    best = Math.min(best, Math.hypot(px, py));
  }
  return best;
}

/** Et punkt, der ligger inde i ringen (til klassificering). */
function interiorPoint(ring) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of ring) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  for (let n = 3; n < 40; n += 2) {
    for (let i = 1; i < n; i += 1) {
      for (let j = 1; j < n; j += 1) {
        const p = [x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * j) / n];
        if (pointInRing(p, ring)) return p;
      }
    }
  }
  return ring[0];
}

function segIntersect(a, b, c, d) {
  const r = [b[0] - a[0], b[1] - a[1]];
  const s = [d[0] - c[0], d[1] - c[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-15) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den;
  const u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { t, u, p: [a[0] + t * r[0], a[1] + t * r[1]] };
}

// ---------------------------------------------------------------------------
// Natural Earth: lande til klassificering + landegrænsen DK/DE
// ---------------------------------------------------------------------------
const ne = JSON.parse(fs.readFileSync(NE, 'utf8'));
const NE_RINGS = {};
for (const f of ne.features) {
  const a3 = f.properties.ADM0_A3;
  if (!['DNK', 'DEU', 'SWE', 'NOR', 'POL'].includes(a3)) continue;
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  NE_RINGS[a3] = polys.map((p) => open(p[0])).filter((r) => r.some(([x, y]) => x > REGION.lonMin && x < REGION.lonMax && y > REGION.latMin && y < REGION.latMax));
}

function countryOf(pt) {
  for (const [a3, rings] of Object.entries(NE_RINGS)) if (rings.some((r) => pointInRing(pt, r))) return a3;
  let best = null;
  let bestD = Infinity;
  for (const [a3, rings] of Object.entries(NE_RINGS)) {
    for (const r of rings) {
      const d = distToRingKm(pt, r);
      if (d < bestD) { bestD = d; best = a3; }
    }
  }
  return best;
}

/** Landegrænsen DK/DE fra vest mod øst: NE-Jyllands punkter, der også er tyske punkter. */
function borderChain() {
  const key = (p) => p[0].toFixed(6) + ',' + p[1].toFixed(6);
  const de = new Set();
  for (const r of NE_RINGS.DEU) for (const p of r) de.add(key(p));
  const jut = NE_RINGS.DNK.reduce((a, r) => (r.length > a.length ? r : a), []);
  const n = jut.length;
  const on = jut.map((p) => de.has(key(p)));
  // find det længste sammenhængende stykke (ringen er cirkulær)
  let best = [];
  for (let s = 0; s < n; s += 1) {
    if (!on[s] || on[(s - 1 + n) % n]) continue;
    const run = [];
    for (let i = s; on[i % n] && run.length < n; i += 1) run.push(jut[i % n]);
    if (run.length > best.length) best = run;
  }
  if (best.length < 3) throw new Error('Fandt ikke den dansk-tyske grænse i Natural Earth');
  if (best[0][0] > best[best.length - 1][0]) best.reverse();
  // forlæng begge ender ud i vandet, så GSHHG-kysten krydses med sikkerhed
  const w = best[0];
  const e = best[best.length - 1];
  return [[w[0] - 0.25, w[1]], ...best, [e[0] + 0.012, e[1] + 0.01], [e[0] + 0.04, e[1] + 0.022]];
}

/** Del en ring langs en polylinje (skal krydse præcis to gange). Returnerer [nordlig del, sydlig del]. */
function splitRing(ring, chain) {
  const hits = [];
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    for (let k = 0; k + 1 < chain.length; k += 1) {
      const h = segIntersect(a, b, chain[k], chain[k + 1]);
      if (h) hits.push({ i, t: h.t, k, u: h.u, p: h.p });
    }
  }
  if (hits.length !== 2) throw new Error(`Grænsen krydser fastlandet ${hits.length} gange (forventede 2)`);
  hits.sort((x, y) => x.i - y.i || x.t - y.t);
  const [h1, h2] = hits;
  const arcA = [h1.p];
  for (let i = h1.i + 1; i <= h2.i; i += 1) arcA.push(ring[i]);
  arcA.push(h2.p);
  const arcB = [h2.p];
  for (let i = h2.i + 1; i < ring.length + h1.i + 1; i += 1) arcB.push(ring[i % ring.length]);
  arcB.push(h1.p);
  // grænsestykket mellem de to krydsninger
  const between = (from, to) => {
    const pts = [];
    if (from.k + from.u < to.k + to.u) for (let k = from.k + 1; k <= to.k; k += 1) pts.push(chain[k]);
    else for (let k = from.k; k > to.k; k -= 1) pts.push(chain[k]);
    return pts;
  };
  const ringA = arcA.concat(between(h2, h1));
  const ringB = arcB.concat(between(h1, h2));
  const isDk = (r) => countryOf(interiorPoint(r)) === 'DNK';
  // den danske del er den, der ligger mod nord (og som NE kalder Danmark)
  const aDk = isDk(ringA) && !isDk(ringB) ? true : !isDk(ringA) && isDk(ringB) ? false
    : Math.max(...ringA.map((p) => p[1])) - Math.max(...ringB.map((p) => p[1])) > 0;
  return aDk ? [ringA, ringB] : [ringB, ringA];
}

// ---------------------------------------------------------------------------
// Forenkling (Douglas–Peucker, iterativ) i kortets enheder
// ---------------------------------------------------------------------------
function dp(points, eps) {
  const n = points.length;
  if (n < 4) return points;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = points[a];
    const [bx, by] = points[b];
    const dx = bx - ax;
    const dy = by - ay;
    const l = Math.hypot(dx, dy) || 1e-9;
    let best = -1;
    let bi = -1;
    for (let i = a + 1; i < b; i += 1) {
      const d = Math.abs(dy * points[i][0] - dx * points[i][1] + bx * ay - by * ax) / l;
      const dd = Math.hypot(dx, dy) > 1e-9 ? d : Math.hypot(points[i][0] - ax, points[i][1] - ay);
      if (dd > best) { best = dd; bi = i; }
    }
    if (best > eps) {
      keep[bi] = 1;
      stack.push([a, bi], [bi, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

function simplifyRing(ring, eps) {
  // del ringen ved det fjerneste punktpar, så DP ikke kollapser lukkede ringe
  if (ring.length < 8) return ring;
  let far = 0;
  let fd = -1;
  for (let i = 1; i < ring.length; i += 1) {
    const d = Math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1]);
    if (d > fd) { fd = d; far = i; }
  }
  const a = dp(ring.slice(0, far + 1), eps);
  const b = dp(ring.slice(far).concat([ring[0]]), eps);
  return a.slice(0, -1).concat(b.slice(0, -1));
}

/** SVG-stidata: M x y l dx dy … z — heltal i kortets enheder (relative skridt fra afrundede punkter). */
function toPath(rings) {
  let d = '';
  const fmt = (v) => String(v);
  const pair = (x, y) => {
    const sy = y < 0 ? fmt(y) : ' ' + fmt(y);
    return fmt(x) + sy;
  };
  for (const ring of rings) {
    const pts = [];
    for (const [x, y] of ring) {
      const rx = Math.round(x);
      const ry = Math.round(y);
      const last = pts[pts.length - 1];
      if (last && last[0] === rx && last[1] === ry) continue;
      pts.push([rx, ry]);
    }
    if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
    if (pts.length < 3) continue;
    d += 'M' + pair(pts[0][0], pts[0][1]) + 'l';
    let px = pts[0][0];
    let py = pts[0][1];
    let first = true;
    for (let i = 1; i < pts.length; i += 1) {
      const dx = pts[i][0] - px;
      const dy = pts[i][1] - py;
      px = pts[i][0];
      py = pts[i][1];
      const s = pair(dx, dy);
      d += first || s.charAt(0) === '-' ? s : ' ' + s;
      first = false;
    }
    d += 'z';
  }
  return d;
}

// ---------------------------------------------------------------------------
// Byg
// ---------------------------------------------------------------------------
console.log('Læser GSHHG …');
const raw = readShp(SHP);
console.log(`  ${raw.length} ringe i regionen`);

const chain = borderChain();
const MAIN_BOX = { x0: LON_MIN - 0.12, x1: LON_MAX + 0.12, y0: LAT_MIN - 0.08, y1: LAT_MAX + 0.08 };
const BH_BOX = { x0: BH.lonMin, x1: BH.lonMax, y0: BH.latMin, y1: BH.latMax };

const land = []; // geografiske ringe (Danmark)
const neigh = [];
for (const r0 of raw) {
  const r = open(r0);
  // fastlandet (Eurasien): skær først til en grov boks, så del langs grænsen
  const big = r.length > 50000;
  if (big) {
    const c = clipRect(r, { x0: REGION.lonMin, x1: REGION.lonMax, y0: REGION.latMin, y1: REGION.latMax });
    if (c.length < 3) continue;
    const crossesBorder = c.some((p) => p[0] > 8.5 && p[0] < 9.6 && p[1] > 54.7 && p[1] < 55.0);
    if (crossesBorder) {
      const [dk, rest] = splitRing(c, chain);
      land.push(dk);
      neigh.push(rest);
    } else neigh.push(c);
    continue;
  }
  const ip = interiorPoint(r);
  const who = countryOf(ip);
  if (who === 'DNK') land.push(r);
  else neigh.push(r);
}

// Søer og fjorde, som GSHHG lægger i niveau 2 (bl.a. Limfjorden, Ringkøbing Fjord, Arresø) bliver huller
// i landet, og niveau 3 (øer i dem, fx Mors) bliver land igen. Tegnes med fill-rule: evenodd.
const MIN_LAKE_KM2 = parseFloat(arg('minlake', '30'));
for (const [level, minKm2] of [['L2', MIN_LAKE_KM2], ['L3', MIN_KM2]]) {
  const file = SHP.replace(/_L1\.shp$/, `_${level}.shp`);
  if (file === SHP || !fs.existsSync(file)) {
    console.warn(`  (fandt ikke ${file} — springer ${level} over)`);
    continue;
  }
  let n = 0;
  for (const r0 of readShp(file)) {
    const r = open(r0);
    if (areaKm2(r) < minKm2) continue;
    if (countryOf(interiorPoint(r)) !== 'DNK') continue;
    land.push(r);
    n += 1;
  }
  console.log(`  ${level}: ${n} ${level === 'L2' ? 'søer/fjorde' : 'øer i dem'} med`);
}

/** Klip, projicér og forenkl. */
function build(geoRings, isLand) {
  const out = [];
  let dropped = 0;
  for (const g of geoRings) {
    // hovedkortet (vest for Bornholm-snittet)
    const parts = [];
    const main = clipRect(g, { ...MAIN_BOX, x1: Math.min(MAIN_BOX.x1, BH_SPLIT_LON - 0.01) });
    if (main.length >= 3) parts.push(main);
    if (isLand) {
      const bh = clipRect(g, BH_BOX);
      if (bh.length >= 3) parts.push(bh);
    }
    for (const p of parts) {
      if (isLand && areaKm2(p) < MIN_KM2) { dropped += 1; continue; }
      if (!isLand && areaKm2(p) < 6) continue;
      const pr = p.map(([lon, lat]) => {
        const q = project(lat, lon);
        return [q.x, q.y];
      });
      const s = simplifyRing(pr, isLand ? EPS : EPS * 2.2);
      if (s.length >= 3) out.push(s);
    }
  }
  return { rings: out, dropped };
}

// Limfjordens smalle østlige løb (Aalborg → Hals) mangler i GSHHG, hvor fjorden ellers står som sø.
// Natural Earth har løbet som en smal bugt i Jyllands ring: vi tager netop den bugt ud som en lille
// vandflade (CHANNELS), der tegnes oven på landet i havets farve.
function limfjordChannel() {
  const jut = NE_RINGS.DNK.reduce((a, r) => (r.length > a.length ? r : a), []);
  const inBox = (p) => p[0] > 9.9 && p[0] < 10.33 && p[1] > 56.97 && p[1] < 57.1;
  // længste sammenhængende stykke af ringen i boksen = bugten fra Hals ind til Aalborg og ud igen
  let best = [];
  let run = [];
  for (const p of jut.concat(jut)) {
    if (inBox(p)) run.push(p);
    else {
      if (run.length > best.length) best = run;
      run = [];
    }
  }
  if (best.length < 6) {
    console.warn('  (fandt ikke Limfjordens østlige løb i Natural Earth)');
    return [];
  }
  // spidsen ved Aalborg forlænges en anelse mod vest, så løbet møder GSHHG's Limfjord-sø uden en papirbro
  let w = 0;
  best.forEach((p, i) => { if (p[0] < best[w][0]) w = i; });
  best = best.map((p, i) => (i === w ? [p[0] - 0.012, p[1] + 0.002] : p));
  return [best];
}
const CH = limfjordChannel().map((r) => simplifyRing(r.map(([lon, lat]) => {
  const q = project(lat, lon);
  return [q.x, q.y];
}), EPS));
const CHANNELS = toPath(CH);

const L = build(land, true);
const N = build(neigh, false);
const LAND = toPath(L.rings);
const NEIGHBORS = toPath(N.rings);
const nLandPts = L.rings.reduce((a, r) => a + r.length, 0);
const nNeighPts = N.rings.reduce((a, r) => a + r.length, 0);
console.log(`  Danmark: ${L.rings.length} ringe, ${nLandPts} punkter (${L.dropped} småøer < ${MIN_KM2} km² udeladt)`);
console.log(`  Naboer:  ${N.rings.length} ringe, ${nNeighPts} punkter`);

const r6 = (v) => Math.round(v * 1e6) / 1e6;
const header = `// ============================================================================
// DANMARKSKORTET — GENERERET af tools/build-dkmap.mjs. Ret ikke i hånden; kør scriptet igen.
//
// Kystlinjer: GSHHG 2.3.7 (Global Self-consistent, Hierarchical, High-resolution Geography),
//   fuld opløsning, niveau 1. © Paul Wessel & Walter H. F. Smith, University of Hawaii / NOAA.
//   Distribueret under GNU Lesser General Public License v3 eller senere (LGPL-3.0-or-later):
//   https://www.soest.hawaii.edu/pwessel/gshhg/ — "Permission to use, copy, modify, and distribute
//   this data and its documentation for any purpose is hereby granted, provided that the above
//   copyright notice appear in all copies." Data er forenklet og projiceret (afledt værk, samme licens).
// Landeinddeling og den dansk-tyske grænse: Natural Earth 10m admin 0 (public domain),
//   https://www.naturalearthdata.com/
//
// Projektion: ækvirektangulær med cos(56°)-korrektion (afstandsforholdet passer omkring 56° N).
// Bornholm (alt øst for ${BH_SPLIT_LON}° Ø) ligger i en indsat ramme øverst til højre (INSET) i ${INSET_SCALE} × målestok
// (samme projektion, blot forstørret) — project/unproject håndterer rammen entydigt.
// Stierne er i kortets faste koordinatsystem VIEW (heltal, relative skridt).
// ============================================================================
`;

const body = `
/** Kortets faste koordinatsystem (SVG viewBox 0 0 w h). */
export const VIEW = Object.freeze({ w: ${VIEW_W}, h: ${VIEW_H} });

/** Geografisk udsnit af hovedkortet. */
export const BOUNDS = Object.freeze({ latMin: ${LAT_MIN}, latMax: ${LAT_MAX}, lonMin: ${LON_MIN}, lonMax: ${LON_MAX} });

/** Bornholm-rammen i kortets enheder og det geografiske udsnit, den viser. */
export const INSET = Object.freeze({ x: ${INSET.x}, y: ${INSET.y}, w: ${INSET.w}, h: ${INSET.h},
  latMin: ${BH.latMin}, latMax: ${BH.latMax}, lonMin: ${BH.lonMin}, lonMax: ${BH.lonMax}, splitLon: ${BH_SPLIT_LON}, scale: ${INSET_SCALE} });

const K = ${r6(K)}; // cos(56°)
const S = ${r6(S)}; // enheder pr. breddegrad
const Z = ${INSET_SCALE}; // Bornholm-rammens forstørrelse

/** Kilometer pr. kortenhed på hovedkortet (nord–syd; øst–vest passer omkring 56° N). I Bornholm-rammen: del med INSET.scale. */
export const KM_PER_UNIT = ${r6(111.195 / S)};

/**
 * Geografisk punkt → kortkoordinater { x, y } i VIEW. Punkter øst for INSET.splitLon (Bornholm)
 * lægges i den indsatte ramme.
 * @param {number} lat @param {number} lon
 */
export function project(lat, lon) {
  if (lon >= ${BH_SPLIT_LON}) return { x: ${INSET.x} + (lon - ${BH.lonMin}) * K * S * Z, y: ${INSET.y} + (${BH.latMax} - lat) * S * Z };
  return { x: (lon - ${LON_MIN}) * K * S, y: (${LAT_MAX} - lat) * S };
}

/** Ligger kortpunktet i Bornholm-rammen? */
export function inInset(x, y) {
  return x >= ${INSET.x} && x <= ${INSET.x + INSET.w} && y >= ${INSET.y} && y <= ${INSET.y + INSET.h};
}

/**
 * Kortkoordinater → geografisk punkt { lat, lon }. Inde i Bornholm-rammen gælder rammens udsnit.
 * @param {number} x @param {number} y
 */
export function unproject(x, y) {
  if (inInset(x, y)) return { lat: ${BH.latMax} - (y - ${INSET.y}) / (S * Z), lon: ${BH.lonMin} + (x - ${INSET.x}) / (K * S * Z) };
  return { lat: ${LAT_MAX} - y / S, lon: ${LON_MIN} + x / (K * S) };
}

/** Danmarks landflader (SVG-stidata). */
export const LAND = '${LAND}';

/** Nabolandenes kyster — Sverige og Tyskland (SVG-stidata, tegnes svagt). */
export const NEIGHBORS = '${NEIGHBORS}';

/** Smalle vandløb, som kystdataene mangler (Limfjorden Aalborg → Hals). Tegnes i havets farve oven på LAND. */
export const CHANNELS = '${CHANNELS}';
`;

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, header + body);
const size = fs.statSync(OUT).size;
console.log(`Skrev ${OUT}: ${(size / 1024).toFixed(1)} KB (VIEW ${VIEW_W}×${VIEW_H}, ramme ${JSON.stringify(INSET)})`);

if (DEBUG) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VIEW_W} ${VIEW_H}" width="${VIEW_W}" height="${VIEW_H}" style="background:#0B1026">
<path d="${NEIGHBORS}" fill="#1F2857" stroke="#323E7E" stroke-width="1"/>
<rect x="${INSET.x}" y="${INSET.y}" width="${INSET.w}" height="${INSET.h}" fill="#0B1026" stroke="#7E88BC"/>
<path d="${LAND}" fill-rule="evenodd" fill="#FFF4DC" stroke="#1A1633" stroke-width="1"/>
<path d="${CHANNELS}" fill="#0B1026" stroke="#1A1633" stroke-width="1"/>
</svg>`;
  fs.writeFileSync(DEBUG, svg);
}
