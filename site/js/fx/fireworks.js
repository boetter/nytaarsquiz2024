// Fyrværkeri- og konfettilaget: "LYS PÅ HIMLEN mod PAPIR PÅ BORDET".
//
//   const sky = createSky(hostEl, { maxParticles: 2500 });
//   sky.rocket({ x, y?, color, size?, label?, shape? })
//   sky.burst({ x, y, color, size?, shape? })        // 'peony' | 'ring' | 'willow' | 'crackle' | 'palm' | 'double'
//   sky.confetti({ x?, y?, colors?, count?, power? })
//   sky.rain({ colors?, ms?, count? })
//   sky.emoji({ x, emoji, size? })
//   sky.show(level)                                  // 0 fra · 1 spredt · 2 jævnt · 3 finale
//   sky.clear(); sky.resize(); sky.destroy(); sky.stats()
//   sky.onSound = (name, opts) => {}                 // 'launch' | 'boom' | 'crackle'
//
// To canvas-lag i værtselementet:
//   lys   — additiv blanding ('lighter'); haler toner ud med 'destination-out' (maler aldrig sort).
//   papir — almindelig blanding; ryddes hver frame (konfetti, emoji, navne ved eksplosioner).
// Løkken kører kun, når noget lever, og holder pause, når fanen er skjult.

const TAU = Math.PI * 2;
const TRAIL_W = [0.18, 0.4, 0.68, 1];
const TRAIL_ALPHA = 0.6;
const PERSIST = 0.55;     // andel af lyslaget, der bliver stående fra frame til frame (ved 60 fps) // halernes styrke (lyslaget har også efterglød, så de lægges sammen)

export const CONFETTI_COLORS = ['#FF4F6D', '#FF8A3D', '#FFD23F', '#2EDFA3', '#39C6FF', '#6C7BFF', '#B872FF', '#FF6FCF'];
export const GOLD = '#FFC53D';
const GOLD_LIGHT = '#FFE08F';
const SPARK_WHITE = '#FFF6E0';
export const SHAPES = ['peony', 'ring', 'willow', 'crackle', 'palm', 'double'];

const LABEL_FONT = "'Bricolage', 'Avenir Next', 'Segoe UI', system-ui, sans-serif";
const EMOJI_FONT = "'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', 'Twemoji Mozilla', sans-serif";

// Partikeltyper på lyslaget
const STAR = 0;   // stjerne fra en eksplosion (har streg + glød)
const EMBER = 1;  // gnist/hale-partikel (kun glød, lille)
const CRACK = 2;  // knitre-glimt (kort, hvidt)

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);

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

function colorList(c, fallback) {
  const arr = Array.isArray(c) ? c : c ? [c] : [];
  const out = arr.filter((h) => parseHex(h));
  return out.length ? out : fallback.slice();
}

// Glødesprites deles mellem alle himle (én pr. farve), i faste størrelser ("mipmaps"), så de
// små gnister kan tegnes uskaleret på hele pixels — den billigste vej i både GPU- og software-canvas.
const MIP_SIZES = [4, 5, 6, 7, 8, 10, 12, 14, 16, 19, 22, 26, 30, 36, 42, 50, 64];
const MIP_FOR = [];
for (let px = 0; px <= 64; px++) {
  let i = 0;
  while (i < MIP_SIZES.length - 1 && MIP_SIZES[i] < px) i++;
  MIP_FOR.push(i);
}
const spriteCache = new Map();
function paintGlow(size, rgb) {
  const hot = mixRgb(rgb, [255, 255, 255], 0.62).map(Math.round);
  const [r, g, b] = rgb;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d');
  const h = size / 2;
  const gr = x.createRadialGradient(h, h, 0, h, h, h);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.06, `rgba(${hot[0]},${hot[1]},${hot[2]},1)`);
  gr.addColorStop(0.16, `rgba(${r},${g},${b},0.9)`);
  gr.addColorStop(0.4, `rgba(${r},${g},${b},0.22)`);
  gr.addColorStop(0.7, `rgba(${r},${g},${b},0.06)`);
  gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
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
  const hot = mixRgb(rgb, [255, 255, 255], 0.5).map(Math.round);
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const a = Math.exp(-t * t * 5) * (1 - t);
    const col = mixRgb(hot, rgb, Math.min(1, t * 2.5)).map(Math.round);
    gr.addColorStop(t, `rgba(${col[0]},${col[1]},${col[2]},${a.toFixed(3)})`);
  }
  x.fillStyle = gr;
  x.fillRect(0, 0, size, size);
  return c;
}
function glowSprite(hex) {
  let s = spriteCache.get(hex);
  if (s) return s;
  const rgb = parseHex(hex) || [255, 197, 61];
  s = { big: paintGlow(128, rgb), soft: paintSoft(128, rgb), mips: MIP_SIZES.map((n) => paintGlow(n, rgb)) };
  spriteCache.set(hex, s);
  return s;
}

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

