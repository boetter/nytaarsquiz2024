// Danmarkskortet (site/data/dkmap.js): projektion, rundtur og at kendte byer lander på land.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { VIEW, INSET, LAND, NEIGHBORS, CHANNELS, KM_PER_UNIT, project, unproject, inInset } from '../../site/data/dkmap.js';
import { distanceKm } from '../../site/js/game/judge.js';
import { DK_BOUNDS } from '../../site/js/game/schema.js';
import { QUESTIONS } from '../../site/data/questions.js';

/** Læs stidata af formen "M x y l dx dy … z" til ringe af absolutte punkter. */
function parseRings(d) {
  const rings = [];
  const re = /([MlLz])([^MlLz]*)/g;
  let m;
  let cur = null;
  let x = 0;
  let y = 0;
  while ((m = re.exec(d))) {
    const nums = (m[2].match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
    if (m[1] === 'M') {
      x = nums[0];
      y = nums[1];
      cur = [[x, y]];
      rings.push(cur);
    } else if (m[1] === 'l') {
      for (let i = 0; i + 1 < nums.length; i += 2) {
        x += nums[i];
        y += nums[i + 1];
        cur.push([x, y]);
      }
    }
  }
  return rings;
}

const LAND_RINGS = parseRings(LAND);

/** Lige/ulige-reglen (som fill-rule: evenodd): søer er huller, øer i søer er land igen. */
function onLand(px, py) {
  let inside = false;
  for (const r of LAND_RINGS) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i, i += 1) {
      const [xi, yi] = r[i];
      const [xj, yj] = r[j];
      if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

/** Afstand i km fra et kortpunkt til nærmeste kystlinje. */
function coastKm(px, py) {
  let best = Infinity;
  for (const r of LAND_RINGS) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i, i += 1) {
      const [ax, ay] = r[j];
      const [bx, by] = r[i];
      const dx = bx - ax;
      const dy = by - ay;
      const l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
      best = Math.min(best, Math.hypot(ax + t * dx - px, ay + t * dy - py));
    }
  }
  return best * KM_PER_UNIT;
}

const CITIES = [
  ['København', 55.676, 12.568],
  ['Aarhus', 56.157, 10.211],
  ['Skagen', 57.725, 10.579],
  ['Rønne', 55.101, 14.706],
  ['Esbjerg', 55.476, 8.459],
  ['Gedser', 54.575, 11.926],
  ['Odense', 55.396, 10.388],
  ['Aalborg', 57.048, 9.919],
  ['Sønderborg', 54.909, 9.792],
  ['Nykøbing Mors', 56.795, 8.862],
  ['Læsø (Byrum)', 57.25, 11.0],
  ['Anholt', 56.712, 11.556],
  ['Samsø (Tranebjerg)', 55.84, 10.6],
  ['Stege (Møn)', 54.986, 12.284],
  ['Nakskov', 54.831, 11.136],
];

describe('dkmap: data', () => {
  test('stierne findes og er ikke for store', () => {
    assert.ok(LAND.length > 5000 && LAND.length < 70000, `LAND ${LAND.length} tegn`);
    assert.ok(NEIGHBORS.length > 500);
    assert.equal(typeof CHANNELS, 'string');
    assert.ok(LAND_RINGS.length >= 20, `${LAND_RINGS.length} ringe`);
  });
  test('VIEW er højere end bredt (Bornholm i ramme)', () => {
    assert.ok(VIEW.h > VIEW.w);
    assert.ok(INSET.x + INSET.w <= VIEW.w && INSET.y >= 0);
  });
});

