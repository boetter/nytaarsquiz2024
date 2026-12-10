// ============================================================================
// "Danmarkskortet" (map) — sæt en nål på danmarkskortet, dér hvor det skete.
// Tryk sætter nålen; træk flytter den (med en lup over fingeren og sigtekorn).
// Piletasterne flytter nålen (solo på computer). Bornholm ligger i en indsat ramme
// øverst til højre — project/unproject i data/dkmap.js håndterer den.
// value = { lat, lon } (afrundet til 4 decimaler). Facit: q.lat / q.lon / q.place,
// fuldt hus inden for q.r0 km (standard MAP_R0), 0 point ved q.r1 km (MAP_R1).
// ============================================================================

import { html, Component, useState, useEffect, useLayoutEffect, useRef, useMemo } from '../vendor/preact-htm.js';
import { defineMechanic } from './contract.js';
import { distanceKm, MAP_R0, MAP_R1, MAP_CORRECT_KM } from '../game/judge.js';
import { PLAYER_COLORS } from '../game/protocol.js';
import { cx, clamp, colorVar } from '../lib/util.js';
import { num } from '../lib/format.js';
import { pickSeeded } from '../lib/rng.js';
import { useTimeline, usePointerDrag } from '../lib/hooks.js';
import { Avatar } from '../ui/kit.js';
import { VIEW, INSET, BOUNDS, LAND, NEIGHBORS, CHANNELS, KM_PER_UNIT, project, unproject, inInset } from '../../data/dkmap.js';

const ASPECT = VIEW.w / VIEW.h;
const LOUPE_ZOOM = 2.6;
const round4 = (v) => Math.round(v * 1e4) / 1e4;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const hasValue = (v) => !!v && isNum(v.lat) && isNum(v.lon);
const r0Of = (q) => (isNum(q.r0) ? q.r0 : MAP_R0);
const r1Of = (q) => (isNum(q.r1) ? q.r1 : MAP_R1);

/** Kortpunkt for et geografisk punkt, klemt ind på kortet (falske/afvigende svar kan ligge udenfor). */
function toView(lat, lon) {
  // Et svar sat med fingeren ligger altid på kortet. Andre punkter (fx Østersøen mellem Skåne og
  // Bornholm) klemmes ind i det nærmeste udsnit: hovedkortet eller Bornholm-rammen.
  let la = lat;
  let lo = lon;
  if (lo > BOUNDS.lonMax && lo < INSET.lonMin) {
    if (lo >= (BOUNDS.lonMax + INSET.lonMin) / 2) lo = INSET.lonMin;
    else lo = BOUNDS.lonMax;
  }
  if (lo >= INSET.lonMin) {
    la = clamp(la, INSET.latMin + 0.005, INSET.latMax - 0.005);
    lo = clamp(lo, INSET.lonMin + 0.005, INSET.lonMax - 0.005);
  }
  const p = project(la, lo);
  return { x: clamp(p.x, 4, VIEW.w - 4), y: clamp(p.y, 4, VIEW.h - 4) };
}
const pct = (p) => ({ left: (p.x / VIEW.w) * 100 + '%', top: (p.y / VIEW.h) * 100 + '%' });
/** Kortenheder pr. km ved et kortpunkt (Bornholm-rammen er forstørret). */
const unitsPerKm = (p) => (inInset(p.x, p.y) ? INSET.scale || 1 : 1) / KM_PER_UNIT;
const kmText = (km) => (km < 1 ? 'lige i plet' : `${num(Math.round(km))} km`);

/** Store byer til orientering — vises først, når facit er afsløret. */
const CITIES = [
  // side: hvor navnet står i forhold til prikken, valgt så det står på land og ikke krydser kysten
  { name: 'København', lat: 55.676, lon: 12.568, side: 'l' },
  { name: 'Aarhus', lat: 56.157, lon: 10.211, side: 'l' },
  { name: 'Odense', lat: 55.396, lon: 10.388, side: 'd' },
  { name: 'Aalborg', lat: 57.048, lon: 9.919, side: 'u' },
  { name: 'Esbjerg', lat: 55.476, lon: 8.459, side: 'r' },
  { name: 'Rønne', lat: 55.101, lon: 14.706, side: 'r' },
];

const FAR_LINES = ['men flot land!', 'god tur hjem!', 'det er også Danmark.', 'men flot nål!', 'luftlinje, vel at mærke.'];

