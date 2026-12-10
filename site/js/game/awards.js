// ============================================================================
// ÅRETS PRISER — uddeles efter finalen (FLOW.md §8). Ren logik.
//
// Op til 4 priser (3 ved 3–4 spillere), kun når der er mindst 3 spillere.
// Hver spiller får højst én pris, og vinderen af quizzen får helst ingen
// (podiet er deres). De priser med den TYDELIGSTE vinder vælges: "tydelighed" er
// afstanden fra nr. 1 til nr. 2 i prisens måltal (0 = dødt løb, 1 = suveræn).
//
// Inddata (motoren bygger det):
//   players   [{ pid, name, score, rank, fx }]  slutstillingen, sorteret (fx = antal raketter/skåle)
//   history   [{ id, type, final, round, results: { pid: { value, acc, correct, t, pts, joker, rank } } }]
//             i den rækkefølge, spørgsmålene blev stillet
//   wagers    { pid: indsats } i finalen
//   getQ      id → spørgsmål (til kort/skyder-facit)
// ============================================================================

import { num, seconds, plural, withUnit } from '../lib/format.js';
import { distanceKm, MAP_R1 } from './judge.js';

export const MIN_PLAYERS_FOR_AWARDS = 3;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Hvor mange priser ved n spillere. */
export function awardCount(n) {
  if (n < MIN_PLAYERS_FOR_AWARDS) return 0;
  return n <= 4 ? 3 : 4;
}

function avg(list) {
  if (!list.length) return null;
  let s = 0;
  list.forEach((x) => {
    s += x;
  });
  return s / list.length;
}

/** Almindelige spørgsmål (ikke finalen). */
function regular(history) {
  return (history || []).filter((h) => h && !h.final && h.results);
}

function eachResult(history, fn) {
  regular(history).forEach((h) => {
    for (const pid in h.results) fn(pid, h.results[pid], h);
  });
}

/**
 * Prisdefinitionerne. `rank(ctx)` giver en liste [{ pid, v, …ekstra }] med den bedste først
 * (kun spillere, der kvalificerer sig). `text(entry, ctx)` giver begrundelsen.
 * `higher` = højere v er bedre (bruges til at måle tydeligheden).
 */