describe('dkmap: byer lander på kortet og på land', () => {
  for (const [name, lat, lon] of CITIES) {
    test(name, () => {
      const p = project(lat, lon);
      assert.ok(p.x > 0 && p.x < VIEW.w && p.y > 0 && p.y < VIEW.h, `${name} uden for kortet: ${p.x}, ${p.y}`);
      const land = onLand(p.x, p.y);
      const km = land ? 0 : coastKm(p.x, p.y);
      assert.ok(land || km < 2.5, `${name} ligger ${km.toFixed(1)} km ude i vandet`);
    });
  }
  test('Bornholm-rammen dækker ingen andre danske øer (Læsø, Anholt, Hesselø …)', () => {
    for (const r of LAND_RINGS) {
      const inside = r.filter(([x, y]) => inInset(x, y)).length;
      const bornholmish = r.every(([x, y]) => inInset(x, y));
      assert.ok(inside === 0 || bornholmish, 'en ring stikker ind i Bornholm-rammen');
    }
  });
  test('Bornholm-rammen er stor nok at ramme (≥ 56 px på et 207 px bredt kort)', () => {
    assert.ok((INSET.w / VIEW.w) * 207 >= 50 && (INSET.h / VIEW.w) * 207 >= 56);
  });
  test('Rønne ligger i Bornholm-rammen, København ikke', () => {
    const r = project(55.101, 14.706);
    const k = project(55.676, 12.568);
    assert.ok(inInset(r.x, r.y));
    assert.ok(!inInset(k.x, k.y));
  });
});

describe('dkmap: project/unproject', () => {
  test('rundtur < 1e-6 for byerne og et gitter over hovedkortet og Bornholm', () => {
    const pts = CITIES.map(([, lat, lon]) => [lat, lon]);
    // hovedkortet — undtagen det stykke Kattegat/Vestsverige, som Bornholm-rammen dækker
    for (let lat = 54.5; lat <= 57.8; lat += 0.13) {
      for (let lon = 7.95; lon <= 12.9; lon += 0.17) {
        const p = project(lat, lon);
        if (!inInset(p.x, p.y)) pts.push([lat, lon]);
      }
    }
    for (let lat = 54.97; lat <= 55.34; lat += 0.03) for (let lon = 14.62; lon <= 15.24; lon += 0.04) pts.push([lat, lon]);
    for (const [lat, lon] of pts) {
      const p = project(lat, lon);
      const g = unproject(p.x, p.y);
      assert.ok(Math.abs(g.lat - lat) < 1e-6 && Math.abs(g.lon - lon) < 1e-6, `${lat},${lon} → ${g.lat},${g.lon}`);
    }
  });
  test('afstandsforholdet passer omkring 56° N (±4 %)', () => {
    const a = project(56, 9);
    const b = project(56, 10);
    const c = project(56.5, 9);
    const ew = Math.hypot(b.x - a.x, b.y - a.y) * KM_PER_UNIT;
    const ns = Math.hypot(c.x - a.x, c.y - a.y) * KM_PER_UNIT;
    assert.ok(Math.abs(ew / distanceKm(56, 9, 56, 10) - 1) < 0.04, `øst–vest ${ew}`);
    assert.ok(Math.abs(ns / distanceKm(56, 9, 56.5, 9) - 1) < 0.04, `nord–syd ${ns}`);
  });
  test('hele DK_BOUNDS vest for Bornholm-snittet ligger på kortet', () => {
    for (const lat of [DK_BOUNDS.latMin, DK_BOUNDS.latMax]) {
      for (const lon of [DK_BOUNDS.lonMin, 12.3]) {
        const p = project(lat, lon);
        assert.ok(p.x >= 0 && p.x <= VIEW.w && p.y >= 0 && p.y <= VIEW.h, `${lat},${lon}`);
      }
    }
  });
});

describe('dkmap: alle kortspørgsmål i banken lander på kortet', () => {
  for (const q of QUESTIONS.filter((x) => x.type === 'map')) {
    test(`${q.id} (${q.place})`, () => {
      const p = project(q.lat, q.lon);
      assert.ok(p.x > 0 && p.x < VIEW.w && p.y > 0 && p.y < VIEW.h, `${q.id} uden for kortet`);
      const g = unproject(p.x, p.y);
      assert.ok(Math.abs(g.lat - q.lat) < 1e-6 && Math.abs(g.lon - q.lon) < 1e-6);
    });
  }
});