// ---------------------------------------------------------------------------
// Fælles: kortets størrelse (fyld beholderen med fast højde/bredde-forhold)
// ---------------------------------------------------------------------------
/** Rodens polstring er telefonens sikre zone (hak, runde hjørner, hjemmestreg): dér regner kortet ikke med plads. */
function rootPad(root) {
  const cs = getComputedStyle(root);
  const px = (v) => parseFloat(v) || 0;
  return { l: px(cs.paddingLeft), t: px(cs.paddingTop), r: px(cs.paddingRight), b: px(cs.paddingBottom) };
}

/** Den synlige ramme om mobilens visning: kolonnens indre (.k-phone-root klipper sit indhold) – ellers hele vinduet. */
function frameOf(el) {
  const root = el && el.closest ? el.closest('.k-phone-root') : null;
  if (!root) return { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
  const r = root.getBoundingClientRect();
  const pad = rootPad(root);
  const left = r.left + root.clientLeft;
  const top = r.top + root.clientTop;
  return { left: left + pad.l, top: top + pad.t, right: left + root.clientWidth - pad.r, bottom: top + root.clientHeight - pad.b };
}

/**
 * Fri plads på hver side af el inden for rammen. Måles i layoutet (offsetLeft) og ikke med getBoundingClientRect:
 * scenens indgangsanimation skalerer og drejer indholdet, mens der måles, og så bliver rektanglerne for smalle.
 */
function sideRoom(el) {
  const root = el.closest ? el.closest('.k-phone-root') : null;
  let x = 0;
  let n = el;
  while (n && n !== root) {
    x += n.offsetLeft;
    n = n.offsetParent;
    if (n && n !== root) x += n.clientLeft;
  }
  if (root && n === root) {
    const pad = rootPad(root);
    return Math.max(0, Math.min(x - pad.l, root.clientWidth - pad.r - x - el.offsetWidth));
  }
  const r = el.getBoundingClientRect();
  return Math.max(0, Math.min(r.left, window.innerWidth - r.right));
}

function useFit(ref, bleed = false) {
  const [size, setSize] = useState(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => {
      let w = el.clientWidth;
      const h = el.clientHeight;
      if (!w || !h) return;
      if (bleed) {
        // mobil: havet er gennemsigtigt, så kortet må gerne gå helt ud til skærmkanten
        // (på tablet og computer: til kanten af kolonnen – længere ude bliver det klippet)
        w += 2 * sideRoom(el);
      }
      let bw = w;
      let bh = w / ASPECT;
      if (bh > h) {
        bh = h;
        bw = h * ASPECT;
      }
      setSize((s) => (s && Math.abs(s.w - bw) < 0.5 && Math.abs(s.h - bh) < 0.5 ? s : { w: bw, h: bh }));
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  return size;
}

let uidN = 0;
const useUid = () => useMemo(() => 'dkm' + (uidN += 1), []);

const GRID_LAT = [55, 56, 57];
const GRID_LON = [9, 10, 11, 12];

/**
 * Selve kortet som SVG. Tegnes ÉN gang (shouldComponentUpdate) — nål og lup flyttes med transform.
 * Land = papir med blækstreg og hård skygge; hav = nat; naboer svagt tonet.
 */
class MapArt extends Component {
  shouldComponentUpdate(next) {
    return next.uid !== this.props.uid || next.cls !== this.props.cls;
  }

  render({ uid, cls }) {
    const id = uid + '-land';
    const top = project(BOUNDS.latMax, 9).y;
    const bottom = project(BOUNDS.latMin, 9).y;
    return html`<svg class=${cx('m-map-svg', cls)} viewBox=${`0 0 ${VIEW.w} ${VIEW.h}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">
      <defs>
        <path id=${id} d=${LAND} fill-rule="evenodd" vector-effect="non-scaling-stroke" />
        <radialGradient id=${uid + '-fg'} cx="0.46" cy="0.52" r="0.62">
          <stop offset="0.62" stop-color="#fff" />
          <stop offset="1" stop-color="#000" />
        </radialGradient>
        <mask id=${uid + '-fade'} maskUnits="userSpaceOnUse" x="0" y="0" width=${VIEW.w} height=${VIEW.h}>
          <rect x="0" y="0" width=${VIEW.w} height=${VIEW.h} fill=${`url(#${uid}-fg)`} />
        </mask>
      </defs>
      <g mask=${`url(#${uid}-fade)`}>
        <g class="m-map-grid">
          ${GRID_LAT.map((lat) => {
            const y = project(lat, 9).y;
            return html`<line key=${'a' + lat} x1="0" x2=${VIEW.w} y1=${y} y2=${y} vector-effect="non-scaling-stroke" />`;
          })}
          ${GRID_LON.map((lon) => {
            const x = project(56, lon).x;
            return html`<line key=${'o' + lon} x1=${x} x2=${x} y1=${top} y2=${bottom} vector-effect="non-scaling-stroke" />`;
          })}
        </g>
        <path class="m-map-nb" d=${NEIGHBORS} vector-effect="non-scaling-stroke" />
      </g>
      <rect class="m-map-inset" x=${INSET.x} y=${INSET.y} width=${INSET.w} height=${INSET.h} rx="12" vector-effect="non-scaling-stroke" />
      <use class="m-map-shadow" href=${'#' + id} transform="translate(0 5)" />
      <use class="m-map-land" href=${'#' + id} />
      <path class="m-map-ch" d=${CHANNELS} vector-effect="non-scaling-stroke" />
    </svg>`;
  }
}

/** Målestok (50 km) i kortets enheder — som HTML, så teksten ikke skaleres med kortet. */
function ScaleBar({ km = 50 }) {
  // beholderen er 40 % af kortets bredde; bjælken er en andel af den
  const w = (km / KM_PER_UNIT / VIEW.w) * 100 / 0.4;
  return html`<div class="m-map-scale" aria-hidden="true">
    <span class="m-map-scale-bar" style=${{ width: w + '%' }}></span>
    <span class="m-map-scale-label">${km} km</span>
  </div>`;
}

/** Nålen (knappenål med rødt hoved), spidsen sidder i elementets (0,0). */
function PinGlyph({ cls }) {
  return html`<span class=${cx('m-map-pin-body', cls)} aria-hidden="true">
    <span class="m-map-pin-shadow"></span>
    <span class="m-map-pin-needle"></span>
    <span class="m-map-pin-head"></span>
  </span>`;
}

// ---------------------------------------------------------------------------
// Mobil
// ---------------------------------------------------------------------------
function Input({ q, value, onChange, locked, ctx }) {
  const wrap = useRef(null);
  const boxRef = useRef(null);
  const pinRef = useRef(null);
  const loupeRef = useRef(null);
  const lensRef = useRef(null);
  const size = useFit(wrap, true);
  const uid = useUid();
  const loupeUid = useUid();
  const pt = useRef(hasValue(value) ? toView(value.lat, value.lon) : null);
  const [has, setHas] = useState(!!pt.current);
  const [dragging, setDragging] = useState(false);
  const st = useRef(null);
  const raf = useRef(0);
  const sizeRef = useRef(size);
  sizeRef.current = size;

  const scale = () => (sizeRef.current ? sizeRef.current.w / VIEW.w : 1);

  const placePin = () => {
    const el = pinRef.current;
    if (!el || !pt.current || !sizeRef.current) return;
    const s = scale();
    el.style.transform = `translate3d(${(pt.current.x * s).toFixed(1)}px, ${(pt.current.y * s).toFixed(1)}px, 0)`;
  };

  const placeLoupe = () => {
    const d = st.current;
    const lp = loupeRef.current;
    const lens = lensRef.current;
    if (!d || !lp || !lens || !pt.current) return;
    const s = scale();
    const D = lp.offsetWidth || 120;
    const rect = d.rect;
    const gap = D * 0.22;
    let fx = d.fx;
    let fy = d.fy;
    let cxp = fx;
    let cyp = fy - D / 2 - gap - 12;
    if (rect.top + cyp - D / 2 < 8) {
      // ingen plads over fingeren: læg luppen ved siden af
      cyp = fy - D * 0.2;
      cxp = fx + (fx < rect.width / 2 ? 1 : -1) * (D / 2 + gap + 18);
    }
    const f = d.frame;
    cxp = clamp(cxp, f.left + 6 - rect.left + D / 2, f.right - 6 - rect.left - D / 2);
    cyp = clamp(cyp, f.top + 6 - rect.top + D / 2, f.bottom - 6 - rect.top - D / 2);
    lp.style.transform = `translate3d(${(cxp - D / 2).toFixed(1)}px, ${(cyp - D / 2).toFixed(1)}px, 0)`;
    const z = LOUPE_ZOOM;
    lens.style.transform = `translate3d(${(D / 2 - pt.current.x * s * z).toFixed(1)}px, ${(D / 2 - pt.current.y * s * z).toFixed(1)}px, 0)`;
  };

  const frame = () => {
    raf.current = 0;
    placePin();
    placeLoupe();
  };
  const schedule = () => {
    if (!raf.current) raf.current = requestAnimationFrame(frame);
  };
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  useLayoutEffect(placePin, [size, has]);

  // Ny kladde udefra (fx genindlæsning eller låst svar)
  useEffect(() => {
    if (!hasValue(value) || st.current) return;
    const cur = pt.current ? unproject(pt.current.x, pt.current.y) : null;
    if (cur && Math.abs(round4(cur.lat) - value.lat) < 1e-4 && Math.abs(round4(cur.lon) - value.lon) < 1e-4) return;
    pt.current = toView(value.lat, value.lon);
    setHas(true);
    placePin();
  }, [hasValue(value) ? value.lat + ',' + value.lon : '']);

  const drop = () => {
    const b = pinRef.current && pinRef.current.querySelector('.m-map-pin-body');
    if (!b) return;
    b.classList.remove('is-drop');
    void b.offsetWidth;
    b.classList.add('is-drop');
  };

  const commit = () => {
    if (!pt.current) return;
    const g = unproject(pt.current.x, pt.current.y);
    onChange({ lat: round4(g.lat), lon: round4(g.lon) });
  };

  const setPoint = (x, y) => {
    pt.current = { x: clamp(x, 2, VIEW.w - 2), y: clamp(y, 2, VIEW.h - 2) };
  };

  const drag = usePointerDrag({
    disabled: locked || !size,
    onStart: (i) => {
      const box = boxRef.current;
      if (!box) return false;
      const rect = box.getBoundingClientRect();
      const s = scale();
      const fx = i.x - rect.left;
      const fy = i.y - rect.top;
      let mode = 'place';
      if (pt.current) {
        const px = pt.current.x * s;
        const py = pt.current.y * s;
        // tæt på nålen: tag fat i den (relativ flytning) i stedet for at flytte den hen under fingeren
        if (Math.hypot(fx - px, fy - py) < Math.max(34, rect.width * 0.09)) mode = 'grab';
      }
      if (mode === 'place') setPoint(fx / s, fy / s);
      st.current = { rect, frame: frameOf(box), fx, fy, x0: pt.current.x, y0: pt.current.y };
      if (!has) setHas(true);
      setDragging(true);
      ctx.buzz(8);
      schedule();
      return undefined;
    },
    onMove: (i) => {
      const d = st.current;
      if (!d) return;
      const s = scale();
      d.fx = i.x - d.rect.left;
      d.fy = i.y - d.rect.top;
      setPoint(d.x0 + i.dx / s, d.y0 + i.dy / s);
      schedule();
    },
    onEnd: () => {
      if (!st.current) return;
      st.current = null;
      setDragging(false);
      placePin();
      drop();
      ctx.sfx('pop');
      ctx.buzz(14);
      commit();
    },
  });

  const onKeyDown = (e) => {
    if (locked) return;
    const k = e.key;
    const dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (!dirs[k]) return;
    e.preventDefault();
    const step = e.shiftKey ? 12 : 3;
    if (!pt.current) setPoint(VIEW.w * 0.42, VIEW.h * 0.55);
    else setPoint(pt.current.x + dirs[k][0] * step, pt.current.y + dirs[k][1] * step);
    if (!has) setHas(true);
    placePin();
    commit();
  };

  const boxStyle = size ? { width: size.w + 'px', height: size.h + 'px' } : { visibility: 'hidden' };
  const lensStyle = size ? { width: size.w * LOUPE_ZOOM + 'px', height: size.h * LOUPE_ZOOM + 'px' } : null;

  return html`<div class=${cx('m-map-in', locked && 'is-locked', has && 'has-pin', dragging && 'is-dragging')} ref=${wrap}>
    <div class=${cx('m-map-box', !locked && 'm-map-box--live')} ref=${boxRef} style=${boxStyle}
        tabindex=${locked ? -1 : 0} role="application"
        aria-label="Danmarkskortet: tryk for at sætte nålen, træk for at flytte den, eller brug piletasterne"
        onKeyDown=${onKeyDown} ...${drag}>
      <${MapArt} uid=${uid} />
      <${ScaleBar} />
      ${!has && !locked ? html`<div class="m-map-hint"><span class="m-map-hint-in">Tryk dér, hvor det skete</span></div>` : null}
      ${has ? html`<div class="m-map-pin" ref=${pinRef}><${PinGlyph} cls="is-drop" /></div>` : null}
      <div class=${cx('m-map-loupe', dragging && 'is-on')} ref=${loupeRef} aria-hidden="true">
        <div class="m-map-lens" ref=${lensRef} style=${lensStyle}>${size ? html`<${MapArt} uid=${loupeUid} cls="m-map-svg--lens" />` : null}</div>
        <span class="m-map-cross"></span>
      </div>
    </div>
  </div>`;
}

// ---------------------------------------------------------------------------
// TV: brættet (deles af Stage og Reveal)
// ---------------------------------------------------------------------------
function TvBoard({ children, side, cls }) {
  const wrap = useRef(null);
  const size = useFit(wrap);
  const uid = useUid();
  return html`<div class=${cx('m-map-tv', cls)}>
    <div class="m-map-tv-mapwrap" ref=${wrap}>
      <div class="m-map-box m-map-box--tv" style=${size ? { width: size.w + 'px', height: size.h + 'px' } : { visibility: 'hidden' }}>
        <${MapArt} uid=${uid} />
        <${ScaleBar} />
        ${children}
      </div>
    </div>
    ${side}
  </div>`;
}

function Stage({ q }) {
  const center = project(56.05, 10.3);
  const r0 = r0Of(q);
  return html`<${TvBoard} cls="m-map-tv--stage" side=${html`<div class="m-map-side m-map-side--stage">
      <div class="m-map-ask">
        <span class="m-map-ask-icon" aria-hidden="true">📍</span>
        <span class="m-map-ask-text">Sæt nålen på mobilen</span>
      </div>
      <div class="m-map-rule">
        <div class="m-map-rule-row"><b>${num(r0)} km</b><span>fuldt hus</span></div>
        <div class="m-map-rule-row"><b>${num(r1Of(q))} km</b><span>nul point</span></div>
      </div>
    </div>`}>
    <div class="m-map-radar" style=${pct(center)} aria-hidden="true">
      <span class="m-map-radar-sweep"></span>
      <span class="m-map-radar-ring"></span>
      <span class="m-map-radar-ring is-2"></span>
    </div>
  <//>`;
}

const T_PINS = 250;
const T_FACIT = 2100;
const T_LINES = 3300;
const T_CITIES = 4200;
const REVEAL_MS = 5600;

/** Mærkat under en nål, klemt ind, så den altid holder sig inden for kortfeltet. */
function Tag({ kind, p, text }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const pos = ref.current;
    const anchor = pos && pos.parentElement;
    const box = anchor && anchor.parentElement;
    if (!pos || !box) return;
    const bw = box.clientWidth;
    const bh = box.clientHeight;
    const ax = anchor.offsetLeft;
    const ay = anchor.offsetTop;
    const w = pos.offsetWidth;
    const h = pos.offsetHeight;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const left = clamp(-w / 2, 4 - ax, bw - 4 - ax - w);
    pos.style.left = left + 'px';
    // ingen plads under nålen: læg mærkaten over nålehovedet
    pos.style.top = ay + 0.5 * rem + h > bh - 2 ? -(h + 3.9 * rem) + 'px' : 0.5 * rem + 'px';
  }, [text, p.x, p.y]);
  return html`<div class=${cx('m-map-tag', `m-map-tag--${kind}`)} style=${pct(p)}>
    <span class="m-map-tag-pos" ref=${ref}><span class="m-map-tag-text">${text}</span></span>
  </div>`;
}

function TvPin({ e, p, i, small, delay, step, best, worst }) {
  return html`<div class=${cx('m-map-tpin', small && 'is-small', step >= 0 && 'is-in', step >= 2 && (best || worst) && 'is-marked', step >= 2 && !best && !worst && 'is-dim')}
      style=${{ ...pct(p), '--pc': colorVar(e.player.color), animationDelay: delay + 'ms', zIndex: 10 + i }} title=${e.player.name}>
    <span class="m-map-tpin-needle"></span>
    ${small
      ? html`<span class="m-map-tpin-dot"></span>`
      : html`<${Avatar} emoji=${e.player.avatar} color=${e.player.color} size="sm" class="m-map-tpin-head" />`}
  </div>`;
}

/**
 * Facit-mærkaten ved målet: står i det hjørne af nålen, hvor den dækker færrest spillernålene
 * (op/ned × højre/venstre). Ved lige mange nåle vinder det forvalgte hjørne.
 */
function FacitLabel({ place, pins, defLeft, defDown }) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ l: defLeft, down: defDown });
  useLayoutEffect(() => {
    const el = ref.current;
    const anchor = el && el.parentElement;
    const box = anchor && anchor.parentElement;
    if (!el || !box) return;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const bw = box.clientWidth;
    const bh = box.clientHeight;
    const ax = anchor.offsetLeft;
    const ay = anchor.offsetTop;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const dx = 1.2 * rem;
    const dy = 0.6 * rem;
    const cands = [{ l: defLeft, down: defDown }, { l: !defLeft, down: defDown }, { l: defLeft, down: !defDown }, { l: !defLeft, down: !defDown }];
    let best = null;
    cands.forEach((c, k) => {
      const x0 = c.l ? -dx - w : dx;
      const y0 = c.down ? dy : -dy - h;
      const r = { x0, x1: x0 + w, y0, y1: y0 + h };
      // nålene (hoved + nål): ca. 2,6 rem bred og 4 rem høj over spidsen
      let hit = 0;
      pins.forEach((pn) => {
        const px = (pn.x / VIEW.w) * bw - ax;
        const py = (pn.y / VIEW.h) * bh - ay;
        if (px + 1.3 * rem > r.x0 && px - 1.3 * rem < r.x1 && py > r.y0 && py - 4 * rem < r.y1) hit += 1;
      });
      const out = ax + r.x0 < 0 || ax + r.x1 > bw || ay + r.y0 < 0 || ay + r.y1 > bh ? 0.5 : 0;
      const score = hit + out + k * 0.01;
      if (!best || score < best.score) best = { score, c };
    });
    if (best && (best.c.l !== pos.l || best.c.down !== pos.down)) setPos(best.c);
  }, [place]);
  return html`<span ref=${ref} class=${cx('m-map-facit-label', pos.l && 'is-l', pos.down && 'is-down')}><span class="m-map-facit-label-in">${place}</span></span>`;
}

