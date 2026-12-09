// ============================================================================
// UDVIKLINGS-HARNESS (dev.html). Se toppen af dev.html for URL-parametre.
// ============================================================================
import { html, render, useState, useEffect, useMemo, useRef } from '../vendor/preact-htm.js';
import { MECHANICS, getMechanic } from '../mechanics/index.js';
import { PhoneAsk, PhoneMine, TvAsk, TvReveal, makeCtx, askMs, revealMsOf, NOOP_FX } from '../ui/shells.js';
import { CATEGORY_BY_ID } from '../../data/categories.js';
import { makePlayers, makeEntries, makeMine, findQuestion, questionsOfType } from './fake.js';
import { fakeValue } from '../mechanics/stub.js';
import { rngFrom } from '../lib/rng.js';
import { KitPage } from './kitpage.js';

const P = new URLSearchParams(location.search);
const VIEW = P.get('view') || '';
const TYPE = P.get('m') || 'mc';
const SEED = P.get('seed') || 'DEV#1';
const NPLAYERS = Math.max(0, Math.min(30, parseInt(P.get('players') || '8', 10) || 0));
const FREEZE = P.get('freeze') === '1';
const T_IN = P.has('t') ? parseFloat(P.get('t')) : 3;
const LEAD = P.get('lead') === '1';
const FACT = P.get('fact') || '';
const ANS = P.get('ans') || 'right';

const root = document.documentElement;

// ---------- ctx med logning og (valgfrit) rigtigt fyrværkeri ------------------
function devCtx(surface) {
  const ctx = makeCtx({
    surface,
    sfx: (name) => console.debug('[sfx]', name),
    buzz: (p) => console.debug('[buzz]', p),
  });
  if (P.get('fx') === '1') {
    const host = document.createElement('div');
    host.className = 'sky-layer is-front';
    document.body.appendChild(host);
    const fx = Object.assign({}, NOOP_FX);
    import('../fx/fireworks.js')
      .then((mod) => Object.assign(fx, mod.createSky(host)))
      .catch((e) => console.debug('[fx] ikke tilgængelig', e && e.message));
    ctx.fx = fx;
  } else {
    ctx.fx = Object.fromEntries(Object.keys(NOOP_FX).map((k) => [k, (o) => console.debug('[fx]', k, o)]));
  }
  return ctx;
}

// ---------- falsk ur ----------------------------------------------------------
function makeClock(q) {
  const T = askMs(q);
  const mount = Date.now();
  let startsAt;
  if (LEAD) startsAt = mount + 4000;
  else startsAt = mount - T_IN * 1000;
  const endsAt = startsAt + T;
  const now = FREEZE ? () => mount : () => Date.now();
  return { startsAt, endsAt, now, T };
}

function roundFor(q) {
  return { cat: q.cat, qNo: parseInt(P.get('qno') || '3', 10), qOf: parseInt(P.get('qof') || '5', 10), final: P.get('final') === '1' };
}

