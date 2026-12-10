// Fyrværkeri- og konfettilaget: "LYS PÅ HIMLEN mod PAPIR PÅ BORDET".
//
//   const sky = createSky(hostEl, { maxParticles: 2500 });
//   sky.rocket({ x, y?, color, size?, label?, shape? })
//   sky.burst({ x, y, color, size?, shape? })        // se SHAPES: 'peony' | 'ring' | 'willow' | 'crackle' | 'palm' |
//                                                    //   'double' | 'chrys' | 'kamuro' | 'strobe'
//   sky.confetti({ x?, y?, colors?, count?, power? })
//   sky.rain({ colors?, ms?, count? })
//   sky.emoji({ x, emoji, size? })
//   sky.show(level)                                  // 0 fra · 1 spredt · 2 jævnt · 3 finale (koreograferede bølger)
//   sky.clear(); sky.resize(); sky.destroy(); sky.stats()
//   sky.onSound = (name, opts) => {}                 // 'launch' | 'boom' | 'crackle'
//
// To canvas-lag i værtselementet:
//   lys   — additiv blanding ('lighter'); kort efterglød med 'destination-out' (maler aldrig sort).
//           Tegnes i lavere opløsning på store skærme (gløden tåler opskalering).
//   papir — almindelig blanding; ryddes hver frame (konfetti, emoji, navne ved eksplosioner).
// Løkken kører kun, når noget lever, og holder pause, når fanen er skjult.
//
// Fysik: hver stjerne følger en lukket formel (luftmodstand k og tyngde g):
//   x(t) = x0 + vx·e,  y(t) = y0 + vy·e + g·(t − e)/k,  e = (1 − e^(−kt))/k
// Derfor kan halerne tegnes ved at slå stjernens egen bane op et øjeblik tilbage i tiden —
// lange, buede haler uden at gemme nogen historik pr. partikel.

const TAU = Math.PI * 2;
const PERSIST = 0.5;      // andel af lyslaget, der bliver stående fra frame til frame (ved 60 fps)

export const CONFETTI_COLORS = ['#FF4F6D', '#FF8A3D', '#FFD23F', '#2EDFA3', '#39C6FF', '#6C7BFF', '#B872FF', '#FF6FCF'];
export const GOLD = '#FFC53D';
const GOLD_LIGHT = '#FFE08F';
const SPARK_WHITE = '#FFF6E0';
export const SHAPES = ['peony', 'ring', 'willow', 'crackle', 'palm', 'double', 'chrys', 'kamuro', 'strobe'];

const LABEL_FONT = "'Bricolage', 'Avenir Next', 'Segoe UI', system-ui, sans-serif";
const EMOJI_FONT = "'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', 'Twemoji Mozilla', sans-serif";

// Partikeltyper på lyslaget
const STAR = 0;   // stjerne fra en eksplosion (hoved + evt. hale)
const EMBER = 1;  // glimmer/gnist (lille, blinker)
const CRACK = 2;  // knitre-knald (kort, hvidt)

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
const jitter = (w) => 1 + (Math.random() + Math.random() - 1) * w;   // trekantfordelt omkring 1, ±w
const WHITE = [255, 255, 255];

function parseHex(hex) {
  if (typeof hex !== 'string') return null;
  let h = hex.trim().replace(/^#/, '');
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const toHex = (rgb) => '#' + rgb.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
const mixRgb = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const rgba = (c, a) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;

function colorList(c, fallback) {
  const arr = Array.isArray(c) ? c : c ? [c] : [];
  const out = arr.filter((h) => parseHex(h));
  return out.length ? out : fallback.slice();
}
const isGoldish = (hex) => { const c = parseHex(hex); return !!c && c[0] > 200 && c[1] > 150 && c[2] < 170; };

// --- sprites -------------------------------------------------------------------------
// Glødesprites deles mellem alle himle, i faste størrelser ("mipmaps", laves først ved behov),
// så hovederne kan tegnes uskaleret på hele pixels — den billigste vej i både GPU- og software-canvas.
const MIP_SIZES = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16, 18, 20, 22, 24, 26, 28, 31, 34, 37, 40, 44, 48, 53, 58, 64];
const MIP_FOR = [];
for (let px = 0; px <= 64; px++) {
  let i = 0;
  while (i < MIP_SIZES.length - 1 && MIP_SIZES[i] < px) i++;
  MIP_FOR.push(i);
}

// Stjernehoved: hvidglødende kerne → mættet farve → blød glorie.
function paintGlow(size, rgb, coreMix, whiteCenter) {
  const core = mixRgb(rgb, WHITE, coreMix);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d');
  const h = size / 2;
  const gr = x.createRadialGradient(h, h, 0, h, h, h);
  gr.addColorStop(0, whiteCenter ? 'rgba(255,255,255,1)' : rgba(core, 1));
  gr.addColorStop(0.09, rgba(core, 1));
  gr.addColorStop(0.2, rgba(rgb, 0.95));
  gr.addColorStop(0.32, rgba(rgb, 0.55));
  gr.addColorStop(0.5, rgba(rgb, 0.2));
  gr.addColorStop(0.74, rgba(rgb, 0.05));
  gr.addColorStop(1, rgba(rgb, 0));
  x.fillStyle = gr;
  x.fillRect(0, 0, size, size);
  return c;
}
// Blødt, gaussisk lys til glimt ved eksplosioner (ingen synlige ringe i gradienten).
function paintSoft(size, rgb) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d');
  const h = size / 2;
  const gr = x.createRadialGradient(h, h, 0, h, h, h);
  const hot = mixRgb(rgb, WHITE, 0.5);
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const a = Math.exp(-t * t * 5) * (1 - t);
    gr.addColorStop(t, rgba(mixRgb(hot, rgb, Math.min(1, t * 2.5)), a.toFixed(3)));
  }
  x.fillStyle = gr;
  x.fillRect(0, 0, size, size);
  return c;
}
const spriteCache = new Map();
function glowSprite(key, rgb, coreMix, whiteCenter) {
  let s = spriteCache.get(key);
  if (s) return s;
  s = { rgb, coreMix, whiteCenter, big: null, soft: null, mips: [] };
  spriteCache.set(key, s);
  return s;
}
const bigOf = (s) => s.big || (s.big = paintGlow(128, s.rgb, s.coreMix, s.whiteCenter));
const softOf = (s) => s.soft || (s.soft = paintSoft(128, s.rgb));
const mipOf = (s, i) => s.mips[i] || (s.mips[i] = paintGlow(MIP_SIZES[i], s.rgb, s.coreMix, s.whiteCenter));

const emojiCache = new Map();
function emojiSprite(emoji) {
  let s = emojiCache.get(emoji);
  if (s) return s;
  s = document.createElement('canvas');
  s.width = s.height = 128;
  const x = s.getContext('2d');
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.font = `100px ${EMOJI_FONT}`;
  x.fillText(emoji, 64, 70);
  if (emojiCache.size > 60) emojiCache.clear();
  emojiCache.set(emoji, s);
  return s;
}

function reducedMotionQuery() {
  try {
    return window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  } catch (e) {
    return null;
  }
}

// Himmel uden virkning (ingen vært, ingen canvas, efter destroy …): samme API, gør intet.
function nullSky() {
  const noop = () => {};
  return {
    rocket: noop, burst: noop, confetti: noop, rain: noop, emoji: noop, show: noop,
    clear: noop, resize: noop, destroy: noop, onSound: null,
    stats: () => ({ running: false, light: 0, paper: 0, rockets: 0, quality: 1, level: 0 }),
  };
}

// Tilfældig rotation i 3D (ZYZ-Euler med jævnt fordelt hældning) → 3×3-matrix.
function randomRotation() {
  const a = rnd(0, TAU), b = Math.acos(rnd(-1, 1)), c = rnd(0, TAU);
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cc = Math.cos(c), sc = Math.sin(c);
  return [
    ca * cb * cc - sa * sc, -ca * cb * sc - sa * cc, ca * sb,
    sa * cb * cc + ca * sc, -sa * cb * sc + ca * cc, sa * sb,
    -sb * cc, sb * sc, cb,
  ];
}
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