export const AWARD_DEFS = [
  {
    id: 'lynet',
    emoji: '⚡',
    title: 'Årets hurtigste finger',
    higher: false,
    rank(ctx) {
      const per = {};
      eachResult(ctx.history, (pid, r) => {
        if (r.correct && isNum(r.t)) (per[pid] = per[pid] || []).push(r.t);
      });
      return Object.keys(per)
        .filter((pid) => per[pid].length >= 2)
        .map((pid) => ({ pid, v: avg(per[pid]), n: per[pid].length }))
        .sort((a, b) => a.v - b.v);
    },
    text: (e) => `Svarede rigtigt på i snit ${seconds(e.v)} Tænke først? Overvurderet.`,
  },
  {
    id: 'grundig',
    emoji: '🐌',
    title: 'Årets grundigste',
    higher: true,
    rank(ctx) {
      const per = {};
      eachResult(ctx.history, (pid, r) => {
        if (r.value !== null && r.value !== undefined && isNum(r.t)) (per[pid] = per[pid] || []).push(r.t);
      });
      return Object.keys(per)
        .filter((pid) => per[pid].length >= 3)
        .map((pid) => ({ pid, v: avg(per[pid]) }))
        .sort((a, b) => b.v - a.v);
    },
    text: (e) => `Tænkte sig om i ${seconds(e.v)} i snit. Kvalitet tager tid.`,
  },
  {
    id: 'stime',
    emoji: '🔥',
    title: 'Årets stime',
    higher: true,
    rank(ctx) {
      const best = {};
      const cur = {};
      regular(ctx.history).forEach((h) => {
        ctx.pids.forEach((pid) => {
          const r = h.results[pid];
          cur[pid] = r && r.correct ? (cur[pid] || 0) + 1 : 0;
          if (cur[pid] > (best[pid] || 0)) best[pid] = cur[pid];
        });
      });
      return Object.keys(best)
        .filter((pid) => best[pid] >= 3)
        .map((pid) => ({ pid, v: best[pid] }))
        .sort((a, b) => b.v - a.v);
    },
    text: (e) => `${num(e.v)} rigtige i træk. Det var nærmest uhyggeligt.`,
  },
  {
    id: 'vildfarelse',
    emoji: '🙈',
    title: 'Årets vildfarelse',
    higher: true,
    rank(ctx) {
      const worst = {};
      eachResult(ctx.history, (pid, r, h) => {
        if (r.value === null || r.value === undefined) return;
        const q = ctx.getQ(h.id);
        if (!q) return;
        let bad = 0;
        let extra = null;
        if (q.type === 'map' && r.value && isNum(r.value.lat) && isNum(r.value.lon) && isNum(q.lat) && isNum(q.lon)) {
          const km = distanceKm(r.value.lat, r.value.lon, q.lat, q.lon);
          bad = km / (isNum(q.r1) ? q.r1 : MAP_R1);
          extra = { kind: 'map', km, place: q.place };
        } else if (q.type === 'slider' && isNum(r.value) && isNum(q.answer) && isNum(q.tol) && q.tol > 0) {
          bad = Math.abs(r.value - q.answer) / q.tol;
          extra = { kind: 'slider', guess: r.value, answer: q.answer, unit: q.unit };
        }
        if (extra && bad >= 1 && (!worst[pid] || bad > worst[pid].v)) worst[pid] = Object.assign({ pid, v: bad }, extra);
      });
      return Object.keys(worst)
        .map((pid) => worst[pid])
        .sort((a, b) => b.v - a.v);
    },
    text(e) {
      if (e.kind === 'map') return `Satte nålen ${num(Math.round(e.km))} km fra ${e.place}. Danmark er større, end man tror.`;
      return `Gættede på ${withUnit(e.guess, e.unit)} – facit var ${withUnit(e.answer, e.unit)}. Modigt.`;
    },
  },
  {
    id: 'gambler',
    emoji: '🎲',
    title: 'Årets gambler',
    higher: true,
    rank(ctx) {
      const w = ctx.wagers || {};
      return Object.keys(w)
        .filter((pid) => ctx.pids.indexOf(pid) !== -1 && isNum(w[pid]) && w[pid] >= 100)
        .map((pid) => ({ pid, v: w[pid], won: !!(ctx.finalResults[pid] && ctx.finalResults[pid].correct) }))
        .sort((a, b) => b.v - a.v);
    },
    text: (e) =>
      e.won
        ? `Satsede ${num(e.v)} point i finalen – og vandt dem hjem.`
        : `Satsede ${num(e.v)} point i finalen – og tabte dem med et smil.`,
  },
  {
    id: 'comeback',
    emoji: '🚀',
    title: 'Årets comeback',
    higher: true,
    rank(ctx) {
      const worst = {};
      const hs = regular(ctx.history);
      // Første spørgsmål tæller ikke: der er alle "sidst" på lige fod.
      hs.slice(1).forEach((h) => {
        for (const pid in h.results) {
          const r = h.results[pid];
          if (isNum(r.rank) && (!worst[pid] || r.rank > worst[pid])) worst[pid] = r.rank;
        }
      });
      return ctx.players
        .filter((p) => worst[p.pid] && worst[p.pid] - p.rank >= 2)
        .map((p) => ({ pid: p.pid, v: worst[p.pid] - p.rank, from: worst[p.pid], to: p.rank }))
        .sort((a, b) => b.v - a.v);
    },
    text: (e) => `Fra ${num(e.from)}.-pladsen til ${num(e.to)}.-pladsen. Aldrig sig aldrig.`,
  },
  {
    id: 'joker',
    emoji: '🃏',
    title: 'Årets joker',
    higher: true,
    rank(ctx) {
      const sum = {};
      eachResult(ctx.history, (pid, r) => {
        if (r.joker && isNum(r.pts)) sum[pid] = (sum[pid] || 0) + r.pts;
      });
      return Object.keys(sum)
        .filter((pid) => sum[pid] > 0)
        .map((pid) => ({ pid, v: sum[pid] }))
        .sort((a, b) => b.v - a.v);
    },
    text: (e) => `Hentede ${plural(e.v, 'point', 'point')} i sin joker-runde. Timing er alt.`,
  },
  {
    id: 'stifinder',
    emoji: '🧭',
    title: 'Årets stifinder',
    higher: false,
    rank(ctx) {
      const per = {};
      eachResult(ctx.history, (pid, r, h) => {
        const q = ctx.getQ(h.id);
        if (!q || q.type !== 'map' || !r.value || !isNum(r.value.lat) || !isNum(r.value.lon)) return;
        (per[pid] = per[pid] || []).push(distanceKm(r.value.lat, r.value.lon, q.lat, q.lon));
      });
      return Object.keys(per)
        .map((pid) => ({ pid, v: avg(per[pid]), n: per[pid].length }))
        .sort((a, b) => a.v - b.v);
    },
    text: (e) =>
      e.v < 1
        ? 'Satte nålen lige i plet på Danmarkskortet. Har vedkommende GPS i fingeren?'
        : `Ramte i snit ${num(Math.round(e.v))} km fra målet på Danmarkskortet. Hvem behøver GPS?`,
  },
  {
    id: 'fyrvaerker',
    emoji: '🎆',
    title: 'Årets fyrværker',
    higher: true,
    rank(ctx) {
      return ctx.players
        .filter((p) => isNum(p.fx) && p.fx >= 5)
        .map((p) => ({ pid: p.pid, v: p.fx }))
        .sort((a, b) => b.v - a.v);
    },
    text: (e) => `Sendte ${num(e.v)} raketter og skåle op på skærmen. Nytårsaften er en livsstil.`,
  },
];