// "Afspil igen": tryk R (eller kald window.replay()) for at genmontere visningen.
function useReplay() {
  const [k, setK] = useState(0);
  useEffect(() => {
    window.replay = () => setK((x) => x + 1);
    const on = (e) => { if (e.key === 'r' || e.key === 'R') window.replay(); };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);
  return k;
}

// ---------- enkeltvisninger ------------------------------------------------
function PhoneView({ q }) {
  const k = useReplay();
  const clock = useMemo(() => makeClock(q), [k]);
  const ctx = useMemo(() => devCtx('phone'), []);
  const locked = P.get('locked') === '1' ? fakeValue(q.type, q, rngFrom('locked'), 1) : undefined;
  return html`<div class="k-phone-root">
    <${PhoneAsk} key=${k} q=${q} seed=${SEED} startsAt=${clock.startsAt} endsAt=${clock.endsAt} now=${clock.now}
      round=${roundFor(q)} joker=${P.get('joker') === '1'} lockedValue=${locked} ctx=${ctx}
      onLock=${(v, t) => console.debug('[onLock]', JSON.stringify(v), t)} />
  </div>`;
}

function MineView({ q }) {
  const k = useReplay();
  const ctx = useMemo(() => devCtx('phone'), []);
  const mine = useMemo(() => makeMine(q, ANS, { joker: P.get('joker') === '1' }), [q.id]);
  return html`<div class="k-phone-root">
    <${PhoneMine} key=${k} q=${q} seed=${SEED} value=${mine.value} result=${mine.result} round=${roundFor(q)} ctx=${ctx} />
  </div>`;
}

function TvAskView({ q }) {
  const k = useReplay();
  const clock = useMemo(() => makeClock(q), [k]);
  const ctx = useMemo(() => devCtx('tv'), []);
  const players = useMemo(() => makePlayers(NPLAYERS), []);
  // hver spiller "svarer" på et seedet tidspunkt; én svarer aldrig
  const when = useMemo(() => players.map((p, i) => (i === players.length - 1 ? Infinity : clock.T * (0.1 + 0.8 * rngFrom('ans' + p.pid)()))), [players, clock]);
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((x) => x + 1), 250);
    return () => clearInterval(id);
  }, []);
  const elapsed = clock.now() - clock.startsAt;
  const answered = players.filter((p, i) => elapsed >= when[i]).map((p) => p.pid);
  return html`<div class="k-stage16x9">
    <${TvAsk} key=${k} q=${q} seed=${SEED} startsAt=${clock.startsAt} endsAt=${clock.endsAt} now=${clock.now}
      round=${roundFor(q)} players=${players} answered=${answered} leader=${players[0] && players[0].pid} ctx=${ctx} />
  </div>`;
}

function TvRevealView({ q }) {
  const k = useReplay();
  const ctx = useMemo(() => devCtx('tv'), []);
  const players = useMemo(() => makePlayers(NPLAYERS), []);
  const entries = useMemo(() => makeEntries(q, players, SEED), [q.id]);
  const [show, setShow] = useState(FACT === '1');
  useEffect(() => {
    setShow(FACT === '1');
    if (FACT !== 'auto') return undefined;
    const id = setTimeout(() => setShow(true), revealMsOf(q));
    return () => clearTimeout(id);
  }, [k]);
  return html`<div class="k-stage16x9">
    <${TvReveal} key=${k} q=${q} seed=${SEED} entries=${entries} round=${roundFor(q)} showFact=${show} ctx=${ctx} />
  </div>`;
}

// ---------- oversigten -------------------------------------------------------
const SIZES = { '390x844': [390, 844], '360x640': [360, 640], '375x667': [375, 667], '844x390': [844, 390] };

function frameUrl(params) {
  const u = new URLSearchParams(params);
  return 'dev.html?' + u.toString();
}

