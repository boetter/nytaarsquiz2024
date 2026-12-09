// Prøveside for fyrværkeri, konfetti og lyd (dev-fx.html).
// URL-parametre: ?demo=rocket|show1|show2|show3|confetti|confetti3|rain|emoji|<form> (se SHAPES)
//                ?panel=0 skjuler panelet · ?adaptive=0 fast fuld kvalitet · ?light=0.5 lyslagets opløsning · ?step=60 fast tidsskridt
//                ?seed=42 fast tilfældighed (sammenlignelige skærmbilleder) · ?next=1 udviklingskopien fireworks.next.js.
import { sound, SOUND_NAMES } from '../fx/sound.js';

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
if (params.get('panel') === '0') document.body.classList.add('hide-panel');

// Seedet Math.random (mulberry32), så to kørsler med samme frø giver samme fyrværkeri.
if (params.get('seed')) {
  let a = (+params.get('seed') || 1) >>> 0;
  Math.random = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const modUrl = params.get('next') === '1' ? '../fx/fireworks.next.js' : '../fx/fireworks.js';
import(modUrl).then(start);

function start({ createSky, CONFETTI_COLORS, GOLD, SHAPES }) {

const skyOpts = {};
if (params.get('light')) skyOpts.lightScale = +params.get('light');   // fast opløsning på lyslaget (0.3–1)
if (params.get('adaptive') === '0') skyOpts.adaptive = false;        // slå adaptiv kvalitet fra (skærmbilleder)
if (params.get('step')) skyOpts.fixedStep = 1 / +params.get('step'); // fast tidsskridt, fx ?step=60 (slowmotion på langsom maskine)
const sky = createSky($('#sky'), skyOpts);
window.__sky = sky;
window.__sound = sound;
window.__fxShapes = SHAPES.slice();

// Himlens lydkrog → lydmotoren (med lidt variation, så salver ikke lyder ens)
sky.onSound = (name, o) => {
  const size = (o && o.size) || 1;
  if (name === 'launch') sound.play('launch', { volume: 0.5, pitch: 0.9 + Math.random() * 0.25, delay: o.delay || 0 });
  else if (name === 'boom') sound.play('boom', { volume: Math.min(1, 0.5 + size * 0.3), pitch: 1.15 - size * 0.15 });
  else if (name === 'crackle') sound.play('crackle', { volume: 0.6 });
};

const rndColor = () => CONFETTI_COLORS[(Math.random() * CONFETTI_COLORS.length) | 0];
const EMOJI = ['🥂', '🎉', '🍾', '🎆', '😂', '❤️', '👏', '🔥'];

const actions = {
  rocket: () => sky.rocket({ x: 0.3 + Math.random() * 0.4, y: 0.3, color: rndColor(), size: 1.1, label: $('#name').value }),
  salvo: () => {
    for (let i = 0; i < 5; i++) sky.rocket({ x: 0.15 + i * 0.175, y: 0.2 + Math.random() * 0.15, color: [rndColor(), rndColor()], size: 0.9 + Math.random() * 0.4 });
  },
  confetti: () => sky.confetti({ x: 0.5, y: 0.45, count: 160, power: 1.1 }),
  confetti3: () => {
    sky.confetti({ x: 0.2, y: 0.5, count: 160 });
    sky.confetti({ x: 0.5, y: 0.4, count: 160 });
    sky.confetti({ x: 0.8, y: 0.5, count: 160 });
  },
  rain: () => sky.rain({ ms: 5000 }),
  emoji: () => {
    for (let i = 0; i < 6; i++) setTimeout(() => sky.emoji({ x: 0.15 + Math.random() * 0.7, emoji: EMOJI[(Math.random() * EMOJI.length) | 0], size: 0.8 + Math.random() * 0.5 }), i * 160);
  },
  clear: () => { sky.clear(); setShow(0); },
};

function burst(shape) {
  const color = shape === 'willow' || shape === 'kamuro' ? [GOLD] : shape === 'strobe' ? ['#FFF6E0']
    : shape === 'double' ? [rndColor(), '#FFE08F'] : [rndColor()];
  sky.burst({ x: 0.5, y: 0.38, color, size: +$('#size').value || 1.2, shape });
}

function setShow(n) {
  sky.show(n);
  document.querySelectorAll('[data-show]').forEach((b) => b.classList.toggle('on', +b.dataset.show === n));
}

// Første gestus låser lyden op.
const unlock = () => sound.unlock();
window.addEventListener('pointerdown', unlock, { capture: true });
window.addEventListener('keydown', unlock, { capture: true });

document.querySelectorAll('[data-fx]').forEach((b) => b.addEventListener('click', () => actions[b.dataset.fx]()));
const SHAPE_NAMES = { peony: 'Peony', ring: 'Ring', willow: 'Pil', crackle: 'Knitter', palm: 'Palme', double: 'Dobbeltring',
  chrys: 'Krysantemum', kamuro: 'Kamuro', strobe: 'Strobe' };
for (const shape of SHAPES) {
  const b = document.createElement('button');
  b.textContent = SHAPE_NAMES[shape] || shape;
  b.addEventListener('click', () => burst(shape));
  $('#bursts').appendChild(b);
}
$('#size').addEventListener('input', () => { $('#szv').textContent = String($('#size').value).replace('.', ','); });
document.querySelectorAll('[data-show]').forEach((b) => b.addEventListener('click', () => setShow(+b.dataset.show)));

// Klik på himlen: raket derop
$('#hit').addEventListener('pointerdown', (e) => {
  sky.rocket({ x: e.clientX / innerWidth, y: e.clientY / innerHeight, color: [rndColor(), rndColor()], size: 1 });
});

// Lydbræt
const board = $('#sounds');
for (const name of SOUND_NAMES) {
  const b = document.createElement('button');
  b.textContent = name;
  b.addEventListener('click', () => { sound.unlock(); sound.play(name); });
  board.appendChild(b);
}
const muteBtn = $('#mute');
const paintMute = () => { muteBtn.textContent = sound.muted ? 'Lyd: fra' : 'Lyd: til'; muteBtn.classList.toggle('on', !sound.muted); };
muteBtn.addEventListener('click', () => { sound.setMuted(!sound.muted); paintMute(); });
paintMute();
const vol = $('#vol');
vol.value = String(sound.volume);
vol.addEventListener('input', () => sound.setVolume(+vol.value));

// Lille statuslinje
setInterval(() => {
  const s = sky.stats();
  $('#stats').textContent = `lys ${s.light} · papir ${s.paper} · kvalitet ${s.quality} · frame ${s.frameMs} ms · arbejde ${s.workMs} ms · ${s.running ? 'kører' : 'hviler'}`;
}, 500);

// Automatiske demoer til skærmbilleder
const demo = params.get('demo');
if (demo) {
  const m = /^show([0-3])$/.exec(demo);
  if (m) setShow(+m[1]);
  else if (demo === 'rocket') sky.rocket({ x: 0.5, y: 0.32, color: '#FF6FCF', size: 1.2, label: $('#name').value });
  else if (SHAPES.includes(demo)) burst(demo);
  else if (actions[demo]) actions[demo]();
}
window.__fxReady = true;
}
