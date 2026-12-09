// Forsiden: forbedringer oven på den statiske HTML (der virker uden JavaScript).
//  - uret mod midnat · kodefeltet til "Vær med" · tal, svarformer og kategorier fra data · fyrværkeri

import { midnightText, handAngles } from './countdown.js';
import { cleanCode, joinUrl, CODE_LENGTH } from './code.js';

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------------------
// Uret mod midnat (opdateres hvert minut, på minuttets skift)
// ---------------------------------------------------------------------------
let sky = null;
let lastMode = '';

function initClock() {
  const box = $('ln-midnight');
  const label = $('ln-midnight-text');
  const hourHand = $('ln-dial-h');
  const minHand = $('ln-dial-m');
  if (!box || !label) return;
  let timer = 0;

  const tick = () => {
    const now = new Date();
    const { text, mode } = midnightText(now);
    label.textContent = text;
    box.dataset.mode = mode;
    const a = handAngles(now);
    if (hourHand) hourHand.setAttribute('transform', `rotate(${a.hour.toFixed(1)})`);
    if (minHand) minHand.setAttribute('transform', `rotate(${a.minute.toFixed(1)})`);
    if (mode !== lastMode) {
      lastMode = mode;
      if (sky) sky.show(skyLevel());
    }
    clearTimeout(timer);
    timer = setTimeout(tick, 60000 - (now.getSeconds() * 1000 + now.getMilliseconds()) + 50);
  };
  box.hidden = false;
  tick();
  // Efter dvale/skjult fane kan timeren være sent på den.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
}

/** Lidt mere fyrværkeri nytårsaften og nytårsdag. */
function skyLevel() {
  return lastMode === 'days' || !lastMode ? 1 : 2;
}

// ---------------------------------------------------------------------------
// "Vær med": kodefeltet
// ---------------------------------------------------------------------------
function initJoin() {
  const form = $('ln-join');
  const input = $('ln-code');
  const box = $('ln-code-box');
  const hint = $('ln-join-hint');
  if (!form || !input || !box || !hint) return;
  const tiles = Array.prototype.slice.call(box.querySelectorAll('.ln-tile'));
  const baseHint = hint.textContent;
  let hintTimer = 0;

  box.classList.add('is-tiles');
  input.removeAttribute('placeholder');

  const say = (text, tone) => {
    hint.textContent = text;
    hint.classList.toggle('is-warn', tone === 'warn');
    clearTimeout(hintTimer);
    if (tone === 'warn') hintTimer = setTimeout(() => say(baseHint), 3200);
  };

  const shake = () => {
    box.classList.remove('is-shake');
    void box.offsetWidth;
    box.classList.add('is-shake');
  };

  const paint = () => {
    const v = input.value;
    const focused = document.activeElement === input;
    tiles.forEach((t, i) => {
      const ch = v.charAt(i);
      if (t.textContent !== ch) {
        t.textContent = ch;
        t.classList.toggle('is-filled', !!ch);
      }
      t.classList.toggle('is-active', focused && i === Math.min(v.length, CODE_LENGTH - 1) && v.length < CODE_LENGTH);
    });
    box.classList.toggle('is-full', v.length === CODE_LENGTH);
  };

  const sanitize = () => {
    const before = input.value;
    const { code, dropped } = cleanCode(before);
    if (code !== before) {
      input.value = code;
      try { input.setSelectionRange(code.length, code.length); } catch (e) { /* ældre browsere */ }
    }
    if (dropped) {
      shake();
      say('Kun konsonanter – koden har ingen vokaler og ingen tal.', 'warn');
    } else if (code.length === CODE_LENGTH) {
      say('Klar! Tryk på »Jeg er med«.');
    } else if (!hint.classList.contains('is-warn')) {
      say(baseHint);
    }
    paint();
  };

  input.addEventListener('input', sanitize);
  input.addEventListener('focus', paint);
  input.addEventListener('blur', paint);
  // Hold markøren for enden, så felterne altid fyldes fra venstre.
  input.addEventListener('click', () => {
    const n = input.value.length;
    try { input.setSelectionRange(n, n); } catch (e) { /* ældre browsere */ }
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const { code } = cleanCode(input.value);
    if (code.length > 0 && code.length < CODE_LENGTH) {
      shake();
      const left = CODE_LENGTH - code.length;
      say(`Koden har fire bogstaver – der mangler ${left === 1 ? 'ét' : left}.`, 'warn');
      input.focus();
      return;
    }
    location.href = joinUrl(code);
  });

  // Kommer man tilbage (bfcache), skal felterne vise det, feltet indeholder.
  window.addEventListener('pageshow', sanitize);
  sanitize();
  say(baseHint);
}