// Baggrundsshowets niveauer
const SHOW = {
  1: { gap: [1.7, 3.6], salvo: [1, 1], size: [0.6, 0.95], gold: 0.25, shapes: ['peony', 'peony', 'ring', 'willow', 'crackle'] },
  2: { gap: [0.6, 1.4], salvo: [1, 2], size: [0.75, 1.15], gold: 0.3, shapes: ['peony', 'peony', 'ring', 'willow', 'crackle', 'double', 'palm'] },
  3: { gap: [0.16, 0.42], salvo: [1, 4], size: [0.95, 1.5], gold: 0.5, shapes: ['peony', 'peony', 'peony', 'double', 'willow', 'willow', 'crackle', 'palm', 'palm', 'ring'] },
};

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
  // Gnister/haler må højst fylde 55 % af loftet, så nye eksplosioner altid har stjerner nok.
  const emberCap = Math.round(maxParticles * 0.55);

  // --- tilstand ---------------------------------------------------------------
  let W = 0, H = 0, S = 1, dpr = 1;
  let destroyed = false;
  let raf = 0;
  let last = 0;
  let idleFor = 0;          // sekunder uden levende lys (lyslaget toner ud imens)
  let lightDirty = false;
  let paperDirty = false;
  let quality = 1;          // 0.35..1 — adaptiv
  let emaFrame = 16.7, emaWork = 4;
  let sinceAdapt = 0;
  let simTime = 0;          // simuleret tid i sekunder (til test)
  let level = 0;
  let showTimer = 0;
  let reduced = false;
  const fixedLightRes = typeof opts.lightScale === 'number';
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

  // Farvepalet pr. himmel: indeks → { hex, sprite, stroke }
  const pal = [];
  const palIdx = new Map();
  function ci(hex) {
    let i = palIdx.get(hex);
    if (i !== undefined) return i;
    const rgb = parseHex(hex) || [255, 197, 61];
    i = pal.length;
    const gs = glowSprite(hex);
    pal.push({ hex, sprite: gs.big, soft: gs.soft, mips: gs.mips, stroke: toHex(mixRgb(rgb, [255, 255, 255], 0.1)) });
    palIdx.set(hex, i);
    buckets.push([], [], [], []);
    for (let k = 0; k < TRAIL_LEVELS; k++) tbuckets.push([]);
    return i;
  }
  const buckets = []; // [farve*4 + alfa-trin] → partikler
  const TRAIL_LEVELS = 6;
  const TRAIL_STEP = 0.05;
  const tbuckets = []; // [farve*6 + alfa-trin] → (partikel, i0, i1)-tripler til halerne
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
      const scaleHist = (h) => { for (let i = 0; i < h.length; i += 2) { h[i] *= fx; h[i + 1] *= fy; } };
      for (const p of parts) { p.x *= fx; p.y *= fy; if (p.hist) scaleHist(p.hist); }
      for (const r of rockets) { r.x *= fx; r.y *= fy; r.x0 *= fx; r.y0 *= fy; r.tx *= fx; r.ty *= fy; scaleHist(r.hist); }
      for (const f of flashes) { f.x *= fx; f.y *= fy; }
      for (const l of labels) { l.x *= fx; l.y *= fy; }
      for (const p of paper) { p.x *= fx; p.y *= fy; }
      for (const e of floats) { e.x0 *= fx; e.y *= fy; }
    }
    W = w; H = h; dpr = d; S = H / 1080;
    sizeLight();
    paperCv.width = Math.round(W * dpr);
    paperCv.height = Math.round(H * dpr);
    pc.setTransform(dpr, 0, 0, dpr, 0, 0);
    lightDirty = paperDirty = false;
  }

  // Lyslaget kan tegnes i lavere opløsning (gløden er blød alligevel) — det er dér, fyldraten går.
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

  function alive() {
    return parts.length || rockets.length || flashes.length || labels.length || paper.length ||
      floats.length || rains.length || level > 0;
  }

  function wake() {
    if (destroyed || raf || document.hidden) return;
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
    if (interval <= 0 || interval > 400) return;
    if (opts.adaptive === false) { emaFrame += (interval - emaFrame) * 0.15; emaWork += (work - emaWork) * 0.15; return; } // første frame / efter pause
    emaFrame += (interval - emaFrame) * 0.15;
    emaWork += (work - emaWork) * 0.15;
    sinceAdapt += interval;
    if (sinceAdapt < 400) return;
    if ((emaFrame > 24 || emaWork > 11) && quality > 0.35) {
      quality = Math.max(0.35, quality * clamp(19 / emaFrame, 0.6, 0.88));
      if (quality < 0.5) setLightRes(0.75);
      sinceAdapt = 0;
    } else if (emaFrame < 18.5 && emaWork < 6 && quality < 1 && sinceAdapt > 2500) {
      quality = Math.min(1, quality * 1.08);
      if (quality >= 0.95) setLightRes(1);
      sinceAdapt = 0;
    } else if (emaFrame <= 24 && sinceAdapt > 2500) {
      sinceAdapt = 0;
    }
  }

  // --- partikler ------------------------------------------------------------
  function budget() {
    return Math.max(0, Math.floor(maxParticles * quality) - parts.length);
  }

  function spawn(kind, x, y, vx, vy, life, size, cidx) {
    const p = pool.pop() || {};
    p.kind = kind; p.x = x; p.y = y; p.vx = vx; p.vy = vy;
    p.age = 0; p.life = life; p.size = size; p.ci = cidx;
    p.drag = 2.4; p.grav = 160 * S; p.flicker = 0; p.fade = 0.55;
    p.emit = 0; p.emitAcc = Math.random(); p.emitLife = 0.5; p.emitCi = cidx; p.emitSize = size * 0.5;
    p.crack = false; p.group = null; p.streak = kind === STAR;
    p.trail = 0; p.histT = 0;
    if (p.hist) p.hist.length = 0; else p.hist = [];
    parts.push(p);
    return p;
  }

  function stepLight(dt) {
    // Raketter
    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i];
      r.t += dt;
      if (r.t < 0) continue; // venter på sin tur i en salve
      const u = Math.min(1, r.t / r.T);
      const e = 1 - Math.pow(1 - u, 2.2);
      r.px = r.x; r.py = r.y;
      r.hist.push(r.x, r.y);
      if (r.hist.length > 28) r.hist.splice(0, 2);
      r.x = r.x0 + (r.tx - r.x0) * u + Math.sin(r.t * r.wob) * 3 * S * (1 - u);
      r.y = r.y0 + (r.ty - r.y0) * e;
      // Gnisthale
      r.emitAcc += dt * 70 * quality;
      while (r.emitAcc >= 1) {
        r.emitAcc -= 1;
        if (parts.length >= emberCap) break;
        const f = Math.random();
        const p = spawn(EMBER, r.px + (r.x - r.px) * f, r.py + (r.y - r.py) * f,
          rnd(-40, 40) * S, rnd(30, 140) * S, rnd(0.25, 0.65), rnd(1.3, 2.3) * S * r.size,
          Math.random() < 0.75 ? CI_GOLD : CI_GOLD_LIGHT);
        p.drag = 3; p.grav = 260 * S; p.flicker = 0.6;
      }
      if (u >= 1) {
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

    // Partikler
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.age += dt;
      if (p.age < 0) continue; // forsinket knitren
      if (p.age >= p.life) {
        if (p.crack) crackle(p);
        parts[i] = parts[parts.length - 1];
        parts.pop();
        p.group = null;
        pool.push(p);
        continue;
      }
      const d = Math.exp(-p.drag * dt);
      p.vx *= d;
      p.vy = p.vy * d + p.grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.trail) {
        p.histT += dt;
        if (p.histT >= TRAIL_STEP) {
          p.histT = 0;
          p.hist.push(p.x, p.y);
          if (p.hist.length > p.trail * 2) p.hist.splice(0, 2);
        }
      }
      if (p.emit > 0 && parts.length < emberCap) {
        p.emitAcc += p.emit * dt * quality;
        while (p.emitAcc >= 1) {
          p.emitAcc -= 1;
          const t = p.age / p.life;
          const q = spawn(EMBER, p.x + rnd(-1, 1) * S, p.y + rnd(-1, 1) * S,
            p.vx * 0.06 + rnd(-8, 8) * S, p.vy * 0.06 + rnd(0, 18) * S,
            p.emitLife * rnd(0.6, 1.1) * (1 - t * 0.4), p.emitSize * rnd(0.7, 1.15), p.emitCi);
          q.drag = 2; q.grav = 50 * S; q.flicker = 0.7; q.fade = 0.15;
        }
      }
    }
  }

  function crackle(p) {
    const n = quality > 0.6 ? 3 : 2;
    for (let k = 0; k < n; k++) {
      if (parts.length >= maxParticles) return;
      const c = spawn(CRACK, p.x + rnd(-7, 7) * S, p.y + rnd(-7, 7) * S, rnd(-20, 20) * S, rnd(-20, 20) * S,
        rnd(0.05, 0.12), rnd(2.2, 3.6) * S, Math.random() < 0.7 ? CI_WHITE : CI_GOLD_LIGHT);
      c.age = -rnd(0, 0.18);
      c.drag = 4; c.grav = 0; c.fade = 0;
    }
    const g = p.group;
    if (g && !g.sounded) {
      g.sounded = true;
      emitSound('crackle', { x: p.x / W, y: p.y / H, size: g.size });
    }
  }

  function alphaOf(p) {
    const t = p.age / p.life;
    let a = t < p.fade ? 1 : 1 - (t - p.fade) / (1 - p.fade);
    if (p.kind === STAR && t < 0.06) a = 0.6 + t * 6.6; // kort, hvid indtænding
    if (p.flicker && t > 0.25) a *= 1 - p.flicker * Math.random() * Math.min(1, t * 1.4);
    return a;
  }

  function drawLight(dt) {
    const hasLight = parts.length || rockets.length || flashes.length;
    if (!hasLight && !lightDirty) return;

    // Udtoning: fjern det meste af det, der står, i stedet for at male sort. Kort efterglød
    // (de lange haler tegnes eksplicit), så der ikke bliver hængende spøgelsesrester (8-bit-afrunding).
    lc.globalCompositeOperation = 'destination-out';
    lc.globalAlpha = 1;
    lc.fillStyle = `rgba(0,0,0,${(1 - Math.pow(PERSIST, dt * 60)).toFixed(4)})`;
    lc.fillRect(0, 0, W, H);
    lc.globalCompositeOperation = 'lighter';
    if (!hasLight) return;
    lightDirty = true;

    // Glimt ved eksplosioner
    for (const f of flashes) {
      const t = f.age / f.life;
      const a = f.peak * (1 - t) * (1 - t);
      if (a <= 0.003) continue;
      const d = f.r;
      lc.globalAlpha = a;
      lc.drawImage(pal[f.ci].soft, f.x - d, f.y - d, d * 2, d * 2);
    }

    // 1) Bevægelsesstreger, samlet pr. farve og alfa-trin (få stroke-kald).
    for (let b = 0; b < buckets.length; b++) buckets[b].length = 0;
    const SK = 0.05; // stregens længde i sekunders fart
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (p.age < 0 || !p.streak) continue;
      const a = alphaOf(p);
      p.a = a;
      if (a < 0.04) continue;
      buckets[p.ci * 4 + Math.min(3, (a * 4) | 0)].push(p);
    }
    lc.lineCap = 'round';
    for (let b = 0; b < buckets.length; b++) {
      const list = buckets[b];
      if (!list.length) continue;
      lc.globalAlpha = ((b & 3) + 1) * 0.24;
      lc.strokeStyle = pal[b >> 2].stroke;
      lc.lineWidth = list[0].size * 0.75;
      lc.beginPath();
      for (let k = 0; k < list.length; k++) {
        const p = list[k];
        lc.moveTo(p.x - p.vx * SK, p.y - p.vy * SK);
        lc.lineTo(p.x, p.y);
      }
      lc.stroke();
    }

    // 1b) Haler som polylinjer (willow, palme, peony): delt i stykker med faldende lysstyrke.
    for (let b = 0; b < tbuckets.length; b++) tbuckets[b].length = 0;
    // Loft over antal linjestykker pr. frame (det er stregerne, der koster fyldrate).
    let segBudget = Math.round(3500 * quality);
    for (let i = 0; i < parts.length && segBudget > 0; i++) {
      const p = parts[i];
      if (!p.trail || p.age < 0) continue;
      const h = p.hist;
      const n = h.length >> 1;
      if (n < 2) continue;
      const a = p.streak ? p.a : alphaOf(p);
      if (a < 0.05) continue;
      segBudget -= n;
      // fire stykker: ældst (svagest) → nyest (stærkest)
      for (let j = 0; j < 4; j++) {
        const i0 = Math.floor((j * (n - 1)) / 4), i1 = j === 3 ? n : Math.floor(((j + 1) * (n - 1)) / 4) + 1;
        if (i1 - i0 < 2 && j < 3) continue;
        const lv = Math.min(TRAIL_LEVELS - 1, Math.floor(a * TRAIL_W[j] * TRAIL_LEVELS) - 1);
        if (lv < 0) continue;
        tbuckets[p.ci * TRAIL_LEVELS + lv].push(p, i0, i1);
      }
    }
    for (let b = 0; b < tbuckets.length; b++) {
      const list = tbuckets[b];
      if (!list.length) continue;
      lc.globalAlpha = (((b % TRAIL_LEVELS) + 1) / TRAIL_LEVELS) * TRAIL_ALPHA;
      lc.strokeStyle = pal[(b / TRAIL_LEVELS) | 0].stroke;
      lc.lineWidth = list[0].size * 0.6;
      lc.beginPath();
      for (let k = 0; k < list.length; k += 3) {
        const p = list[k], i0 = list[k + 1], i1 = list[k + 2], h = p.hist;
        lc.moveTo(h[i0 * 2], h[i0 * 2 + 1]);
        for (let m = i0 + 1; m < i1 && m * 2 < h.length; m++) lc.lineTo(h[m * 2], h[m * 2 + 1]);
        if (i1 >= (h.length >> 1)) lc.lineTo(p.x, p.y);
      }
      lc.stroke();
    }

    // 2) Glødende kerner — tegnes i enhedspixels med uskalerede sprites
    const k = dpr * lightRes;
    lc.setTransform(1, 0, 0, 1, 0, 0);
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (p.age < 0) continue;
      let a, d;
      if (p.kind === CRACK) {
        const t = p.age / p.life;
        a = 1 - t;
        d = p.size * (4 + 5 * Math.sin(Math.min(1, t * 2) * Math.PI * 0.5));
      } else {
        a = p.streak ? p.a : alphaOf(p);
        d = p.size * (p.kind === STAR ? 5.2 : 4);
      }
      if (a < 0.03) continue;
      lc.globalAlpha = a > 0.9 ? 0.9 : a;
      const dd = d * k;
      if (dd > 64) { lc.drawImage(pal[p.ci].sprite, p.x * k - dd * 0.5, p.y * k - dd * 0.5, dd, dd); continue; }
      const mi = MIP_FOR[dd | 0];
      const sz = MIP_SIZES[mi];
      lc.drawImage(pal[p.ci].mips[mi], Math.round(p.x * k - sz * 0.5), Math.round(p.y * k - sz * 0.5));
    }
    lc.setTransform(k, 0, 0, k, 0, 0);

    // 3) Raketternes hoveder
    for (const r of rockets) {
      if (r.t < 0) continue;
      const d = 11 * S * r.size;
      lc.globalAlpha = 1;
      lc.drawImage(pal[CI_GOLD_LIGHT].sprite, r.x - d, r.y - d, d * 2, d * 2);
      // Hale: polylinje i tre stykker, svagest bagerst
      const h = r.hist, n = h.length >> 1;
      lc.strokeStyle = GOLD_LIGHT;
      for (let j = 0; j < 3 && n > 3; j++) {
        const i0 = Math.floor((j * (n - 1)) / 3), i1 = Math.floor(((j + 1) * (n - 1)) / 3);
        lc.globalAlpha = 0.18 + j * 0.25;
        lc.lineWidth = (1.2 + j * 0.8) * S * r.size;
        lc.beginPath();
        lc.moveTo(h[i0 * 2], h[i0 * 2 + 1]);
        for (let m = i0 + 1; m <= i1; m++) lc.lineTo(h[m * 2], h[m * 2 + 1]);
        lc.stroke();
      }
    }
    lc.globalAlpha = 1;
  }

  // --- eksplosioner -----------------------------------------------------------
  function explode(x, y, colors, size, shape, label) {
    const sz = clamp(size, 0.3, 2.5);
    if (!SHAPES.includes(shape)) shape = 'peony';
    const R = 0.235 * H * Math.pow(sz, 0.85);           // ønsket radius
    const main = ci(colors[0]);
    // Ved lav kvalitet: lidt færre stjerner pr. eksplosion (showet skyder i stedet sjældnere).
    const n = (base) => Math.max(10, Math.min(Math.round(base * Math.pow(sz, 1.15) * Math.sqrt(quality)), budget()));
    const group = { size: sz, sounded: false };
    const starSize = 2.7 * S * Math.pow(sz, 0.5);
    const colorOf = (k) => ci(colors[k % colors.length]);

    flashes.push({ x, y, age: 0, life: 0.16, r: R * 0.42, peak: 0.34, ci: main });
    flashes.push({ x, y, age: 0, life: 0.08, r: R * 0.16, peak: 0.85, ci: CI_WHITE });

    if (shape === 'peony' || shape === 'crackle' || shape === 'double') {
      const drag = 2.5;
      const count = n(shape === 'double' ? 100 : 130);
      const v0 = R * drag;
      for (let k = 0; k < count; k++) {
        // Punkt på en kugle, projiceret: tæt ved kanten, som rigtigt fyrværkeri.
        const z = Math.random() * 2 - 1, th = Math.random() * TAU, r = Math.sqrt(1 - z * z);
        const v = v0 * rnd(0.88, 1.04);
        const p = spawn(STAR, x, y, Math.cos(th) * r * v, Math.sin(th) * r * v - 20 * S, rnd(1.5, 2.1),
          starSize * rnd(0.85, 1.15), shape === 'crackle' ? ci(pick([GOLD, GOLD_LIGHT, colors[0]])) : colorOf(k));
        p.drag = drag; p.grav = 150 * S; p.fade = rnd(0.45, 0.65); p.flicker = 0.35;
        if (quality > 0.9) p.trail = Math.round(0.25 / TRAIL_STEP);
        p.emit = 0; p.emitLife = 0.4; p.emitSize = p.size * 0.55;
        if (shape === 'crackle') { p.crack = Math.random() < 0.9; p.group = group; p.life = rnd(1.0, 1.35); p.flicker = 0.55; }
      }
      if (shape === 'double') {
        const inner = colors.length > 1 ? colors.slice(1) : [GOLD_LIGHT];
        const c2 = n(60);
        for (let k = 0; k < c2; k++) {
          const th = (k / c2) * TAU + rnd(-0.03, 0.03);
          const v = R * 0.5 * drag * rnd(0.95, 1.03);
          const p = spawn(STAR, x, y, Math.cos(th) * v, Math.sin(th) * v, rnd(1.3, 1.6),
            starSize * 0.9, ci(inner[k % inner.length]));
          p.drag = drag; p.grav = 140 * S; p.fade = 0.5; p.flicker = 0.5;
        }
      }
    } else if (shape === 'ring') {
      const drag = 2.3;
      const count = n(80);
      const tilt = rnd(0, Math.PI), squash = rnd(0.35, 1);
      const ct = Math.cos(tilt), st = Math.sin(tilt);
      const v0 = R * drag * 0.95;
      for (let k = 0; k < count; k++) {
        const th = (k / count) * TAU;
        const ux = Math.cos(th), uy = Math.sin(th) * squash;
        const v = v0 * rnd(0.97, 1.02);
        const p = spawn(STAR, x, y, (ux * ct - uy * st) * v, (ux * st + uy * ct) * v, rnd(1.5, 1.8),
          starSize * 1.05, colorOf(k));
        p.drag = drag; p.grav = 130 * S; p.fade = 0.6; p.flicker = 0.3;
        p.emit = quality > 0.65 ? 10 : 0; p.emitLife = 0.35; p.emitSize = p.size * 0.5;
      }
      // Lille kerne i midten
      const c2 = n(24);
      for (let k = 0; k < c2; k++) {
        const th = Math.random() * TAU, v = R * 0.25 * drag * Math.random();
        const p = spawn(STAR, x, y, Math.cos(th) * v, Math.sin(th) * v, rnd(0.8, 1.2), starSize * 0.8, CI_GOLD_LIGHT);
        p.drag = drag; p.flicker = 0.7;
      }
    } else if (shape === 'willow') {
      const drag = 2.6;
      const count = n(64);
      const v0 = R * drag * 0.85;
      for (let k = 0; k < count; k++) {
        const z = Math.random() * 2 - 1, th = Math.random() * TAU, r = Math.sqrt(1 - z * z);
        const v = v0 * rnd(0.85, 1.05);
        const p = spawn(STAR, x, y, Math.cos(th) * r * v, Math.sin(th) * r * v - 30 * S, rnd(2.8, 3.6),
          starSize * 0.85, colorOf(k));
        p.drag = drag; p.grav = 150 * S; p.fade = 0.3; p.flicker = 0.5; p.life = rnd(3.0, 3.8);
        p.trail = Math.round(0.9 / TRAIL_STEP);
        p.emit = 4; p.emitLife = 1.1; p.emitCi = Math.random() < 0.6 ? CI_GOLD : CI_GOLD_LIGHT; p.emitSize = p.size * 0.7;
      }
    } else if (shape === 'palm') {
      const drag = 1.6;
      const arms = Math.max(5, Math.round(rnd(7, 11) * Math.min(1, quality + 0.2)));
      const v0 = R * drag * 1.05;
      for (let k = 0; k < arms; k++) {
        const th = -Math.PI / 2 + (k / arms - 0.5) * Math.PI * 1.75 + rnd(-0.08, 0.08);
        const v = v0 * rnd(0.9, 1.05);
        const p = spawn(STAR, x, y, Math.cos(th) * v, Math.sin(th) * v, rnd(1.9, 2.3), starSize * 1.6, colorOf(k));
        p.drag = drag; p.grav = 190 * S; p.fade = 0.55; p.flicker = 0.2;
        p.trail = Math.round(0.9 / TRAIL_STEP);
        p.emit = 30; p.emitLife = 0.8; p.emitCi = CI_GOLD; p.emitSize = p.size * 0.5;
      }
      const c2 = n(30);
      for (let k = 0; k < c2; k++) {
        const th = Math.random() * TAU, v = R * 0.3 * 2.4 * Math.random();
        const p = spawn(STAR, x, y, Math.cos(th) * v, Math.sin(th) * v, rnd(0.6, 1), starSize * 0.7, CI_GOLD_LIGHT);
        p.drag = 2.4; p.flicker = 0.8;
      }
    }

    if (label) addLabel(label, x, y, colors[0], sz);
    emitSound('boom', { x: x / W, y: y / H, size: sz, shape });
    wake();
  }

  function addLabel(text, x, y, color, sz) {
    const t = String(text).trim().slice(0, 24);
    if (!t) return;
    labels.push({ text: t, x, y, color, age: 0, life: 2.6, size: clamp(sz, 0.8, 1.4) });
    if (labels.length > 8) labels.shift();
  }

  function glimpse(x, y, colors, sz, label) {
    // Reduceret bevægelse: et kort, stille glimt i stedet for partikler.
    flashes.push({ x, y, age: 0, life: 0.7, r: 0.12 * H * clamp(sz, 0.5, 2), peak: 0.45, ci: ci(colors[0]) });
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
        pc.fillStyle = toHex(mixRgb(rgb, [255, 255, 255], 0.55));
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
  function runShow(dt) {
    const cfg = SHOW[level];
    if (!cfg) return;
    showTimer -= dt;
    if (showTimer > 0) return;
    showTimer = rnd(cfg.gap[0], cfg.gap[1]) / Math.pow(quality, 0.8);
    // Hold igen, hvis vi er tæt på loftet (så ingen eksplosion bliver "tynd").
    if (parts.length > maxParticles * quality * 0.85) { showTimer *= 0.5; return; }
    const count = Math.round(rnd(cfg.salvo[0], cfg.salvo[1] + 0.99) - 0.49);
    if (level === 3 && Math.random() < 0.12) {
      // Guldgardin: en række guldpile på tværs af himlen
      const k = 5;
      for (let i = 0; i < k; i++) {
        launch({ x: 0.12 + (0.76 * i) / (k - 1), y: rnd(0.16, 0.24), color: [GOLD], size: 1.1, shape: 'willow', delay: i * 0.09, silent: i > 0 });
      }
      showTimer += 0.35;
      return;
    }
    const salvoColor = Math.random() < cfg.gold ? [GOLD, GOLD_LIGHT] : null;
    for (let i = 0; i < Math.max(1, count); i++) {
      const color = salvoColor || (Math.random() < 0.3
        ? [pick(CONFETTI_COLORS), pick(CONFETTI_COLORS)]
        : [pick(CONFETTI_COLORS)]);
      launch({
        x: rnd(0.08, 0.92), y: rnd(0.14, level === 1 ? 0.38 : 0.44), color,
        size: rnd(cfg.size[0], cfg.size[1]), shape: pick(cfg.shapes), delay: i * rnd(0.05, 0.22),
        silent: i > 1,
      });
    }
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

  function launch(o) {
    const colors = colorList(o.color, [GOLD]);
    const size = clamp(num(o.size, 1), 0.3, 2.5);
    const x = clamp(num(o.x, 0.5), 0, 1) * W;
    const y = clamp(num(o.y, rnd(0.15, 0.38)), 0.03, 0.95) * H;
    const T = rnd(0.95, 1.25) * (0.55 + 0.45 * (1 - y / H)) + 0.15;
    rockets.push({
      x0: x + rnd(-0.03, 0.03) * W, y0: H + 12 * S, tx: x, ty: y,
      x: 0, y: H + 12 * S, px: 0, py: H + 12 * S,
      t: -num(o.delay, 0), T, hist: [], wob: rnd(9, 15), emitAcc: 0, size, colors,
      shape: o.shape || pickShape(), label: o.label || '',
    });
    const r = rockets[rockets.length - 1];
    r.x = r.px = r.x0;
    if (!o.silent) emitSound('launch', { x: x / W, size, delay: num(o.delay, 0) });
  }

  // (Raketter med forsinkelse "venter" ved t < 0 — de flyver først, når t ≥ 0.)
  function pickShape() {
    return pick(['peony', 'peony', 'peony', 'ring', 'willow', 'crackle', 'double', 'palm']);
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
      level = n;
      if (level) wake();
    },

    clear() {
      if (destroyed) return;
      for (const p of parts) pool.push(p);
      for (const p of paper) paperPool.push(p);
      parts.length = rockets.length = flashes.length = labels.length = paper.length = floats.length = rains.length = 0;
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
        running: !!raf, light: parts.length, paper: paper.length, rockets: rockets.length,
        quality: +quality.toFixed(2), frameMs: +emaFrame.toFixed(2), workMs: +emaWork.toFixed(2),
        dpr, width: W, height: H, level, reduced, destroyed, time: +simTime.toFixed(3),
      };
    },
  };
  return api;
}