function Reveal({ q, seed, entries, ctx }) {
  const step = useTimeline([T_PINS, T_FACIT, T_LINES, T_CITIES]);
  const facitRef = useRef(null);
  const r0 = r0Of(q);
  const facit = toView(q.lat, q.lon);
  const answered = useMemo(() => entries
    .filter((e) => hasValue(e.value))
    .map((e) => ({ e, km: distanceKm(e.value.lat, e.value.lon, q.lat, q.lon), p: toView(e.value.lat, e.value.lon) })), [entries, q.id]);
  const missing = entries.filter((e) => !hasValue(e.value));
  const byKm = answered.slice().sort((a, b) => a.km - b.km);
  const nearest = byKm[0] || null;
  const farthest = byKm.length > 1 ? byKm[byKm.length - 1] : null;
  const full = byKm.filter((a) => a.km <= Math.max(r0, 0));
  const small = answered.length > 12;
  const dropSpan = Math.min(1500, 140 * answered.length);
  const stagger = answered.length > 1 ? dropSpan / (answered.length - 1) : 0;
  const farLine = useMemo(() => pickSeeded(FAR_LINES, seed + ':' + q.id + ':far'), [seed, q.id]);
  const facitRight = facit.x < VIEW.w * 0.6;

  // Lyd og fyrværkeri på tidslinjen
  useEffect(() => {
    if (step === 0 && answered.length) {
      const n = Math.min(5, answered.length);
      const ids = [];
      for (let k = 0; k < n; k += 1) ids.push(setTimeout(() => ctx.sfx('pop'), Math.round((k * dropSpan) / Math.max(1, n - 1)) + 180));
      return () => ids.forEach(clearTimeout);
    }
    if (step === 1) {
      ctx.sfx('bong');
      const el = facitRef.current;
      if (el && full.length && typeof window !== 'undefined') {
        const r = el.getBoundingClientRect();
        const colors = full.slice(0, 4).map((a) => (PLAYER_COLORS.find((c) => c.name === a.e.player.color) || PLAYER_COLORS[0]).hex);
        ctx.fx.burst({ x: (r.left + r.width / 2) / window.innerWidth, y: (r.top + r.height / 2) / window.innerHeight, color: ['#FFC53D'].concat(colors), size: 1.1, shape: 'ring' });
      }
    }
    if (step === 2 && nearest) ctx.sfx('whoosh');
    return undefined;
  }, [step]);

  const cities = CITIES.filter((c) => distanceKm(c.lat, c.lon, q.lat, q.lon) > 30);
  // Bynavne, som mærkaterne (nærmeste/fjerneste/facit) dækker, skjules: prikken bliver, navnet viger
  const [hiddenCities, setHiddenCities] = useState([]);
  useLayoutEffect(() => {
    if (step < 3) return;
    const box = facitRef.current && facitRef.current.parentElement;
    if (!box) return;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const pad = 0.4 * rem;
    const covers = Array.from(box.querySelectorAll('.m-map-tag-pos, .m-map-facit-label-in')).map((el) => el.getBoundingClientRect());
    const hide = [];
    box.querySelectorAll('.m-map-city').forEach((el) => {
      const n = el.querySelector('.m-map-city-name');
      if (!n) return;
      const r = n.getBoundingClientRect();
      if (covers.some((c) => r.left < c.right + pad && r.right > c.left - pad && r.top < c.bottom + pad && r.bottom > c.top - pad)) hide.push(el.getAttribute('data-city'));
    });
    setHiddenCities(hide);
  }, [step]);

  const label = (a, kind) => {
    const text = kind === 'best'
      ? `${a.e.player.name}: ${kmText(a.km)}`
      : `${a.e.player.name}: ${kmText(a.km)}${a.km > MAP_CORRECT_KM ? ' – ' + farLine : ''}`;
    return html`<${Tag} key=${kind} kind=${kind} p=${a.p} text=${text} />`;
  };

  const side = html`<div class="m-map-side m-map-side--reveal">
    <div class=${cx('m-map-answer', step >= 1 && 'is-in')}>
      <span class="m-map-answer-kicker">Facit</span>
      <span class="m-map-answer-place">${q.place}</span>
      <span class="m-map-answer-rule">Fuldt hus inden for ${num(r0)} km</span>
    </div>
    ${nearest ? html`<div class=${cx('m-map-rank', 'is-best', step >= 2 && 'is-in')}>
      <span class="m-map-rank-label">Tættest på</span>
      <span class="m-map-rank-who"><${Avatar} emoji=${nearest.e.player.avatar} color=${nearest.e.player.color} size="md" />
        <span class="m-map-rank-name">${nearest.e.player.name}</span>
        <span class="m-map-rank-km">${kmText(nearest.km)}</span></span>
    </div>` : null}
    ${farthest ? html`<div class=${cx('m-map-rank', 'is-worst', step >= 2 && 'is-in')}>
      <span class="m-map-rank-label">Længst væk</span>
      <span class="m-map-rank-who"><${Avatar} emoji=${farthest.e.player.avatar} color=${farthest.e.player.color} size="md" />
        <span class="m-map-rank-name">${farthest.e.player.name}</span>
        <span class="m-map-rank-km">${kmText(farthest.km)}</span></span>
    </div>` : null}
    ${answered.length ? html`<div class=${cx('m-map-full', step >= 3 && 'is-in')}>
      ${full.length
        ? html`<span class="m-map-full-label">Fuldt hus:</span>
          <span class="m-map-full-avas">${full.slice(0, 12).map((a) => html`<${Avatar} key=${a.e.player.pid} emoji=${a.e.player.avatar} color=${a.e.player.color} size="sm" title=${a.e.player.name} />`)}
          ${full.length > 12 ? html`<span class="m-map-more">+${full.length - 12}</span>` : null}</span>`
        : html`<span class="m-map-full-label">Ingen inden for ${num(r0)} km. Danmark er større, end man tror.</span>`}
    </div>` : html`<div class=${cx('m-map-full', step >= 1 && 'is-in')}><span class="m-map-full-label">Ingen satte en nål. Kortet føler sig lidt overset.</span></div>`}
    ${missing.length && answered.length ? html`<div class=${cx('m-map-missing', step >= 1 && 'is-in')}>
      <span>Intet svar:</span>
      ${missing.slice(0, 14).map((e) => html`<${Avatar} key=${e.player.pid} emoji=${e.player.avatar} color=${e.player.color} size="xs" title=${e.player.name} />`)}
      ${missing.length > 14 ? html`<span class="m-map-more">+${missing.length - 14}</span>` : null}
    </div>` : null}
  </div>`;

  return html`<${TvBoard} cls="m-map-tv--reveal" side=${side}>
    <svg class="m-map-ov" viewBox=${`0 0 ${VIEW.w} ${VIEW.h}`} preserveAspectRatio="none" aria-hidden="true">
      ${step >= 1 ? html`<circle class="m-map-r0" cx=${facit.x} cy=${facit.y} r=${Math.max(6, r0 * unitsPerKm(facit))} />` : null}
      ${step >= 2 && farthest ? html`<line class="m-map-line is-worst" x1=${farthest.p.x} y1=${farthest.p.y} x2=${facit.x} y2=${facit.y} pathLength="100" />` : null}
      ${step >= 2 && nearest ? html`<line class="m-map-line is-best" x1=${nearest.p.x} y1=${nearest.p.y} x2=${facit.x} y2=${facit.y} pathLength="100" />` : null}
    </svg>
    ${step >= 3 ? cities.map((c, i) => html`<div key=${c.name} class=${cx('m-map-city', 'is-' + c.side, hiddenCities.indexOf(c.name) !== -1 && 'is-covered')} data-city=${c.name} style=${{ ...pct(project(c.lat, c.lon)), animationDelay: i * 70 + 'ms' }}>
      <span class="m-map-city-dot"></span><span class="m-map-city-name">${c.name}</span>
    </div>`) : null}
    ${answered.map((a, i) => html`<${TvPin} key=${a.e.player.pid} e=${a.e} p=${a.p} i=${i} small=${small}
      delay=${Math.round(i * stagger)} step=${step} best=${a === nearest} worst=${a === farthest} />`)}
    ${step >= 1 ? html`<div class="m-map-facit" style=${pct(facit)} ref=${facitRef}>
      <span class="m-map-facit-pulse"></span>
      <span class="m-map-facit-dot"></span>
      <${FacitLabel} place=${q.place} pins=${answered.map((a) => a.p)} defLeft=${!facitRight} defDown=${facit.y < VIEW.h * 0.12} />
    </div>` : null}
    ${step >= 2 && nearest && Math.hypot(nearest.p.x - facit.x, nearest.p.y - facit.y) > 45 ? label(nearest, 'best') : null}
    ${step >= 2 && farthest ? label(farthest, 'worst') : null}
  <//>`;
}