// ---------------------------------------------------------------------------
// Tal, svarformer og kategorier fra data
// ---------------------------------------------------------------------------
const WORDS = ['Nul', 'Én', 'To', 'Tre', 'Fire', 'Fem', 'Seks', 'Syv', 'Otte', 'Ni', 'Ti', 'Elleve', 'Tolv'];
const word = (n) => WORDS[n] || String(n);

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

async function initData() {
  const [{ CATEGORIES }, { MECHANICS }, { QUESTIONS }, { num }] = await Promise.all([
    import('../../data/categories.js'),
    import('../mechanics/index.js'),
    import('../game/bank.js'),
    import('../lib/format.js'),
  ]);
  const mechs = Object.keys(MECHANICS).map((k) => MECHANICS[k]);

  const facts = $('ln-facts');
  if (facts) {
    // Hårde mellemrum: tallet og ordet skilles aldrig ad ved linjeskift.
    facts.textContent = `${num(QUESTIONS.length)}\u00a0spørgsmål, ${CATEGORIES.length}\u00a0kategorier, ${mechs.length}\u00a0måder at svare\u00a0på`;
  }

  const mechList = $('ln-mech-list');
  if (mechList && mechs.length) {
    mechs.forEach((m, i) => {
      const li = el('li', 'ln-mech');
      li.style.setProperty('--i', String(i));
      const t = el('span', 'k-ticket ln-ticket');
      t.appendChild(el('span', 'k-ticket-icon', m.icon)).setAttribute('aria-hidden', 'true');
      t.appendChild(el('span', 'k-ticket-name', m.name));
      li.appendChild(el('span', 'ln-tk')).appendChild(t);
      li.appendChild(el('span', 'ln-mech-verb', m.verb));
      mechList.appendChild(li);
    });
    $('ln-mechs-h').textContent = `${word(mechs.length)} måder at svare på`;
    $('ln-mechs').hidden = false;
  }

  const catList = $('ln-cat-list');
  if (catList && CATEGORIES.length) {
    CATEGORIES.forEach((c, i) => {
      const li = el('li', 'ln-cat');
      li.style.setProperty('--i', String(i));
      const b = el('span', 'k-catbadge k-catbadge--lg');
      b.style.setProperty('--bc', 'var(--c-' + c.color + ')');
      b.appendChild(el('span', 'k-catbadge-emoji', c.emoji)).setAttribute('aria-hidden', 'true');
      b.appendChild(el('span', 'k-catbadge-name', c.name));
      li.appendChild(b);
      li.appendChild(el('span', 'ln-cat-tag', c.tagline));
      catList.appendChild(li);
    });
    $('ln-cats-h').textContent = `${word(CATEGORIES.length)} kategorier`;
    $('ln-cats').hidden = false;
  }
}

// ---------------------------------------------------------------------------
// Fyrværkeriet (createSky respekterer selv prefers-reduced-motion og skjulte faner)
// ---------------------------------------------------------------------------
async function initSky() {
  const host = $('ln-sky');
  if (!host) return;
  const { createSky } = await import('../fx/fireworks.js');
  sky = createSky(host);
  sky.show(skyLevel());
}

initClock();
initJoin();
initData().catch(() => { /* uden data står den statiske tekst: "på den sjove måde" */ });
initSky().catch(() => { /* uden fyrværkeri er der stadig stjerner */ });
