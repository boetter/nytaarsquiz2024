// ============================================================================
// Solo i demo-tilstand: solo.html?demo=<fase> (+ start, end). Ingen lager, ingen lyd.
// Samme parametre som mobilens demo (se js/phone/demo.js): seed, type, final, offset, freeze, answered …
// ============================================================================

import { html, render, useState, useEffect } from '../vendor/preact-htm.js';
import { PhoneGame } from '../phone/game.js';
import { Notice } from '../phone/screens/notice.js';
import { buildDemo, demoActions, useSim } from '../phone/demo.js';
import { SoloStart, SoloEnd } from './screens.js';

function stats(sim, pid, st) {
  const hist = sim.engine.view().history || [];
  const mine = hist.map((h) => ({ round: h.round, final: h.final, r: h.results && h.results[pid] })).filter((x) => x.r);
  let soloRound = null;
  if (st.phase === 'scores' && st.round) {
    const rr = mine.filter((x) => !x.final && x.round === st.round.no);
    soloRound = { right: rr.filter((x) => x.r.correct).length, of: rr.length, pts: rr.reduce((a, x) => a + (x.r.pts || 0), 0) };
  }
  return { right: mine.filter((x) => x.r.correct).length, of: mine.length, soloRound };
}

function SoloDemo({ P, built }) {
  const { sim } = built;
  useSim(sim);
  const freeze = P.get('freeze') === '1';
  useEffect(() => {
    if (!freeze) sim.run();
    return () => sim.stop();
  }, []);
  const state = sim.engine.public();
  const pid = built.mePid;
  const pub = state.players.find((p) => p.pid === pid);
  const doc = sim.docs()[pid] || { in: {} };
  const me = { pid, name: pub ? pub.name : 'Mette', avatar: pub ? pub.avatar : '🥂' };
  const s = stats(sim, pid, state);
  if (state.phase === 'podium') {
    return html`<div class="ph"><main class="ph-main"><${SoloEnd} me=${me} score=${pub ? pub.score : 0} right=${s.right} of=${s.of}
      length=${P.get('length') || 'kvik'} record=${P.get('record') !== '0'} best=${4210} demo=${true} onAgain=${() => {}} /></main></div>`;
  }
  const local = { now: sim.now, status: 'ok', sent: doc.in || {}, solo: true, demo: true, soloRound: s.soloRound };
  return html`<${PhoneGame} state=${state} me=${me} actions=${built.actions} local=${local} />`;
}

// Faser, som solo ikke har (eller ikke kan nå med én spiller), kortlægges til den nærmeste gyldige solo-tilstand.
const SOLO_ALIASES = { locked: 'ask', look: 'mine', lobby: 'start', join: 'start', awards: 'end', decided: 'vote' };

function Root({ P }) {
  const demo = SOLO_ALIASES[P.get('demo')] || P.get('demo');
  const [built] = useState(() => {
    if (demo === 'start') return null;
    try {
      const p2 = new URLSearchParams(P.toString());
      p2.set('demo', demo);
      if (demo === 'end') p2.set('demo', 'podium');
      const b = buildDemo(p2, { mode: 'solo' });
      b.actions = demoActions(b.sim, () => b.mePid);
      return b;
    } catch (e) {
      return { error: e };
    }
  });
  if (demo === 'start') {
    return html`<${SoloStart} name="" avatar="" length="kvik" records=${{ kvik: { score: 6420 }, klassisk: { score: 9810 } }} onStart=${() => {}} />`;
  }
  if (built.error) return html`<${Notice} icon="🧪" title="Demoen kunne ikke spole frem" text=${String(built.error.message || built.error)} />`;
  return html`<${SoloDemo} P=${P} built=${built} />`;
}

export function startSoloDemo(host, P) {
  document.documentElement.classList.add('is-phone', 'is-solo', 'is-demo');
  render(html`<div class="so-col k-phone-root"><${Root} P=${P} /></div>`, host);
}