// ---------------------------------------------------------------------------
// Mobil efter afsløringen
// ---------------------------------------------------------------------------
function Mine({ q, value, result }) {
  const wrap = useRef(null);
  const size = useFit(wrap);
  const uid = useUid();
  const facit = toView(q.lat, q.lon);
  const mine = hasValue(value) ? toView(value.lat, value.lon) : null;
  const km = mine ? distanceKm(value.lat, value.lon, q.lat, q.lon) : null;
  const r0 = r0Of(q);
  return html`<div class="m-map-mine">
    <div class="m-map-mine-wrap" ref=${wrap}>
      <div class="m-map-box m-map-box--mine" style=${size ? { width: size.w + 'px', height: size.h + 'px' } : { visibility: 'hidden' }}>
        <${MapArt} uid=${uid} />
        <svg class="m-map-ov" viewBox=${`0 0 ${VIEW.w} ${VIEW.h}`} preserveAspectRatio="none" aria-hidden="true">
          <circle class="m-map-r0" cx=${facit.x} cy=${facit.y} r=${Math.max(8, r0 * unitsPerKm(facit))} />
          ${mine ? html`<line class="m-map-line is-mine" x1=${mine.x} y1=${mine.y} x2=${facit.x} y2=${facit.y} />` : null}
        </svg>
        <div class="m-map-facit is-mini" style=${pct(facit)}><span class="m-map-facit-dot"></span></div>
        ${mine ? html`<div class="m-map-pin is-static" style=${pct(mine)}><${PinGlyph} /></div>` : null}
      </div>
    </div>
    <div class="m-map-mine-info">
      <span class="m-map-mine-label">Facit</span>
      <span class="m-map-mine-place">${q.place}</span>
      <span class="m-map-mine-label">Din nål</span>
      <span class=${cx('m-map-mine-km', !mine && 'is-none')}>${mine ? (km < 1 ? 'Lige i plet!' : `${num(Math.round(km))} km fra`) : 'Ingen nål'}</span>
      ${mine && result && result.correct && km >= 1 ? html`<span class="m-map-mine-note">Inden for ${num(Math.max(MAP_CORRECT_KM, r0))} km tæller som rigtigt</span>` : null}
    </div>
  </div>`;
}

export default defineMechanic({
  type: 'map',
  name: 'Danmarkskortet',
  icon: '📍',
  verb: 'Sæt nålen, hvor det skete',
  seconds: 25,
  autoLock: false,
  lockLabel: 'Sæt nålen',
  revealMs: REVEAL_MS,
  Input,
  Stage,
  Reveal,
  Mine,
});