function Overview() {
  const [type, setType] = useState(TYPE);
  const [qid, setQid] = useState(P.get('q') || '');
  const [players, setPlayers] = useState(String(NPLAYERS));
  const [size, setSize] = useState(P.get('size') || '390x844');
  const [nonce, setNonce] = useState(0);
  const list = questionsOfType(type);
  const q = findQuestion(type, qid) || list[0];

  useEffect(() => {
    const u = new URLSearchParams({ m: type, players, size });
    if (qid) u.set('q', qid);
    history.replaceState(null, '', 'dev.html?' + u.toString());
  }, [type, qid, players, size]);

  const [pw, ph] = SIZES[size];
  const base = { m: type, q: q ? q.id.replace(/^.*-lang(-?)/, (s) => s) : '', players, n: nonce };
  if (q && /-lang/.test(q.id)) base.q = 'long' + (q.id.match(/-lang-(quote|emoji)$/) ? '-' + q.id.match(/-lang-(quote|emoji)$/)[1] : '');
  else if (q) base.q = q.id;

  return html`<div class="dev">
    <header class="dev-head">
      <h1 class="dev-title"><span>Nytårsquiz 2026</span> harness</h1>
      <nav class="dev-tabs">
        ${Object.keys(MECHANICS).map((t) => {
          const m = MECHANICS[t];
          return html`<button key=${t} class=${'dev-tab' + (t === type ? ' is-on' : '') + (m.stub ? ' is-stub' : '')} onClick=${() => { setType(t); setQid(''); }}>
            <span>${m.icon}</span> ${m.name}${m.stub ? html` <small>(stub)</small>` : null}
          </button>`;
        })}
        <a class="dev-tab" href="dev.html?view=kit" target="_blank">🧰 UI-kit</a>
      </nav>
      <div class="dev-controls">
        <label>Spørgsmål <select value=${qid || (q && q.id)} onChange=${(e) => setQid(e.target.value)}>
          ${list.map((x) => html`<option value=${/-lang/.test(x.id) ? 'long' + (x.id.match(/-lang-(quote|emoji)$/) ? '-' + x.id.match(/-lang-(quote|emoji)$/)[1] : '') : x.id}>
            ${/-lang/.test(x.id) ? 'LANG (grænser) ' + (x.id.match(/-lang-(quote|emoji)$/) ? x.id.match(/-lang-(quote|emoji)$/)[1] : '') : x.id + ' · ' + (CATEGORY_BY_ID[x.cat] || {}).name + ' · ' + x.q.slice(0, 50)}
          </option>`)}
        </select></label>
        <label>Spillere <select value=${players} onChange=${(e) => setPlayers(e.target.value)}>
          ${['0', '1', '2', '5', '8', '12', '16', '24', '30'].map((n) => html`<option value=${n}>${n}</option>`)}
        </select></label>
        <label>Mobil <select value=${size} onChange=${(e) => setSize(e.target.value)}>
          ${Object.keys(SIZES).map((s) => html`<option value=${s}>${s.replace('x', ' × ')}</option>`)}
        </select></label>
        <button class="dev-btn" onClick=${() => setNonce((x) => x + 1)}>↻ Afspil alle igen</button>
      </div>
    </header>
    <section class="dev-row">
      ${[
        ['Gør dig klar → spørgsmål', { view: 'phone', lead: '1' }],
        ['Under spørgsmålet', { view: 'phone', t: '4' }],
        ['Låst', { view: 'phone', t: '6', locked: '1' }],
        ['Mit resultat · rigtigt', { view: 'mine', ans: 'right' }],
        ['Mit resultat · forkert', { view: 'mine', ans: 'wrong' }],
      ].map(([label, extra]) => html`<figure class="dev-fig">
        <figcaption>${label} <a href=${frameUrl(Object.assign({}, base, extra))} target="_blank">↗</a></figcaption>
        <div class="dev-phone" style=${{ width: pw + 'px', height: ph + 'px' }}>
          <iframe src=${frameUrl(Object.assign({}, base, extra))} width=${pw} height=${ph} title=${label}></iframe>
        </div>
      </figure>`)}
    </section>
    <section class="dev-row">
      ${[
        ['TV · splash + 3-2-1', { view: 'tv-ask', lead: '1' }],
        ['TV · spørgsmål', { view: 'tv-ask', t: '2' }],
        ['TV · afsløring (+ fakta efter revealMs)', { view: 'tv-reveal', fact: 'auto' }],
      ].map(([label, extra]) => html`<figure class="dev-fig">
        <figcaption>${label} <a href=${frameUrl(Object.assign({}, base, extra))} target="_blank">↗</a></figcaption>
        <div class="dev-tv"><iframe src=${frameUrl(Object.assign({}, base, extra))} width="1920" height="1080" title=${label}></iframe></div>
      </figure>`)}
    </section>
  </div>`;
}

// ---------- start -------------------------------------------------------------
function main() {
  const host = document.getElementById('app');
  if (VIEW === 'kit') {
    root.classList.add('is-tv', 'dev-scroll');
    render(html`<${KitPage} />`, host);
    return;
  }
  if (!VIEW) {
    root.classList.add('dev-overview');
    render(html`<${Overview} />`, host);
    return;
  }
  let q;
  try {
    getMechanic(TYPE);
    q = findQuestion(TYPE, P.get('q'));
  } catch (e) {
    q = null;
  }
  if (!q) {
    host.textContent = `Ingen spørgsmål af typen "${TYPE}".`;
    return;
  }
  if (VIEW === 'phone' || VIEW === 'mine') {
    root.classList.add('is-phone');
    render(VIEW === 'phone' ? html`<${PhoneView} q=${q} />` : html`<${MineView} q=${q} />`, host);
  } else if (VIEW === 'tv-ask' || VIEW === 'tv-reveal') {
    root.classList.add('is-tv');
    render(VIEW === 'tv-ask' ? html`<${TvAskView} q=${q} />` : html`<${TvRevealView} q=${q} />`, host);
  } else {
    host.textContent = `Ukendt view "${VIEW}".`;
  }
}

main();
