// ============================================================================
// DEMO-TILSTAND (FLOW.md §12): tv.html?demo=<fase>&players=8&type=<svarform>&offset=<ms>
//                                  &freeze=1&seed=…&final=1&length=kvik&auto=0|1
// Den rigtige motor med falske spillere (dev/sim.js) — intet netværk, intet localStorage,
// ingen Wake Lock. Uden freeze kører spillet videre i realtid fra den spolede scene.
// ============================================================================

import { createSim } from '../dev/sim.js';
import { MECHANICS } from '../mechanics/index.js';
import { QUESTIONS, BANK_ID } from '../game/bank.js';
import { CATEGORIES } from '../../data/categories.js';
import { PHASE } from '../game/protocol.js';
import { createBase, urlsFor } from './runtime.js';

const PHASES = Object.keys(PHASE).map((k) => PHASE[k]);

/** Læs demo-parametrene. */
export function demoParams(P) {
  const phase = P.get('demo') || 'lobby';
  const n = P.has('players') ? parseInt(P.get('players'), 10) : 8;
  const fin = P.get('final');
  return {
    phase: PHASES.indexOf(phase) !== -1 ? phase : 'lobby',
    players: Math.max(0, Math.min(30, Number.isFinite(n) ? n : 8)),
    seed: P.get('seed') || 'DEMO',
    type: P.get('type') || undefined,
    offset: P.has('offset') ? Number(P.get('offset')) : undefined,
    freeze: P.get('freeze') === '1',
    final: fin === '1' ? true : fin === '0' ? false : undefined,
    length: P.get('length') || 'kvik',
    auto: P.get('auto') !== '0',
    speed: P.has('speed') ? Math.max(0.1, Number(P.get('speed')) || 1) : 1,
  };
}

/**
 * @param {URLSearchParams} P
 * @returns {{ rt: Object, error: string|null }}
 */
export function createDemoRuntime(P) {
  const d = demoParams(P);
  const make = () => createSim({
    players: d.players,
    seed: d.seed,
    mode: 'fest',
    length: d.length,
    code: 'DEMO',
    hostKey: 'demo',
    auto: d.auto,
    fx: true,
    mechanics: MECHANICS,
    questions: QUESTIONS,
    categories: CATEGORIES,
    bankId: BANK_ID,
  });
  const target = { phase: d.phase };
  if (d.type && (d.phase === 'ask' || d.phase === 'reveal')) target.type = d.type;
  if (d.final !== undefined && (d.phase === 'ask' || d.phase === 'reveal' || d.phase === 'wager')) target.final = d.final;
  if (d.offset !== undefined && Number.isFinite(d.offset)) target.offset = d.offset;
  let sim = make();
  let error = null;
  // Slutter fasen (eller trinnet) før offset — fx fordi alle botterne allerede har stemt —
  // så spol til det seneste tidspunkt, fasen faktisk varer (samme seed = samme spil).
  for (let tries = 0; ; tries += 1) {
    try {
      sim.advanceTo(target);
      error = null;
      break;
    } catch (e) {
      error = (e && e.message) || String(e);
      const ended = /sluttede/.test(error);
      if (!ended || tries >= 12 || !(target.offset > 200)) break;
      target.offset = Math.floor(target.offset * 0.8);
      sim = make();
    }
  }
  d.reached = target.offset;
  sim.engine.drain(); // alt, der skete under spolingen, er fortid
  const urls = urlsFor('DEMO', 'demo');
  const rt = createBase({ kind: 'demo', engine: sim.engine, now: sim.now, code: 'DEMO', hostKey: 'demo', online: true, ...urls });
  rt.demo = d;
  rt.sim = sim;
  rt.start = () => {
    if (!d.freeze) sim.run({ speed: d.speed });
    rt.startLoop(() => {});
  };
  rt.stop = () => {
    sim.stop();
    rt.stopLoop();
  };
  rt.finish = () => {
    rt.stop();
    location.href = './';
  };
  rt.newRoom = () => location.reload();
  rt.takeBack = () => location.reload();
  return { rt, error };
}