// Baggrundsshowets niveauer 1 og 2 (3 er koreograferet, se runFinale)
const SHOW = {
  1: { gap: [3, 4], size: [0.55, 0.85], y: [0.12, 0.34], sides: true, pair: 0, gold: 0.2,
    shapes: ['peony', 'peony', 'chrys', 'ring', 'willow', 'strobe'] },
  2: { gap: [0.95, 1.45], size: [0.8, 1.3], y: [0.12, 0.42], sides: false, pair: 0.18, gold: 0.25,
    shapes: ['peony', 'peony', 'chrys', 'chrys', 'ring', 'double', 'willow', 'crackle', 'palm', 'kamuro', 'strobe'] },
};

// Bredder (CSS-px) og alfa-trin til halernes samlede streger
const TAIL_W = [0.8, 1.2, 1.7, 2.4, 3.3, 4.6, 6.4, 9];
const TAIL_ALV = 6;
const TAIL_PER = TAIL_W.length * TAIL_ALV;

export function createSky(hostEl, opts = {}) {
  if (!hostEl || typeof document === 'undefined') return nullSky();

  const lightCv = document.createElement('canvas');
  const paperCv = document.createElement('canvas');
  const lc = lightCv.getContext('2d');
  const pc = paperCv.getContext('2d');
  if (!lc || !pc) return nullSky();

  for (const cv of [lightCv, paperCv]) {
    cv.setAttribute('aria-hidden', 'true');
    cv.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;display:block;';
  }
  lightCv.className = 'fx-sky-light';
  paperCv.className = 'fx-sky-paper';
  try {
    if (getComputedStyle(hostEl).position === 'static') hostEl.style.position = 'relative';
  } catch (e) { /* ignorer */ }
  hostEl.appendChild(lightCv);
  hostEl.appendChild(paperCv);

  const maxParticles = clamp(num(opts.maxParticles, 2500), 100, 20000);
  const maxPaper = clamp(Math.round(maxParticles * 0.56), 80, 6000);
  // Glimmer/gnister må højst fylde 45 % af loftet, så nye eksplosioner altid har stjerner nok.
  const emberCap = Math.round(maxParticles * 0.45);

  // --- tilstand ---------------------------------------------------------------
  let W = 0, H = 0, S = 1, dpr = 1;
  let destroyed = false;
  let raf = 0;
  let inFrame = false;      // sand, mens frame() arbejder (se wake())
  let last = 0;
  let idleFor = 0;          // sekunder uden levende lys (lyslaget toner ud imens)
  let lightDirty = false;
  let paperDirty = false;
  let quality = 1;          // 0.35..1 — adaptiv (fjerner ANTAL, ikke størrelse)
  let emaFrame = 16.7, emaWork = 4;
  let sinceAdapt = 0;
  let simTime = 0;          // simuleret tid i sekunder
  let level = 0;
  let showTimer = 0;
  let reduced = false;
  let nEmber = 0;
  let lastBoomAt = -10;     // simuleret tid for seneste eksplosion/komet (finalen holder himlen fyldt)
  let nextWaveAt = 0;
  let waveNo = 0;
  const cues = [];          // planlagte affyringer i finalen: { at, fn }
  const fixedLightRes = typeof opts.lightScale === 'number';
  let baseRes = 1;
  let lightRes = fixedLightRes ? clamp(opts.lightScale, 0.3, 1) : 1;

  const parts = [];         // lyslagets partikler
  const pool = [];
  const rockets = [];
  const flashes = [];
  const labels = [];
  const paper = [];         // konfetti
  const paperPool = [];
  const floats = [];        // emoji
  const rains = [];

  // Farvepalet pr. himmel: indeks → { spr, stroke, hot, dim, tb }; hver farve får tre varianter:
  // hvidglødende (start), mættet (midt), mørk glød (slut).
  const pal = [];
  const palIdx = new Map();
  const tbuckets = [];      // halestreger: [palet*TAIL_PER + bredde*TAIL_ALV + alfa] → [x0,y0,x1,y1, …]
  const usedB = [];
  function addPal(key, rgb, coreMix, whiteCenter) {
    const i = pal.length;
    pal.push({ spr: glowSprite(key, rgb, coreMix, whiteCenter), stroke: toHex(mixRgb(rgb, WHITE, 0.14)), hot: i, dim: i });
    palIdx.set(key, i);
    for (let k = 0; k < TAIL_PER; k++) tbuckets.push([]);
    return i;
  }
  function ci(hex) {
    let i = palIdx.get(hex);
    if (i !== undefined) return i;
    const rgb = parseHex(hex) || [255, 197, 61];
    i = addPal(hex, rgb, 0.62, true);
    const h = addPal(hex + '/h', mixRgb(rgb, WHITE, 0.72), 0.85, true);
    const d = addPal(hex + '/d', mixRgb(rgb.map((v) => v * 0.6), [200, 72, 18], 0.22), 0.18, false);
    for (const k of [i, h, d]) { pal[k].hot = h; pal[k].dim = d; }
    return i;
  }
  const CI_WHITE = ci(SPARK_WHITE);
  const CI_GOLD = ci(GOLD);
  const CI_GOLD_LIGHT = ci(GOLD_LIGHT);

  // Papirfarver: forside + bagside (mørkere), så vendingen kan ses.
  const paperShade = new Map();
  function shade(hex) {
    let s = paperShade.get(hex);
    if (s) return s;
    const rgb = parseHex(hex) || [255, 197, 61];
    s = { front: toHex(rgb), back: toHex(rgb.map((v) => v * 0.68)) };
    paperShade.set(hex, s);
    return s;
  }

  const mq = reducedMotionQuery();
  reduced = !!(mq && mq.matches);
  const onMq = (e) => { reduced = !!e.matches; if (reduced) level = 0; };
  if (mq) {
    if (mq.addEventListener) mq.addEventListener('change', onMq);
    else if (mq.addListener) mq.addListener(onMq);
  }

  // Indlæs skriften til navnene (ellers tegner canvas med reserveskrift første gang).
  try {
    if (document.fonts && document.fonts.load) document.fonts.load(`800 40px ${LABEL_FONT}`).catch(() => {});
  } catch (e) { /* ignorer */ }

  // --- størrelse ----------------------------------------------------------------
  function resize() {
    if (destroyed) return;
    const w = hostEl.clientWidth || 0;
    const h = hostEl.clientHeight || 0;
    if (w < 2 || h < 2) return;
    let d = Math.min(window.devicePixelRatio || 1, 1.5);
    if (w * d > 2600) d = 1;
    if (w === W && h === H && d === dpr) return;
    const fx = W ? w / W : 1, fy = H ? h / H : 1;
    if (W && H && (fx !== 1 || fy !== 1)) {
      // Flyt alt med, så et show fortsætter pænt efter en ændring af størrelsen.
      for (const p of parts) { p.x *= fx; p.y *= fy; p.ox *= fx; p.oy *= fy; p.vx *= fx; p.vy *= fy; p.g *= fy; }
      for (const r of rockets) { r.x0 *= fx; r.y0 *= fy; r.tx *= fx; r.ty *= fy; r.x *= fx; r.y *= fy; }
      for (const f of flashes) { f.x *= fx; f.y *= fy; f.r *= fy; }
      for (const l of labels) { l.x *= fx; l.y *= fy; }
      for (const p of paper) { p.x *= fx; p.y *= fy; }
      for (const e of floats) { e.x0 *= fx; e.y *= fy; }
    }
    W = w; H = h; dpr = d; S = H / 1080;
    // Store skærme: lyslaget i 3/4 opløsning (gløden er blød alligevel — det er dér, fyldraten går).
    baseRes = W * dpr > 1300 ? 0.75 : 1;
    if (!fixedLightRes) lightRes = quality < 0.5 ? baseRes * 0.8 : baseRes;
    sizeLight();
    paperCv.width = Math.round(W * dpr);
    paperCv.height = Math.round(H * dpr);
    pc.setTransform(dpr, 0, 0, dpr, 0, 0);
    lightDirty = paperDirty = false;
  }

  function sizeLight() {
    const k = dpr * lightRes;
    lightCv.width = Math.max(1, Math.round(W * k));
    lightCv.height = Math.max(1, Math.round(H * k));
    lc.setTransform(k, 0, 0, k, 0, 0);
    lightDirty = false;
  }
  function setLightRes(r) {
    if (fixedLightRes || r === lightRes) return;
    lightRes = r;
    if (W) sizeLight();
  }

  let ro = null;
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(() => resize());
    ro.observe(hostEl);
  } else {
    window.addEventListener('resize', resize);
  }
  resize();

  // --- løkken -----------------------------------------------------------------
  const onVis = () => {
    if (document.hidden) {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    } else {
      wake();
    }
  };
  document.addEventListener('visibilitychange', onVis);

  function wake() {
    // Kaldes også inde fra frame() (showet affyrer raketter): da må der IKKE startes en ekstra
    // løkke — ellers kører simulationen flere gange pr. billede og løber løbsk.
    if (destroyed || raf || inFrame || document.hidden) return;
    if (!W) resize();
    last = performance.now();
    idleFor = 0;
    raf = requestAnimationFrame(frame);
  }

  function frame(now) {
    raf = 0;
    if (destroyed) return;
    const interval = now - last;
    last = now;
    // fixedStep (kun til test/skærmbilleder): fast tidsskridt pr. frame, så en langsom maskine viser
    // præcis de samme billeder som en hurtig — bare i slowmotion.
    const dt = opts.fixedStep > 0 ? opts.fixedStep : clamp(interval / 1000, 0, 0.05);
    const t0 = performance.now();

    inFrame = true;
    try {
      simTime += dt;
      if (!W) resize();
      if (W) {
        if (level > 0) runShow(dt);
        if (rains.length) runRain(dt);
        stepLight(dt);
        drawLight(dt);
        stepPaper(dt);
        drawPaper();
      }
    } finally {
      inFrame = false;
    }

    const work = performance.now() - t0;
    adapt(interval, work);

    const lightAlive = parts.length || rockets.length || flashes.length;
    if (lightAlive || level > 0) idleFor = 0; else idleFor += dt;

    const paperAlive = labels.length || paper.length || floats.length || rains.length;
    // Lyslaget får lov at tone helt ud, før løkken stopper.
    if (lightAlive || paperAlive || level > 0 || (lightDirty && idleFor < 0.4)) {
      raf = requestAnimationFrame(frame);
    } else {
      if (lightDirty) { lc.clearRect(0, 0, W, H); lightDirty = false; }
      if (paperDirty) { pc.clearRect(0, 0, W, H); paperDirty = false; }
    }
  }

  // Adaptiv kvalitet: mål frametiden; skru hurtigt ned, når det hakker, og langsomt op igen.
  function adapt(interval, work) {
    if (interval <= 0 || interval > 400) return; // første frame / efter pause
    emaFrame += (interval - emaFrame) * 0.15;
    emaWork += (work - emaWork) * 0.15;
    if (opts.adaptive === false) return;
    sinceAdapt += interval;
    if (sinceAdapt < 400) return;
    if ((emaFrame > 24 || emaWork > 11) && quality > 0.35) {
      quality = Math.max(0.35, quality * clamp(19 / emaFrame, 0.6, 0.88));
      if (quality < 0.5) setLightRes(baseRes * 0.8);
      sinceAdapt = 0;
    } else if (emaFrame < 18.5 && emaWork < 6 && quality < 1 && sinceAdapt > 2500) {
      quality = Math.min(1, quality * 1.08);
      if (quality >= 0.95) setLightRes(baseRes);
      sinceAdapt = 0;
    } else if (emaFrame <= 24 && sinceAdapt > 2500) {
      sinceAdapt = 0;
    }
  }

  // --- partikler ------------------------------------------------------------
  function budget() {
    return Math.max(0, Math.floor(maxParticles * quality) - parts.length);
  }

  function spawn(kind, x, y, vx, vy, life, d, c) {
    const p = pool.pop() || {};
    p.kind = kind; p.ox = p.x = x; p.oy = p.y = y; p.vx = vx; p.vy = vy;
    p.k = 3; p.g = 0.25 * H;
    p.age = 0; p.life = life; p.d = d; p.c = c;
    p.a = 0; p.dc = c; p.dd = d;
    p.hot = 0; p.fadeAt = 0.6; p.dimAt = 0.7; p.flick = 0; p.strobe = 0; p.sph = 0;
    p.tail = 0; p.tseg = 0; p.tw = 0;
    p.emit = 0; p.emitAcc = Math.random(); p.emitLife = 0.5; p.emitC = c; p.emitD = d * 0.4;
    p.crack = false; p.group = null;
    if (kind === EMBER) nEmber++;
    parts.push(p);
    return p;
  }
  function free(i) {
    const p = parts[i];
    parts[i] = parts[parts.length - 1];
    parts.pop();
    if (p.kind === EMBER) nEmber--;
    p.group = null;
    pool.push(p);
  }

  // Glimmer: små gnister, der hænger, blinker og daler.
  function ember(x, y, vx, vy, life, d, c) {
    const q = spawn(EMBER, x, y, vx, vy, life, d, c);
    q.k = 2.4; q.g = 0.16 * H; q.flick = 0.01; q.fadeAt = 0.35; q.dimAt = 0.5;
    return q;
  }

  function rocketPos(r, t) {
    const u = clamp(t / r.T, 0, 1);
    const e = 1 - Math.pow(1 - u, 2.2);
    RP.x = r.x0 + (r.tx - r.x0) * u + Math.sin(t * r.wob) * r.wamp * (1 - u);
    RP.y = r.y0 + (r.ty - r.y0) * e;
  }
  const RP = { x: 0, y: 0 };

  function stepLight(dt) {
    // Raketter: let slingrende opstigning med gnistrende hale.
    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i];
      r.t += dt;
      if (r.t < 0) continue; // venter på sin tur i en salve
      const px = r.x, py = r.y;
      rocketPos(r, r.t);
      r.x = RP.x; r.y = RP.y;
      r.emitAcc += dt * r.rate * quality;
      while (r.emitAcc >= 1) {
        r.emitAcc -= 1;
        if (nEmber >= emberCap || parts.length >= maxParticles) { r.emitAcc = 0; break; }
        const f = Math.random();
        const q = ember(px + (r.x - px) * f, py + (r.y - py) * f, rnd(-45, 45) * S * r.sq, rnd(20, 130) * S,
          rnd(0.25, 0.7), rnd(7, 11) * S * r.sq, Math.random() < 0.7 ? CI_GOLD : CI_GOLD_LIGHT);
        q.k = 3; q.g = 0.3 * H; q.flick = 0.3;
      }
      if (r.t >= r.T) {
        rockets.splice(i, 1);
        explode(r.tx, r.ty, r.colors, r.size, r.shape, r.label);
      }
    }

    // Glimt
    for (let i = flashes.length - 1; i >= 0; i--) {
      const f = flashes[i];
      f.age += dt;
      if (f.age >= f.life) flashes.splice(i, 1);
    }

    // Partikler: position fra den lukkede formel, udseende fra alderen.
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.age += dt;
      if (p.age < 0) { p.a = 0; continue; } // forsinket knald
      if (p.age >= p.life) {
        if (p.crack) crackle(p);
        free(i);
        continue;
      }
      const t = p.age, k = p.k;
      const f = Math.exp(-k * t), e = (1 - f) / k;
      p.x = p.ox + p.vx * e;
      p.y = p.oy + p.vy * e + p.g * (t - e) / k;
      const u = t / p.life;
      let a = u < p.fadeAt ? 1 : 1 - (u - p.fadeAt) / (1 - p.fadeAt);
      let d = p.d, c = p.c;
      if (p.kind === CRACK) {
        a = 1 - u * u;
        d = p.d * (0.45 + 0.75 * Math.sin(Math.min(1, u * 2.5) * Math.PI * 0.5));
      } else {
        if (t < p.hot) { c = pal[c].hot; d *= 1.35 - 0.35 * (t / p.hot); }
        else if (u > p.dimAt) { const w = (u - p.dimAt) / (1 - p.dimAt); if (w > 0.3) c = pal[c].dim; d *= 1 - 0.4 * w; }
        if (p.strobe && t > 0.4) a *= ((t * p.strobe + p.sph) % 1) < 0.42 ? 1 : 0.05;
        else if (p.flick && u > p.flick) a *= Math.random() < 0.55 ? 1 : 0.2;
      }
      p.a = a; p.dc = c; p.dd = d;
      if (p.emit > 0) {
        p.emitAcc += p.emit * dt * quality;
        if (p.emitAcc >= 1 && (nEmber >= emberCap || parts.length >= maxParticles)) p.emitAcc = 0;
        while (p.emitAcc >= 1) {
          p.emitAcc -= 1;
          const gk = p.g / k;
          ember(p.x + rnd(-1.5, 1.5) * S, p.y + rnd(-1.5, 1.5) * S,
            p.vx * f * 0.08 + rnd(-12, 12) * S, (gk + (p.vy - gk) * f) * 0.08 + rnd(0, 22) * S,
            p.emitLife * rnd(0.6, 1.15) * (1 - u * 0.4), p.emitD * rnd(0.75, 1.2), p.emitC);
        }
      }
    }
  }

  // Knitter: stjernen ender i små hvide knald (forskudt i tid, så det knitrer).
  function crackle(p) {
    const n = quality > 0.6 ? 3 : 2;
    for (let k = 0; k < n; k++) {
      if (parts.length >= maxParticles) break;
      const c = spawn(CRACK, p.x + rnd(-9, 9) * S, p.y + rnd(-9, 9) * S, 0, 0,
        rnd(0.06, 0.11), rnd(16, 26) * S * p.crackD, Math.random() < 0.75 ? CI_WHITE : CI_GOLD_LIGHT);
      c.age = -rnd(0, 0.22); c.g = 0; c.k = 1;
    }
    const g = p.group;
    if (g && !g.sounded) {
      g.sounded = true;
      emitSound('crackle', { x: p.x / W, y: p.y / H, size: g.size });
    }
  }

  function drawLight(dt) {
    const hasLight = parts.length || rockets.length || flashes.length;
    if (!hasLight && !lightDirty) return;

    // Udtoning: fjern det meste af det, der står, i stedet for at male sort (kort efterglød —
    // halerne tegnes eksplicit, så der ikke bliver hængende spøgelsesrester ved 8-bit-afrunding).
    lc.globalCompositeOperation = 'destination-out';
    lc.globalAlpha = 1;
    lc.fillStyle = `rgba(0,0,0,${(1 - Math.pow(PERSIST, dt * 60)).toFixed(4)})`;
    lc.fillRect(0, 0, W, H);
    lc.globalCompositeOperation = 'lighter';
    if (!hasLight) return;
    lightDirty = true;

    // Glimt ved eksplosioner — med loft over den samlede styrke, så tekst stadig kan læses.
    if (flashes.length) {
      let sum = 0;
      for (const f of flashes) {
        const t = f.age / f.life;
        f.a = f.peak * (f.tint ? (t < 0.15 ? t / 0.15 : (1 - t) * (1 - t) / 0.72) : (1 - t) * (1 - t));
        sum += f.a;
      }
      const cap = sum > 0.75 ? 0.75 / sum : 1;
      for (const f of flashes) {
        const a = f.a * cap;
        if (a <= 0.003) continue;
        lc.globalAlpha = a;
        lc.drawImage(softOf(pal[f.c].spr), f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
      }
    }

    // 1) Haler: stjernens egen bane slået op bagud i tiden, delt i stykker med aftagende lys og
    //    bredde; samlet pr. farve/bredde/alfa-trin, så det bliver få stroke-kald.
    for (let i = 0; i < usedB.length; i++) tbuckets[usedB[i]].length = 0;
    usedB.length = 0;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (!p.tail || p.a < 0.05 || p.age <= 0.01) continue;
      if (p.x < -80 || p.x > W + 80 || p.y < -80 || p.y > H + 80) continue;
      const m = p.tseg, span = Math.min(p.tail, p.age), k = p.k, gk = p.g / k;
      let x0 = p.x, y0 = p.y;
      for (let j = 1; j <= m; j++) {
        const t = p.age - (span * j) / m;
        const e = (1 - Math.exp(-k * t)) / k;
        const x1 = p.ox + p.vx * e, y1 = p.oy + p.vy * e + gk * (t - e);
        const r = (j - 1) / m;
        const a = p.a * 0.95 * Math.pow(1 - r, 1.35);
        const lv = Math.min(TAIL_ALV - 1, Math.floor(a * TAIL_ALV));
        if (lv >= 0 && a > 0.04) {
          const w = p.tw * (1 - 0.6 * r);
          let wc = 0;
          while (wc < TAIL_W.length - 1 && TAIL_W[wc] * 1.18 < w * S * 0 + w) wc++;
          const c = r < 0.45 ? p.dc : pal[p.c].dim;
          const b = c * TAIL_PER + wc * TAIL_ALV + lv;
          const list = tbuckets[b];
          if (!list.length) usedB.push(b);
          list.push(x0, y0, x1, y1);
        }
        x0 = x1; y0 = y1;
      }
    }
    lc.lineCap = 'butt';
    for (let i = 0; i < usedB.length; i++) {
      const b = usedB[i];
      const list = tbuckets[b];
      const c = (b / TAIL_PER) | 0, rest = b - c * TAIL_PER;
      lc.globalAlpha = ((rest % TAIL_ALV) + 0.6) / TAIL_ALV;
      lc.lineWidth = TAIL_W[(rest / TAIL_ALV) | 0];
      lc.strokeStyle = pal[c].stroke;
      lc.beginPath();
      for (let q = 0; q < list.length; q += 4) {
        lc.moveTo(list[q], list[q + 1]);
        lc.lineTo(list[q + 2], list[q + 3]);
      }
      lc.stroke();
    }

    // 2) Rakethaler (få — tegnes direkte)
    for (const r of rockets) {
      if (r.t <= 0) continue;
      const tau = Math.min(r.t, 0.13 + 0.07 * r.size);
      lc.strokeStyle = GOLD_LIGHT;
      let x0 = r.x, y0 = r.y;
      for (let j = 1; j <= 5; j++) {
        rocketPos(r, r.t - (tau * j) / 5);
        lc.globalAlpha = 0.85 * Math.pow(1 - (j - 1) / 5, 1.5);
        lc.lineWidth = (1.1 + 1.5 * r.sq) * S * (1 - 0.13 * j);
        lc.beginPath();
        lc.moveTo(x0, y0);
        lc.lineTo(RP.x, RP.y);
        lc.stroke();
        x0 = RP.x; y0 = RP.y;
      }
    }

    // 3) Glødende hoveder — tegnes i enhedspixels med uskalerede sprites
    const kk = dpr * lightRes;
    lc.setTransform(1, 0, 0, 1, 0, 0);
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      const a = p.a;
      if (a < 0.03) continue;
      const dd = p.dd * kk;
      const x = p.x * kk, y = p.y * kk;
      if (x < -dd || y < -dd || x > lightCv.width + dd || y > lightCv.height + dd) continue;
      lc.globalAlpha = a > 1 ? 1 : a;
      const spr = pal[p.dc].spr;
      if (dd > 64) { lc.drawImage(bigOf(spr), x - dd * 0.5, y - dd * 0.5, dd, dd); continue; }
      const mi = MIP_FOR[dd | 0];
      const sz = MIP_SIZES[mi];
      lc.drawImage(mipOf(spr, mi), Math.round(x - sz * 0.5), Math.round(y - sz * 0.5));
    }
    // Raketternes hoveder
    for (const r of rockets) {
      if (r.t < 0) continue;
      const dd = (16 + 9 * r.sq) * S * kk * (0.9 + 0.2 * Math.random());
      lc.globalAlpha = 1;
      lc.drawImage(bigOf(pal[pal[CI_GOLD_LIGHT].hot].spr), r.x * kk - dd / 2, r.y * kk - dd / 2, dd, dd);
    }
    lc.setTransform(kk, 0, 0, kk, 0, 0);
    lc.globalAlpha = 1;
  }

  // --- eksplosioner -----------------------------------------------------------
  // Fælles opsætning af en stjerne
  function star(x, y, vx, vy, life, d, c, o) {
    const p = spawn(STAR, x, y, vx, vy, life, d, c);
    p.k = o.k; p.g = o.g; p.hot = o.hot != null ? o.hot : 0.09;
    p.fadeAt = o.fadeAt; p.dimAt = o.dimAt; p.flick = o.flick || 0;
    p.tail = o.tail || 0; p.tseg = o.tseg || 0; p.tw = o.tw || 0;
    if (o.emit) { p.emit = o.emit; p.emitLife = o.emitLife; p.emitC = o.emitC; p.emitD = o.emitD; }
    return p;
  }

  // Kugleskal: jævnt fordelte retninger på en kugle (Fibonacci + tilfældig rotation), projiceret til 2D
  // → naturlig tæthed mod randen. Stjerner, der peger mod os, er en anelse større.
  function shell(x, y, n, rad, cols, o) {
    if (n <= 0) return;
    const m = randomRotation();
    const v0 = rad * o.k;
    for (let i = 0; i < n; i++) {
      const z0 = 1 - (2 * (i + 0.5)) / n;
      const r0 = Math.sqrt(Math.max(0, 1 - z0 * z0));
      const th = i * GOLDEN_ANGLE + rnd(-0.12, 0.12);
      const a = r0 * Math.cos(th), b = r0 * Math.sin(th);
      const ux = m[0] * a + m[1] * b + m[2] * z0;
      const uy = m[3] * a + m[4] * b + m[5] * z0;
      const uz = m[6] * a + m[7] * b + m[8] * z0;
      const v = v0 * jitter(o.sw);
      const c = o.accent && Math.random() < o.accent ? CI_GOLD_LIGHT : cols[i % cols.length];
      const p = star(x, y, ux * v, uy * v - o.lift * v0, rnd(o.life[0], o.life[1]), o.d * (1 + 0.16 * uz) * rnd(0.92, 1.08), c, o);
      if (o.crack) { p.crack = Math.random() < o.crack; p.group = o.group; p.crackD = o.crackD || 1; }
      if (o.strobe) { p.strobe = rnd(o.strobe[0], o.strobe[1]); p.sph = Math.random(); }
    }
  }

  // Ring i en let hældende plan (3D → 2D)
  function ring(x, y, n, rad, cols, o) {
    if (n <= 0) return;
    const tilt = o.tilt, phi = o.phi;
    const ct = Math.cos(tilt), cp = Math.cos(phi), sp = Math.sin(phi);
    const v0 = rad * o.k;
    for (let i = 0; i < n; i++) {
      const th = (i / n) * TAU;
      const a = Math.cos(th), b = Math.sin(th) * ct, z = Math.sin(th) * Math.sin(tilt);
      const v = v0 * jitter(0.02);
      star(x, y, (a * cp - b * sp) * v, (a * sp + b * cp) * v, rnd(o.life[0], o.life[1]),
        o.d * (1 + 0.16 * z), cols[i % cols.length], o);
    }
  }

  function explode(x, y, colors, size, shape, label) {
    const sz = clamp(size, 0.3, 2.5);
    if (!SHAPES.includes(shape)) shape = 'peony';
    lastBoomAt = simTime;
    // Diameter ved 1920×1080: str. 0,5 ≈ 23 %, 1 ≈ 34 %, 1,2 ≈ 37 %, 2 ≈ 50 % af skærmhøjden.
    const R = 0.17 * H * Math.pow(sz, 0.556);
    // Adaptiv kvalitet fjerner antal — de færre stjerner bliver lidt større, så bomben stadig ser fyldig ud.
    const big = Math.pow(1 / Math.max(0.35, quality), 0.22);
    const dS = 30 * S * Math.pow(sz, 0.2) * big;
    const take = (want) => { const n = Math.min(Math.round(want * quality), budget()); return n < 6 ? 0 : n; };
    const cols = colors.map(ci);
    const c0 = cols[0];
    const c1 = cols.length > 1 ? cols[1] : null;
    const gold0 = isGoldish(colors[0]);
    const contrast = c1 != null ? c1 : gold0 ? CI_WHITE : CI_GOLD_LIGHT;
    const g = 0.26 * H;
    const group = { size: sz, sounded: false };

    // Lysglimt (radius ≈ 1,2 × bombens) + svag farvetoning af himlen omkring
    flashes.push({ x, y, age: 0, life: 0.14, r: R * 1.2, peak: 0.42, c: pal[c0].hot, tint: false, a: 0 });
    flashes.push({ x, y, age: 0, life: 0.6, r: R * 2.4, peak: 0.13, c: c0, tint: true, a: 0 });

    const base = { k: 4.5, g, fadeAt: 0.55, dimAt: 0.55, flick: 0.66, lift: 0, sw: 0.08, accent: 0 };

    if (shape === 'peony' || shape === 'chrys') {
      const chrys = shape === 'chrys';
      const n = take((chrys ? 120 : 140) * Math.pow(sz, 0.55));
      const shellCols = c1 != null && sz >= 0.9 ? [c0] : cols;
      shell(x, y, n, R, shellCols, Object.assign({}, base, chrys
        ? { k: 4, life: [1.9, 2.4], d: dS * 0.92, tail: 0.34, tseg: 4, tw: dS * 0.1, accent: 0.04,
          emit: 7, emitLife: 0.5, emitC: CI_GOLD_LIGHT, emitD: dS * 0.36, flick: 0.72 }
        : { life: [1.7, 2.3], d: dS, tail: 0.14, tseg: 3, tw: dS * 0.13, accent: 0.07 }));
      if (sz >= 0.9) {
        // Pistil: indre kugle i kontrastfarve (≈ 45 % radius)
        shell(x, y, take(n * 0.36), R * 0.45, [contrast], Object.assign({}, base,
          { life: [1.15, 1.55], d: dS * 0.85, tail: 0.09, tseg: 2, tw: dS * 0.11, flick: 0.6, sw: 0.06 }));
      }
    } else if (shape === 'crackle') {
      const n = take(125 * Math.pow(sz, 0.5));
      shell(x, y, n, R * 0.9, [CI_GOLD, c0, CI_GOLD_LIGHT], Object.assign({}, base,
        { k: 4.2, life: [1.0, 1.35], d: dS * 0.85, tail: 0.11, tseg: 3, tw: dS * 0.11, fadeAt: 0.75, dimAt: 0.7,
          flick: 0.5, crack: 0.9, crackD: Math.pow(sz, 0.25), group }));
    } else if (shape === 'ring' || shape === 'double') {
      const tilt = rnd(0.35, 1.05), phi = rnd(-0.6, 0.6);
      const o = Object.assign({}, base, { k: 4.3, life: [1.6, 2.0], d: dS, tail: 0.13, tseg: 3, tw: dS * 0.13, flick: 0.7 });
      if (shape === 'ring') {
        ring(x, y, take(84 * Math.pow(sz, 0.4)), R, cols, Object.assign(o, { tilt, phi }));
        shell(x, y, take(24 * Math.pow(sz, 0.5)), R * 0.22, [CI_GOLD_LIGHT], Object.assign({}, base,
          { life: [0.8, 1.2], d: dS * 0.7, flick: 0.3 }));
      } else {
        ring(x, y, take(80 * Math.pow(sz, 0.4)), R, [c0], Object.assign({}, o, { tilt, phi }));
        ring(x, y, take(64 * Math.pow(sz, 0.4)), R * 0.74, [contrast],
          Object.assign({}, o, { tilt: rnd(0.35, 1.05), phi: phi + Math.PI / 2 + rnd(-0.35, 0.35), d: dS * 0.9 }));
        shell(x, y, take(18 * Math.pow(sz, 0.5)), R * 0.18, [CI_GOLD_LIGHT], Object.assign({}, base,
          { life: [0.8, 1.1], d: dS * 0.7, flick: 0.3 }));
      }
    } else if (shape === 'willow' || shape === 'kamuro') {
      // Guldpil: tung luftmodstand + tyngde → lange hængende buer med glimmer langs halerne.
      // Kamuro: tættere, kortere haler, kraftigere glimmerregn.
      const kam = shape === 'kamuro';
      const n = take(kam ? clamp(150 * Math.pow(sz, 0.4), 120, 180) : clamp(105 * Math.pow(sz, 0.4), 90, 130));
      const wc = gold0 ? cols : cols.concat([CI_GOLD]);
      shell(x, y, n, R * (kam ? 1 : 1.05), wc, Object.assign({}, base, kam
        ? { k: 2.9, g: 0.3 * H, life: [3.0, 3.6], d: dS * 0.78, tail: 0.6, tseg: 5, tw: dS * 0.085, fadeAt: 0.45, dimAt: 0.3,
          flick: 0.28, hot: 0.12, lift: 0.08, sw: 0.1, emit: 9, emitLife: 1.1, emitC: CI_GOLD_LIGHT, emitD: dS * 0.42 }
        : { k: 2.5, g: 0.32 * H, life: [3.1, 3.9], d: dS * 0.74, tail: 1.0, tseg: 6, tw: dS * 0.08, fadeAt: 0.45, dimAt: 0.35,
          flick: 0.5, hot: 0.12, lift: 0.1, sw: 0.1, emit: 5, emitLife: 0.95, emitC: CI_GOLD_LIGHT, emitD: dS * 0.38 }));
    } else if (shape === 'palm') {
      // 8–14 tykke arme med opdrift, der kaster gnister og bøjer ned som palmeblade
      const arms = Math.max(6, Math.round((8 + 6 * clamp((sz - 0.5) / 1.5, 0, 1)) * Math.min(1, quality + 0.3)));
      const v0 = R * 1.6 * 1.08;
      const rot = rnd(0, TAU);
      for (let i = 0; i < arms; i++) {
        if (parts.length >= maxParticles) break;
        const th = rot + (i / arms) * TAU + rnd(-0.1, 0.1);
        const v = v0 * rnd(0.86, 1.02);
        const p = star(x, y, Math.cos(th) * v, Math.sin(th) * v - 0.32 * v0, rnd(1.9, 2.3), dS * 1.45, cols[i % cols.length],
          { k: 1.6, g: 0.5 * H, fadeAt: 0.6, dimAt: 0.6, flick: 0, hot: 0.14, tail: 0.5, tseg: 5, tw: dS * 0.24,
            emit: 46, emitLife: 0.6, emitC: CI_GOLD, emitD: dS * 0.4 });
        p.crack = false;
      }
      shell(x, y, take(30 * Math.pow(sz, 0.5)), R * 0.28, [CI_GOLD_LIGHT], Object.assign({}, base,
        { life: [0.7, 1.0], d: dS * 0.7, flick: 0.3 }));
    } else if (shape === 'strobe') {
      // Blinkende hvid: hængende stjerner, der strober hver for sig
      shell(x, y, take(95 * Math.pow(sz, 0.5)), R * 0.85, [CI_WHITE], Object.assign({}, base,
        { k: 5, g: 0.07 * H, life: [2.3, 2.9], d: dS * 0.9, tail: 0.1, tseg: 2, tw: dS * 0.1, fadeAt: 0.7, dimAt: 0.9,
          flick: 0, strobe: [8, 13] }));
      if (!gold0 || colors.length > 1) shell(x, y, take(16 * Math.pow(sz, 0.5)), R * 0.4, [c0], Object.assign({}, base, { life: [1.0, 1.4], d: dS * 0.8 }));
    }

    if (label) addLabel(label, x, y, colors[0], sz);
    emitSound('boom', { x: x / W, y: y / H, size: sz, shape });
    wake();
  }

  // Komet: tung stjerne med lang hale og gnister, skudt fra et hjørne (finalen)
  function comet(x0, vx, colors) {
    if (budget() < 10) return;
    const c = ci(pick(colors));
    const p = star(x0, H + 10 * S, vx, -rnd(1.05, 1.2) * H, rnd(1.4, 1.7), 40 * S, c,
      { k: 0.9, g: 0.42 * H, fadeAt: 0.72, dimAt: 0.78, hot: 0.12, tail: 0.5, tseg: 6, tw: 6.5 * S,
        emit: 55, emitLife: 0.7, emitC: CI_GOLD, emitD: 12 * S });
    p.crack = true; p.crackD = 1.2; p.group = { size: 1, sounded: false };
    lastBoomAt = simTime;
    emitSound('launch', { x: x0 / W, size: 1.4, delay: 0 });
  }

  function addLabel(text, x, y, color, sz) {
    const t = String(text).trim().slice(0, 24);
    if (!t) return;
    labels.push({ text: t, x, y, color, age: 0, life: 2.6, size: clamp(sz, 0.8, 1.4) });
    if (labels.length > 8) labels.shift();
  }

  function glimpse(x, y, colors, sz, label) {
    // Reduceret bevægelse: et kort, stille glimt i stedet for partikler.
    flashes.push({ x, y, age: 0, life: 0.7, r: 0.12 * H * clamp(sz, 0.5, 2), peak: 0.45, c: ci(colors[0]), tint: false, a: 0 });
    if (label) addLabel(label, x, y, colors[0], sz);
    wake();
  }

  function emitSound(name, o) {
    const fn = api.onSound;
    if (typeof fn !== 'function') return;
    try { fn(name, o); } catch (e) { /* lydkrogen må ikke vælte himlen */ }
  }

  // --- papirlaget -------------------------------------------------------------
  const PAPER_RECT = 0, PAPER_DOT = 1, PAPER_CURL = 2;

  function spawnPaper(x, y, vx, vy, colors, rain) {
    if (paper.length >= maxPaper * (0.5 + quality * 0.5)) return null;
    const p = paperPool.pop() || {};
    const r = Math.random();
    p.type = r < 0.62 ? PAPER_RECT : r < 0.84 ? PAPER_DOT : PAPER_CURL;
    p.x = x; p.y = y; p.vx = vx; p.vy = vy;
    p.w = rnd(13, 22) * S;
    p.h = p.type === PAPER_DOT ? p.w * 0.62 : p.w * rnd(0.42, 0.62);
    p.k = rnd(2.6, 4.2);                      // luftmodstand
    p.g = rnd(440, 560) * S;
    p.term = rain ? rnd(150, 230) * S : rnd(95, 160) * S; // faldhastighed, når den flagrer
    p.rot = Math.random() * TAU;
    p.spin = rnd(-5, 5);
    p.flip = Math.random() * TAU;
    p.flipV = rnd(5, 13) * (Math.random() < 0.5 ? -1 : 1);
    p.sway = rnd(25, 70) * S;
    p.swayF = rnd(1.4, 3.2);
    p.swayP = Math.random() * TAU;
    p.age = 0;
    p.life = rnd(9, 13);
    p.sh = shade(pick(colors));
    paper.push(p);
    return p;
  }

  function stepPaper(dt) {
    for (let i = labels.length - 1; i >= 0; i--) {
      const l = labels[i];
      l.age += dt;
      l.y += 10 * S * dt;
      if (l.age >= l.life) labels.splice(i, 1);
    }
    for (let i = paper.length - 1; i >= 0; i--) {
      const p = paper[i];
      p.age += dt;
      const d = Math.exp(-p.k * dt);
      p.vx *= d;
      // Lodret: tyngde + modstand, der får papiret til at "sejle" ned med sin egen faldhastighed.
      p.vy += p.g * dt;
      if (p.vy > p.term) p.vy = p.term + (p.vy - p.term) * Math.exp(-6 * dt);
      if (p.vy < 0) p.vy *= d;
      const calm = Math.min(1, p.age * 0.9);
      const swayV = Math.sin(p.age * p.swayF + p.swayP) * p.sway * calm;
      p.x += (p.vx + swayV) * dt;
      p.y += p.vy * dt;
      p.rot += (p.spin + swayV * 0.012 / S) * dt;
      p.flip += p.flipV * dt;
      if (p.y > H + 40 * S || p.age > p.life || p.x < -60 * S || p.x > W + 60 * S) {
        paper[i] = paper[paper.length - 1];
        paper.pop();
        paperPool.push(p);
      }
    }
    for (let i = floats.length - 1; i >= 0; i--) {
      const e = floats[i];
      e.age += dt;
      e.vy *= Math.exp(-0.35 * dt);
      e.y += e.vy * dt;
      if (e.age >= e.life) floats.splice(i, 1);
    }
  }

  function drawPaper() {
    const any = labels.length || paper.length || floats.length;
    if (!any && !paperDirty) return;
    pc.setTransform(dpr, 0, 0, dpr, 0, 0);
    pc.clearRect(0, 0, W, H);
    paperDirty = !!any;
    if (!any) return;

    // Navne ved eksplosioner (lys — men på dette lag, så de ikke smører ud)
    if (labels.length) {
      pc.textAlign = 'center';
      pc.textBaseline = 'middle';
      for (const l of labels) {
        const t = l.age;
        const a = t < 0.12 ? t / 0.12 : t > 1.5 ? Math.max(0, 1 - (t - 1.5) / (l.life - 1.5)) : 1;
        if (a <= 0.01) continue;
        const fs = Math.round(0.058 * H * l.size * (0.86 + 0.14 * Math.min(1, t / 0.18)));
        pc.font = `800 ${fs}px ${LABEL_FONT}`;
        const rgb = parseHex(l.color) || [255, 197, 61];
        pc.globalAlpha = a;
        // Mørk glorie bag navnet, så det kan læses oven i gnisterne
        pc.shadowColor = 'rgba(5,8,23,0.9)';
        pc.shadowBlur = 18 * S;
        pc.fillStyle = 'rgba(5,8,23,0.55)';
        pc.fillText(l.text, l.x, l.y);
        pc.fillText(l.text, l.x, l.y);
        pc.shadowColor = l.color;
        pc.shadowBlur = 22 * S;
        pc.fillStyle = l.color;
        pc.fillText(l.text, l.x, l.y);
        pc.shadowBlur = 0;
        pc.globalAlpha = a * 0.75;
        pc.fillStyle = toHex(mixRgb(rgb, WHITE, 0.55));
        pc.fillText(l.text, l.x, l.y);
      }
      pc.globalAlpha = 1;
      pc.shadowColor = 'transparent';
    }

    // Papirkonfetti
    for (let i = 0; i < paper.length; i++) {
      const p = paper[i];
      const c = Math.cos(p.rot), s = Math.sin(p.rot);
      const f = Math.cos(p.flip);              // vending: skala i én akse
      const fy = Math.abs(f) < 0.08 ? (f < 0 ? -0.08 : 0.08) : f;
      const a = p.life - p.age < 0.6 ? Math.max(0, (p.life - p.age) / 0.6) : 1;
      pc.globalAlpha = a;
      pc.setTransform(dpr * c, dpr * s, -dpr * s * fy, dpr * c * fy, dpr * p.x, dpr * p.y);
      const col = f >= 0 ? p.sh.front : p.sh.back;
      if (p.type === PAPER_RECT) {
        pc.fillStyle = col;
        pc.fillRect(-p.w * 0.5, -p.h * 0.5, p.w, p.h);
      } else if (p.type === PAPER_DOT) {
        pc.fillStyle = col;
        pc.beginPath();
        pc.arc(0, 0, p.h * 0.5, 0, TAU);
        pc.fill();
      } else {
        // Lille serpentin-krølle
        const L = p.w * 0.75;
        pc.strokeStyle = col;
        pc.lineWidth = Math.max(1.5, p.h * 0.42);
        pc.lineCap = 'round';
        pc.beginPath();
        pc.moveTo(-L, 0);
        pc.bezierCurveTo(-L * 0.5, -L * 0.9, 0, L * 0.9, L * 0.1, 0);
        pc.bezierCurveTo(L * 0.25, -L * 0.8, L * 0.8, -L * 0.2, L, L * 0.35);
        pc.stroke();
      }
    }
    pc.setTransform(dpr, 0, 0, dpr, 0, 0);
    pc.globalAlpha = 1;

    // Emoji, der svæver op
    for (const e of floats) {
      const t = e.age / e.life;
      const a = t < 0.08 ? t / 0.08 : t > 0.55 ? Math.max(0, 1 - (t - 0.55) / 0.45) : 1;
      const pop = t < 0.06 ? 0.6 + (t / 0.06) * 0.44 : t < 0.12 ? 1.04 - ((t - 0.06) / 0.06) * 0.04 : 1;
      const d = e.d * pop;
      const x = e.x0 + Math.sin(e.age * e.swayF + e.swayP) * e.sway;
      pc.globalAlpha = a;
      pc.drawImage(e.sprite, x - d / 2, e.y - d / 2, d, d);
    }
    pc.globalAlpha = 1;
  }

  // --- show og regn -----------------------------------------------------------
  function showColors(goldChance) {
    const r = Math.random();
    if (r < goldChance) return [GOLD, GOLD_LIGHT];
    const a = pick(CONFETTI_COLORS);
    if (r < goldChance + 0.3) { let b = pick(CONFETTI_COLORS); if (b === a) b = GOLD_LIGHT; return [a, b]; }
    return [a];
  }

  function runShow(dt) {
    if (level === 3) { runFinale(); return; }
    const cfg = SHOW[level];
    if (!cfg) return;
    showTimer -= dt;
    if (showTimer > 0) return;
    showTimer = rnd(cfg.gap[0], cfg.gap[1]) / Math.pow(quality, 0.8);
    // Hold igen, hvis vi er tæt på loftet (så ingen eksplosion bliver "tynd").
    if (parts.length > maxParticles * quality * 0.8) { showTimer *= 0.5; return; }
    const count = Math.random() < cfg.pair ? 2 : 1;
    for (let i = 0; i < count; i++) {
      // Niveau 1: aldrig hen over midten, hvor teksten står.
      const x = cfg.sides ? (Math.random() < 0.5 ? rnd(0.05, 0.2) : rnd(0.8, 0.95)) : rnd(0.08, 0.92);
      const shape = pick(cfg.shapes);
      launch({
        x, y: rnd(cfg.y[0], cfg.y[1]),
        color: shape === 'willow' || shape === 'kamuro' ? [GOLD] : shape === 'strobe' ? [SPARK_WHITE, pick(CONFETTI_COLORS)] : showColors(cfg.gold),
        size: rnd(cfg.size[0], cfg.size[1]), shape, delay: i * rnd(0.15, 0.35), silent: i > 0,
      });
    }
  }

  // Finalen: koreograferede bølger, der overlapper; en vagthund sørger for, at himlen aldrig står tom.
  function cue(at, fn) { cues.push({ at: simTime + at, fn }); }
  function rocketDueWithin(s) {
    for (const r of rockets) if (r.T - r.t < s) return true;
    return false;
  }
  function runFinale() {
    for (let i = 0; i < cues.length; i++) {
      if (cues[i].at <= simTime) { const c = cues[i]; cues.splice(i, 1); i--; c.fn(); }
    }
    if (simTime >= nextWaveAt) {
      const crowded = parts.length > maxParticles * quality * 0.8;
      nextWaveAt = simTime + (crowded ? 0.4 : wave(waveNo++ % 4)) / Math.pow(quality, 0.5);
    }
    // Vagthund: ingen eksplosion i 0,5 s og ingen raket lige ved at springe → en bombe nu.
    if (simTime - lastBoomAt > 0.5 && !rocketDueWithin(0.12)) {
      explode(rnd(0.12, 0.88) * W, rnd(0.14, 0.45) * H, showColors(0.3), rnd(0.8, 1.2), pick(['peony', 'chrys', 'ring', 'crackle']), '');
    }
  }
  // Én bølge; returnerer sekunder til næste bølge.
  function wave(n) {
    if (n === 0) {
      // (a) tre raketter forskudt venstre–midt–højre til forskellig højde → store bomber i samme palet
      const colors = showColors(0.3);
      const shape = pick(['peony', 'chrys', 'peony']);
      const ys = [0.24, 0.13, 0.29];
      [0.2, 0.5, 0.8].forEach((x, i) => launch({ x: x + rnd(-0.03, 0.03), y: ys[i] + rnd(-0.02, 0.02), color: colors,
        size: rnd(1.55, 1.85), shape, delay: i * 0.24, silent: i > 0 }));
      return 1.15;
    }
    if (n === 1) {
      // (b) hurtig salve af fem små knitre-bomber lavt
      const order = [0, 1, 2, 3, 4].sort(() => Math.random() - 0.5);
      const col = Math.random() < 0.5 ? [GOLD] : [pick(CONFETTI_COLORS)];
      order.forEach((k, i) => launch({ x: 0.14 + k * 0.18 + rnd(-0.02, 0.02), y: rnd(0.4, 0.5), color: col, size: rnd(0.55, 0.7),
        shape: 'crackle', delay: i * 0.1, silent: i > 1 }));
      return 0.9;
    }
    if (n === 2) {
      // (c) kæmpe guldpil/kamuro i midten flankeret af to palmer
      launch({ x: 0.5, y: 0.17, color: [GOLD], size: 2, shape: Math.random() < 0.5 ? 'kamuro' : 'willow' });
      const pc2 = [pick(CONFETTI_COLORS)];
      launch({ x: 0.18, y: 0.3, color: pc2, size: 1.3, shape: 'palm', delay: 0.25, silent: true });
      launch({ x: 0.82, y: 0.3, color: pc2, size: 1.3, shape: 'palm', delay: 0.25, silent: true });
      return 1.6;
    }
    // (d) kometer fra hjørnerne + en dobbeltring højt oppe
    const cc = showColors(0.4);
    for (let i = 0; i < 2; i++) {
      cue(i * 0.16, () => comet(rnd(0.01, 0.05) * W, rnd(0.7, 0.85) * H, cc));
      cue(i * 0.16 + 0.08, () => comet(rnd(0.95, 0.99) * W, -rnd(0.7, 0.85) * H, cc));
    }
    launch({ x: rnd(0.4, 0.6), y: rnd(0.14, 0.22), color: showColors(0.2), size: 1.5, shape: Math.random() < 0.5 ? 'double' : 'ring', delay: 0.1 });
    return 1.0;
  }

  function runRain(dt) {
    for (let i = rains.length - 1; i >= 0; i--) {
      const r = rains[i];
      r.age += dt;
      r.acc += r.rate * dt * (0.4 + quality * 0.6);
      while (r.acc >= 1) {
        r.acc -= 1;
        const p = spawnPaper(rnd(-0.02, 1.02) * W, rnd(-40, -10) * S, rnd(-30, 30) * S, rnd(60, 200) * S, r.colors, true);
        if (p) p.age = 0.8; // allerede "rolig" — svajer fra start
      }
      if (r.age >= r.ms) rains.splice(i, 1);
    }
  }

  // (Raketter med forsinkelse "venter" ved t < 0 — de flyver først, når t ≥ 0.)
  function launch(o) {
    const colors = colorList(o.color, [GOLD]);
    const size = clamp(num(o.size, 1), 0.3, 2.5);
    const x = clamp(num(o.x, 0.5), 0, 1) * W;
    const y = clamp(num(o.y, rnd(0.15, 0.38)), 0.03, 0.95) * H;
    const T = (rnd(0.95, 1.2) * (0.55 + 0.45 * (1 - y / H)) + 0.15) * (size < 0.8 ? 0.88 : 1);
    const sq = Math.sqrt(size);
    const x0 = x + rnd(-0.025, 0.025) * W;
    rockets.push({
      x0, y0: H + 12 * S, tx: x, ty: y, x: x0, y: H + 12 * S,
      t: -num(o.delay, 0), T, wob: rnd(7, 12), wamp: rnd(2.5, 4.5) * S * sq, rate: 75 * Math.pow(size, 0.6), sq,
      emitAcc: 0, size, colors, shape: o.shape || pickShape(), label: o.label || '',
    });
    if (!o.silent) emitSound('launch', { x: x / W, size, delay: num(o.delay, 0) });
  }

  function pickShape() {
    return pick(['peony', 'peony', 'peony', 'chrys', 'chrys', 'ring', 'willow', 'crackle', 'double', 'palm', 'kamuro', 'strobe']);
  }

  // --- offentligt API -------------------------------------------------------------
  const api = {
    onSound: null,

    rocket(o = {}) {
      if (destroyed) return;
      if (!W) resize();
      if (!W) return;
      const colors = colorList(o.color, [GOLD]);
      if (reduced) {
        glimpse(clamp(num(o.x, 0.5), 0, 1) * W, clamp(num(o.y, 0.3), 0, 1) * H, colors, num(o.size, 1), o.label);
        return;
      }
      launch(Object.assign({}, o, { color: colors }));
      wake();
    },

    burst(o = {}) {
      if (destroyed) return;
      if (!W) resize();
      if (!W) return;
      const colors = colorList(o.color, [GOLD]);
      const x = clamp(num(o.x, 0.5), 0, 1) * W, y = clamp(num(o.y, 0.35), 0, 1) * H;
      if (reduced) { glimpse(x, y, colors, num(o.size, 1), o.label); return; }
      explode(x, y, colors, num(o.size, 1), o.shape || 'peony', o.label);
    },

    confetti(o = {}) {
      if (destroyed) return;
      if (!W) resize();
      if (!W) return;
      const colors = colorList(o.colors, CONFETTI_COLORS);
      const power = clamp(num(o.power, 1), 0.2, 3);
      let count = Math.round(clamp(num(o.count, 120), 1, 1500) * (0.5 + quality * 0.5));
      if (reduced) count = Math.max(4, Math.round(count * 0.12));
      const x = clamp(num(o.x, 0.5), 0, 1) * W, y = clamp(num(o.y, 0.3), 0, 1.05) * H;
      // Fra bunden skydes der opad i en kegle; ellers i alle retninger med overvægt opad.
      const spread = y > H * 0.75 ? 0.75 : 1.5;
      for (let i = 0; i < count; i++) {
        const ang = -Math.PI / 2 + (Math.random() + Math.random() - 1) * spread;
        const sp = (reduced ? 120 : 2300 * Math.pow(rnd(0.12, 1), 0.75)) * S * power * (y > H * 0.75 ? 1.4 : 1);
        const p = spawnPaper(x + rnd(-6, 6) * S, y + rnd(-6, 6) * S, Math.cos(ang) * sp, Math.sin(ang) * sp - 120 * S * power, colors, false);
        if (!p) break;
      }
      wake();
    },

    rain(o = {}) {
      if (destroyed) return;
      if (!W) resize();
      if (!W) return;
      const colors = colorList(o.colors, CONFETTI_COLORS);
      const ms = clamp(num(o.ms, 4000), 100, 60000);
      let rate = num(o.count, 0) > 0 ? o.count / (ms / 1000) : 62 * (W / H);
      if (reduced) rate *= 0.12;
      rains.push({ colors, ms: ms / 1000, rate, acc: 0, age: 0 });
      wake();
    },

    emoji(o = {}) {
      if (destroyed || !o.emoji) return;
      if (!W) resize();
      if (!W) return;
      if (floats.length > 40) floats.shift();
      const sz = clamp(num(o.size, 1), 0.3, 3);
      const d = 0.085 * H * sz;
      floats.push({
        sprite: emojiSprite(String(o.emoji)), d,
        x0: clamp(num(o.x, Math.random()), 0.03, 0.97) * W, y: H + d * 0.5,
        vy: (reduced ? -0.06 : -rnd(0.3, 0.38)) * H, age: 0, life: reduced ? 1.6 : rnd(3.2, 3.8),
        sway: reduced ? 0 : rnd(0.012, 0.022) * W, swayF: rnd(1.6, 2.6), swayP: Math.random() * TAU,
      });
      wake();
    },

    show(lv) {
      if (destroyed) return;
      const n = clamp(Math.round(num(lv, 0)), 0, 3);
      if (reduced) { level = 0; return; }
      if (n > level) showTimer = 0.15;
      if (n === 3 && level !== 3) {
        // Finalen åbner med kometer fra hjørnerne, mens den første bølge stiger til vejrs.
        cues.length = 0; waveNo = 0; nextWaveAt = simTime;
        lastBoomAt = simTime;
        if (W) for (let i = 0; i < 2; i++) {
          cue(0.05 + i * 0.2, () => comet(rnd(0.01, 0.04) * W, rnd(0.72, 0.85) * H, [GOLD, GOLD_LIGHT]));
          cue(0.15 + i * 0.2, () => comet(rnd(0.96, 0.99) * W, -rnd(0.72, 0.85) * H, [GOLD, GOLD_LIGHT]));
        }
      }
      if (n !== 3) cues.length = 0;
      level = n;
      if (level) wake();
    },

    clear() {
      if (destroyed) return;
      for (const p of parts) pool.push(p);
      for (const p of paper) paperPool.push(p);
      parts.length = rockets.length = flashes.length = labels.length = paper.length = floats.length = rains.length = 0;
      cues.length = 0;
      nEmber = 0;
      level = 0;
      if (W) { lc.clearRect(0, 0, W, H); pc.clearRect(0, 0, W, H); }
      lightDirty = paperDirty = false;
    },

    resize() { resize(); },

    destroy() {
      if (destroyed) return;
      api.clear();
      destroyed = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      if (ro) ro.disconnect(); else window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVis);
      if (mq) {
        if (mq.removeEventListener) mq.removeEventListener('change', onMq);
        else if (mq.removeListener) mq.removeListener(onMq);
      }
      lightCv.remove();
      paperCv.remove();
      pool.length = paperPool.length = 0;
    },

    // Til fejlsøgning og test
    stats() {
      return {
        running: !!raf, light: parts.length, paper: paper.length, rockets: rockets.length, embers: nEmber,
        quality: +quality.toFixed(2), frameMs: +emaFrame.toFixed(2), workMs: +emaWork.toFixed(2), lightRes,
        dpr, width: W, height: H, level, reduced, destroyed, time: +simTime.toFixed(3),
        max: maxParticles,
      };
    },
  };
  return api;
}