/** Tydelighed 0..1: hvor klart slår nr. 1 nr. 2? (Ingen nr. 2 → 0,6.) */
export function clarity(best, second, higher) {
  if (!best) return -1;
  if (!second) return 0.6;
  const a = best.v;
  const b = second.v;
  if (a === b) return 0;
  if (higher) return a > 0 ? Math.max(0, Math.min(1, (a - b) / a)) : 0;
  return b > 0 ? Math.max(0, Math.min(1, (b - a) / b)) : 0;
}

/**
 * Find årets priser.
 * @param {{players: {pid:string,name?:string,score:number,rank:number,fx?:number}[], history: Object[],
 *          wagers?: Object<string,number>, finalResults?: Object<string,{correct:boolean}>,
 *          getQ?: (id:string)=>Object|null, max?: number}} input
 * @returns {import('./protocol.js').Award[]}
 */
export function computeAwards(input) {
  const players = (input && input.players) || [];
  const want = Math.min(input && isNum(input.max) ? input.max : 4, awardCount(players.length));
  if (want <= 0) return [];
  const ctx = {
    players,
    pids: players.map((p) => p.pid),
    history: input.history || [],
    wagers: input.wagers || {},
    finalResults: input.finalResults || {},
    getQ: typeof input.getQ === 'function' ? input.getQ : () => null,
  };
  const winner = players.length ? players[0].pid : null;
  const known = new Set(ctx.pids);
  const ranked = AWARD_DEFS.map((def) => {
    let list = [];
    try {
      list = def.rank(ctx).filter((e) => known.has(e.pid));
    } catch (e) {
      list = [];
    }
    return { def, list };
  });

  const taken = new Set();
  const given = [];
  for (const avoidWinner of [true, false]) {
    while (given.length < want) {
      let best = null;
      ranked.forEach((r, order) => {
        if (given.some((g) => g.r === r)) return;
        const field = r.list.filter((e) => !(avoidWinner && e.pid === winner));
        const ok = field.filter((e) => !taken.has(e.pid));
        if (!ok.length) return;
        // Tydeligheden måles mod den næstbedste i HELE feltet. Er den bedste allerede
        // belønnet, er kandidaten kun en "arving" og tæller halvt.
        const at = field.indexOf(ok[0]);
        let score = clarity(ok[0], field[at + 1], r.def.higher);
        if (at > 0) score *= 0.5;
        // Lidt forspring til priser højt på listen, så lige tydelige priser vælges stabilt.
        score -= order * 0.001;
        if (!best || score > best.score) best = { r, entry: ok[0], score, order };
      });
      if (!best) break;
      taken.add(best.entry.pid);
      given.push(best);
    }
  }
  given.sort((a, b) => a.order - b.order);
  return given.map((g) => ({
    id: g.r.def.id,
    emoji: g.r.def.emoji,
    title: g.r.def.title,
    pid: g.entry.pid,
    text: g.r.def.text(g.entry, ctx),
  }));
}
