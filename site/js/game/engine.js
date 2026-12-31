// ============================================================================
// VÆRT-MOTOREN — spillets hjerte (FLOW.md §2–§7).
//
// En ren tilstandsmaskine: ingen DOM, ingen netværk, ingen localStorage, intet
// direkte Date.now()/Math.random() (tid og tilfældighed kommer ind som `now` og
// `random`). Kører på storskærmen, i solo på mobilen og i Node (tests, bots).
//
//   const engine = createEngine({ mechanics, questions, categories, bankId, now, random,
//                                 mode, code, hostKey, used, restore });
//   engine.sync(docs, { gone, polledAt })  engine.tick()  engine.command(cmd, arg)
//   engine.public()  engine.subscribe(fn)  engine.drain()  engine.view()
//   engine.snapshot()  engine.usedIds()
//
// VALG, HVOR SPECIFIKATIONEN VAR ÅBEN (eller hvor jeg valgte det fornuftige):
//  1. `until` i `ask` = endsAt + GRACE (dér lukker spørgsmålet tidligst), men = endsAt i solo,
//     uden spillere og når alle har svaret (så lukkes der præcis ved endsAt — alle svar er inde).
//  2. "Alle har svaret/stemt/satset" kræver mindst én ikke-fraværende spiller. Er ALLE fraværende
//     (fx alle mobiler sover), kører uret ud som normalt i stedet for at haste videre.
//  3. Når alle har svaret, afkortes endsAt til max(now, startsAt) + 600 (aldrig før uret er startet).
//  4. Svar tages imod, så længe fasen er `ask` med samme `step` (også i lukke-vinduet efter
//     endsAt), dvs. indtil lukkereglen har lukket. Svar efter lukning ignoreres. `t` klemmes til
//     0 … T (T = den oprindelige svartid, også hvis endsAt er afkortet). Et svar med value null
//     tæller ikke som svar; værdier i forkert format gemmes renset (eller som null, men tæller så
//     som "svaret" — spilleren har trykket "Lås").
//  5. Solo: afstemning og indsats venter på spilleren (`until = null`, ingen nedtælling — solo er
//     i eget tempo), resultatet af afstemningen vises 1,5 s, `scores` vises 4 s og går så selv
//     videre (uanset `auto`). Optakten er 1500 ms. Ingen priser. `ctl` ignoreres (ingen hostKey).
//  6. `awards`: `until` = hvornår SIDSTE pris er vist færdig (fasens slutning). `awardNo` tæller
//     op hvert AWARD_EACH. Med auto fra: `next` afslører næste pris; efter sidste → podium.
//  7. Uden spillere er finalen et almindeligt sidste spørgsmål i `round.final = true` uden `wager`.
//  8. `kick`: spilleren fjernes og hans pid ignoreres resten af rummets levetid (også efter `again`).
//     `gone` fra inbox: spilleren fjernes (ikke bandlyst — dukker dokumentet op igen, er han med igen,
//     med 0 point).
//  9. `end` i `lobby` og `podium` gør ingenting; ellers → `podium` (det igangværende spørgsmål
//     bedømmes ikke). `again` virker kun fra `podium`.
// 10. `pick` tager en kategori blandt afstemningens muligheder (så vote.winner altid er en af
//     options); den kan bruges, indtil afstemningen er afgjort.
// 11. Stemmelighed: den lavest placerede blandt dem, der stemte på en af de lige kategorier, afgør
//     (lige lavt: den sidst ankomne). Giver hændelsen { type: 'tiebreak', pid, cat } og view().tiebreak.
// 12. Jokeren må kun sættes i `round`-fasen. `PlayerPublic.joker` er true, indtil runden med jokeren
//     er frosset (dvs. også mens den er sat, men runden ikke er begyndt).
// 13. Finalen: stimen røres ikke; `pts` er den faktiske ændring (kan være mindre end indsatsen, hvis
//     scoren rammer 0). Indsatser rundes til hele point.
// 14. fx: hvert id én gang; højst 3 pr. spiller pr. sekund (overskud droppes, men tælles som set).
//     Første gang denne motor-instans ser en KENDT spiller (fx efter restore), sluges hans gamle fx-id'er
//     uden hændelser, så en genindlæsning ikke sender et helt fyrværkeri af gamle raketter.
//     Emoji skal være en af REACTIONS. `ctl` udføres efter spillerens øvrige input; set ctl-id'er
//     gemmes i snapshot.
// 15. snapshot/restore: hele den interne tilstand er JSON. Restore med andet `code` eller `mode`
//     end optionerne, eller et ugyldigt snapshot, ignoreres (nyt spil i lobbyen). Efter restore går
//     tiden videre: en overskredet deadline lukkes ved næste tick (via sikkerhedsgrænsen GRACE + 3 s).
//     I fest-tilstand venter `ask`, `vote` og `wager` dog med at lukke på en tidsfrist, til den
//     første sync() efter gendannelsen er kommet (højst RESTORE_WAIT = 5 s): svar, der blev sendt,
//     mens storskærmen var nede, ligger på serveren og skal tælles med.
// 16. Mangler et spørgsmål i banken (banken er skiftet under et gemt spil), springes det over.
// 17. Ekstra (ikke i spec): kommandoen `cats` (liste af kategori-id'er, kun i lobby), hændelsen
//     `tiebreak`, og view().pollAfter: hvornår storskærmen bør kick'e inbox for at lukke hurtigt.
// 18. Pause: `pause` (true/false/udeladt = skift) gemmer spillet i fasen `pause`; et igangværende
//     spørgsmål spilles færdigt først. `next` fortsætter dér, hvor spillet slap. pauseOnRestore: true
//     åbner et gemt spil på pause — var et spørgsmål i gang, stilles det forfra.
// 19. "Det hele" (LENGTHS.alt): alle spørgsmål i de valgte kategorier i runder på højst perRound.
// 20. En ny mobil med samme navn som en spiller, der har været væk i CLAIM_AFTER, overtager hans plads.
// 21. `next` kan have et mærke med: command('next', { mark }) udføres kun, hvis mærket er
//     viewMark() af den nuværende PublicState (protocol.js). Storskærm og fjernbetjening sender
//     det, så et dobbelttryk (eller et tryk fra en mobil, der er et par sekunder bagud) aldrig
//     springer den næste fase, afstemningens resultat eller en pris over. Uden mærke virker
//     `next` som altid (test, botter).
// ============================================================================

import { PROTO, PHASE, TIMING, LENGTHS, PLAYER_COLORS, MAX_PLAYERS, NAME_MAX, REACTIONS, AVATARS, viewMark } from './protocol.js';
import { judge as baseJudge, NO_ANSWER } from './judge.js';
import { scoreAnswer, finalPoints, wagerMax, clampWager, rankPlayers, rankMap, move } from './scoring.js';
import { pickFinal, voteOptions, pickRound, allOptions, roundsLeft, nextRoundSize, remainingInCat } from './deck.js';
import { availableLengths, questionCount, THEME_QUESTIONS } from './lengths.js';
import { computeAwards } from './awards.js';

export const TITLE = 'Nytårsquiz 2026';
export const SNAPSHOT_VERSION = 1;
export const SOLO_LEAD_IN = 1500;
export const SOLO_VOTE_RESULT = 1500;
export const SOLO_SCORES = 4000;
export const ALL_DONE_MS = 600;
export const CLOSE_FALLBACK = 3000;
/** Efter en gendannelse venter tidsfristerne højst så længe på den første indbakke. */
export const RESTORE_WAIT = 5000;
/** Så længe skal en spiller have været væk, før en ny mobil med samme navn overtager pladsen og pointene. */
export const CLAIM_AFTER = 10 * 60 * 1000;
const MAX_EVENTS = 400;
const FX_PER_SEC = 3;
const FX_SEEN_MAX = 32;
const CTL_SEEN_MAX = 64;
const USED_MAX = 5000;
const DEFAULT_SECONDS = 20;
const DEFAULT_REVEAL = 3000;
const CTL_CMDS = ['start', 'next', 'auto', 'length', 'again', 'pick', 'pause'];
const PHASES = Object.keys(PHASE).map((k) => PHASE[k]);

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStr = (v) => typeof v === 'string';
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const round3 = (x) => Math.round(x * 1000) / 1000;
const copy = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

function cleanName(raw) {
  let s = isStr(raw) ? raw.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim() : '';
  const chars = Array.from(s);
  if (chars.length > NAME_MAX) s = chars.slice(0, NAME_MAX).join('').trim();
  return s || 'Gæst';
}

function cleanAvatar(raw) {
  const s = isStr(raw) ? Array.from(raw.replace(/\s+/g, '')).slice(0, 8).join('') : '';
  return s || AVATARS[0];
}

/** Rens et svar til svarformens format (skrald → null). Holder PublicState lille. */
export function sanitizeValue(q, v) {
  if (v === null || v === undefined || !q) return null;
  const intOrNull = (x) => (Number.isInteger(x) && Math.abs(x) < 1000 ? x : null);
  switch (q.type) {
    case 'mc':
    case 'wheel':
      return intOrNull(v);
    case 'pop':
      if (Number.isInteger(v)) return { choice: intOrNull(v), popMs: null };
      if (!isObj(v)) return null;
      return { choice: intOrNull(v.choice), popMs: isNum(v.popMs) ? Math.round(clamp(v.popMs, 0, 1e6)) : null };
    case 'swipe':
      if (!Array.isArray(v)) return null;
      return v.slice(0, 12).map((x) => (typeof x === 'boolean' ? x : null));
    case 'slider':
      return isNum(v) ? Math.round(v * 1e6) / 1e6 : null;
    case 'order':
    case 'pairs':
      if (!Array.isArray(v)) return null;
      return v.slice(0, 12).map(intOrNull);
    case 'map':
      if (!isObj(v) || !isNum(v.lat) || !isNum(v.lon)) return null;
      return { lat: Math.round(v.lat * 1e5) / 1e5, lon: Math.round(v.lon * 1e5) / 1e5 };
    case 'letters':
      if (isStr(v)) return { text: v.slice(0, 40), solved: false };
      if (!isObj(v)) return null;
      return { text: String(v.text == null ? '' : v.text).slice(0, 40), solved: v.solved === true };
    default:
      return null;
  }
}

/**
 * @param {Object} opts  se FLOW.md §2
 */
export function createEngine(opts) {
  const o = opts || {};
  const mechanics = o.mechanics || {};
  const questions = Array.isArray(o.questions) ? o.questions.filter((q) => q && isStr(q.id)) : [];
  const categories = Array.isArray(o.categories) ? o.categories : [];
  const catIds = categories.map((c) => c && c.id).filter(isStr);
  const groupByCat = new Map(categories.filter(Boolean).map((c) => [c.id, c.group]));
  const bankId = isStr(o.bankId) ? o.bankId : '';
  const mode = o.mode === 'solo' ? 'solo' : 'fest';
  const solo = mode === 'solo';
  const code = isStr(o.code) && o.code ? o.code : solo ? 'SOLO' : 'XXXX';
  const hostKey = !solo && isStr(o.hostKey) && o.hostKey ? o.hostKey : null;
  const random = typeof o.random === 'function' ? o.random : Math.random;
  const nowFn = typeof o.now === 'function' ? o.now : () => Date.now();
  const byId = new Map(questions.map((q) => [q.id, q]));

  let lastNow = 0;
  function now() {
    let t;
    try {
      t = Number(nowFn());
    } catch (e) {
      t = NaN;
    }
    if (isNum(t)) lastNow = t;
    return lastNow;
  }

  // --------------------------------------------------------------------------
  // Tilstand (alt her er JSON og kommer med i snapshot)
  // --------------------------------------------------------------------------
  function fresh() {
    const t = now();
    return {
      sv: SNAPSHOT_VERSION,
      code,
      mode,
      game: 1,
      phase: PHASE.LOBBY,
      at: t,
      until: null,
      step: 0,
      settings: { length: 'klassisk', auto: !solo, cats: catIds.slice() },
      players: {},
      nextOrder: 0,
      kicked: [],
      used: Array.isArray(o.used) ? o.used.filter(isStr).slice(-USED_MAX) : [],
      asked: [],
      played: [],
      finalId: null,
      final: false,
      roundNo: 0,
      roundsOf: 0,
      perRound: 0,
      roundCat: null,
      roundIds: [],
      qNo: 0,
      liveJokers: {},
      roundJokers: [],
      vote: null,
      votes: {},
      tiebreak: null,
      ask: null,
      answers: {},
      allIn: false,
      reveal: null,
      wager: null,
      wagers: {},
      awards: null,
      awardNo: 0,
      awardAt: 0,
      podium: null,
      history: [],
      polledAt: 0,
      ctlSeen: [],
      revealMs: 0,
      pausing: false,
      pause: null,
    };
  }

  function validSnapshot(x) {
    return (
      isObj(x) &&
      x.sv === SNAPSHOT_VERSION &&
      x.code === code &&
      x.mode === mode &&
      PHASES.indexOf(x.phase) !== -1 &&
      isObj(x.players) &&
      isObj(x.settings) &&
      isNum(x.step) &&
      isNum(x.game)
    );
  }

  let s = fresh();
  let restored = false;
  if (o.restore) {
    let snap = null;
    try {
      snap = typeof o.restore === 'string' ? JSON.parse(o.restore) : copy(o.restore);
    } catch (e) {
      snap = null;
    }
    if (validSnapshot(snap)) {
      const base = fresh();
      const usedHere = base.used;
      s = Object.assign(base, snap);
      // Sørg for, at lister/objekter findes, selv i et halvt snapshot.
      ['kicked', 'used', 'asked', 'played', 'roundIds', 'roundJokers', 'history', 'ctlSeen'].forEach((k) => {
        if (!Array.isArray(s[k])) s[k] = [];
      });
      ['liveJokers', 'votes', 'answers', 'wagers'].forEach((k) => {
        if (!isObj(s[k])) s[k] = {};
      });
      if (!LENGTHS[s.settings.length]) s.settings.length = 'klassisk';
      if (!Array.isArray(s.settings.cats)) s.settings.cats = catIds.slice();
      s.settings.auto = s.settings.auto !== false;
      // Er der spillet et andet spil i mellemtiden, skal dets spørgsmål stadig huskes.
      usedHere.forEach((id) => {
        if (s.used.indexOf(id) === -1) s.used.push(id);
      });
      restored = true;
    }
  }

  // --------------------------------------------------------------------------
  // Flygtigt (ikke i snapshot)
  // --------------------------------------------------------------------------
  let events = [];
  // Efter en gendannelse (storskærmen blev genindlæst midt i showet) kan der ligge svar, stemmer
  // og indsatser på serveren, som motoren endnu ikke har set. Derfor lukker en tidsfrist først et
  // spørgsmål, en afstemning eller en indsats, når den første indbakke er læst (sync) — dog højst
  // RESTORE_WAIT ms, så showet aldrig hænger på et dødt net.
  let awaitSync = restored && !solo;
  const restoredAt = now();
  const subs = [];
  let pub = null;
  let pubStr = '';
  const sessionSeen = new Set();
  const fxSeen = {}; // pid → id[]
  const fxTimes = {}; // pid → ms[]

  function emit(e) {
    events.push(e);
    if (events.length > MAX_EVENTS) events = events.slice(-MAX_EVENTS);
  }

  // --------------------------------------------------------------------------
  // Hjælpere
  // --------------------------------------------------------------------------
  const getQ = (id) => (isStr(id) ? byId.get(id) || null : null);
  const mechOf = (q) => (q && mechanics[q.type]) || null;

  function questionMs(q) {
    const m = mechOf(q);
    let secs = null;
    if (q && isNum(q.secs) && q.secs > 0) secs = q.secs;
    else if (m) {
      try {
        secs = typeof m.secondsFor === 'function' ? m.secondsFor(q) : m.seconds;
      } catch (e) {
        secs = null;
      }
    }
    if (!isNum(secs) || secs <= 0) secs = DEFAULT_SECONDS;
    return Math.round(secs * 1000);
  }

  function revealMsOf(q) {
    const m = mechOf(q);
    let ms = null;
    if (m) {
      try {
        ms = typeof m.revealMsFor === 'function' ? m.revealMsFor(q) : m.revealMs;
      } catch (e) {
        ms = null;
      }
    }
    return isNum(ms) && ms >= 0 ? ms : DEFAULT_REVEAL;
  }

  function judgeQ(q, value) {
    const m = mechOf(q);
    const fn = m && typeof m.judge === 'function' ? m.judge : baseJudge;
    let j;
    try {
      j = fn(q, value);
    } catch (e) {
      j = NO_ANSWER;
    }
    if (!j || !isNum(j.acc)) j = NO_ANSWER;
    return { acc: clamp(j.acc, 0, 1), correct: j.correct === true, label: isStr(j.label) ? j.label : '' };
  }

  const playerList = () => Object.keys(s.players).map((pid) => s.players[pid]);
  const byOrder = (a, b) => a.order - b.order;
  const count = () => Object.keys(s.players).length;

  function isAway(p, t) {
    if (solo) return false;
    return (t === undefined ? now() : t) - p.seenAt > TIMING.AWAY_AFTER;
  }

  const active = () => {
    const t = now();
    return playerList().filter((p) => !isAway(p, t));
  };

  /** Har alle ikke-fraværende spillere gjort det? (Kræver mindst én.) */
  function allDone(map) {
    const a = active();
    return a.length > 0 && a.every((p) => map[p.pid] !== undefined);
  }

  function lengthDef() {
    return LENGTHS[s.settings.length] || LENGTHS.klassisk;
  }

  /** Skal alle spørgsmål i de valgte kategorier spilles? */
  const playAll = () => lengthDef().all === true && s.settings.cats.length > 1;
  const deckState = () => ({ cats: s.settings.cats, questions, asked: s.asked, finalId: s.finalId, perRound: s.perRound });

  /** Runder i alt, når alle spørgsmål skal spilles. Regnes forfra, så en rettet spørgsmålsbank ikke vælter et gemt spil. */
  function countRounds() {
    let n = s.roundNo;
    roundsLeft(deckState()).forEach((x) => {
      n += x;
    });
    s.roundsOf = n;
  }

  function markUsed(id) {
    const i = s.used.indexOf(id);
    if (i !== -1) s.used.splice(i, 1);
    s.used.push(id);
    if (s.used.length > USED_MAX) s.used = s.used.slice(-USED_MAX);
  }

  function enter(phase, until) {
    s.phase = phase;
    s.at = now();
    s.until = isNum(until) ? until : null;
    emit({ type: 'phase', phase });
  }

  function resetGame() {
    playerList().forEach((p) => {
      p.score = 0;
      p.streak = 0;
      p.jokerRound = 0;
      p.fx = 0;
    });
    s.asked = [];
    s.played = [];
    s.finalId = null;
    s.final = false;
    s.roundNo = 0;
    s.roundCat = null;
    s.roundIds = [];
    s.qNo = 0;
    s.liveJokers = {};
    s.roundJokers = [];
    s.vote = null;
    s.votes = {};
    s.tiebreak = null;
    s.ask = null;
    s.answers = {};
    s.allIn = false;
    s.reveal = null;
    s.wager = null;
    s.wagers = {};
    s.awards = null;
    s.awardNo = 0;
    s.awardAt = 0;
    s.podium = null;
    s.history = [];
    s.pausing = false;
    s.pause = null;
  }

  // --------------------------------------------------------------------------
  // Faserne
  // --------------------------------------------------------------------------
  function startGame() {
    resetGame();
    const cats = s.settings.cats;
    const len = cats.length === 1 ? { rounds: 1, perRound: THEME_QUESTIONS } : lengthDef();
    s.roundsOf = len.rounds;
    s.perRound = len.perRound;
    const fq = pickFinal(questions.filter((q) => cats.includes(q.cat)), {
      used: s.used, random, perRound: s.perRound, rounds: playAll() ? Infinity : s.roundsOf,
    });
    s.finalId = fq ? fq.id : null;
    if (playAll()) countRounds();
    enter(PHASE.INTRO, now() + TIMING.INTRO);
  }

  function startVote() {
    if (playAll()) countRounds();
    if (s.roundNo >= s.roundsOf) return startFinal();
    const options = playAll() ? allOptions({ ...deckState(), last: s.roundCat, groupByCat, pin: 'family', random }) : voteOptions({
      cats: s.settings.cats,
      groupByCat,
      pin: 'family',
      perRound: s.perRound,
      played: s.played,
      questions,
      asked: s.asked,
      finalId: s.finalId,
      random,
    });
    if (!options.length) return startFinal();
    s.roundNo += 1;
    s.roundCat = null;
    s.roundIds = [];
    s.qNo = 0;
    s.tiebreak = null;
    s.ask = null;
    s.reveal = null;
    if (options.length === 1) {
      s.vote = null;
      return startRound(options[0]);
    }
    s.step += 1;
    s.vote = { step: s.step, options, winner: null, ballots: null };
    s.votes = {};
    enter(PHASE.VOTE, solo || count() === 0 ? null : now() + TIMING.VOTE);
  }

  function drawRound(cat) {
    s.roundCat = cat;
    const size = playAll() ? nextRoundSize(remainingInCat(questions, cat, s.asked, s.finalId).length, s.perRound) : s.perRound;
    s.roundIds = pickRound(questions, cat, size, {
      asked: s.asked,
      used: s.used,
      finalId: s.finalId,
      random,
    }).map((q) => q.id);
  }

  function decideVote(picked) {
    const v = s.vote;
    if (!v || v.winner) return;
    const ballots = {};
    v.options.forEach((c) => {
      ballots[c] = [];
    });
    playerList()
      .sort(byOrder)
      .forEach((p) => {
        const c = s.votes[p.pid];
        if (ballots[c]) ballots[c].push(p.pid);
      });
    let winner = picked || null;
    if (!winner) {
      let max = 0;
      v.options.forEach((c) => {
        if (ballots[c].length > max) max = ballots[c].length;
      });
      const tied = v.options.filter((c) => max > 0 && ballots[c].length === max);
      if (tied.length === 1) winner = tied[0];
      else if (tied.length > 1) {
        // Sidstepladsen afgør: lavest placerede (højeste rank), ved lighed den sidst ankomne.
        const ranks = rankMap(playerList());
        let decider = null;
        tied.forEach((c) =>
          ballots[c].forEach((pid) => {
            const p = s.players[pid];
            if (!decider) decider = p;
            else {
              const a = ranks[pid];
              const b = ranks[decider.pid];
              if (a > b || (a === b && (p.joinedAt > decider.joinedAt || (p.joinedAt === decider.joinedAt && p.order > decider.order)))) decider = p;
            }
          }),
        );
        winner = s.votes[decider.pid];
        s.tiebreak = decider.pid;
        emit({ type: 'tiebreak', pid: decider.pid, cat: winner });
      } else {
        winner = v.options[Math.floor(clamp(Number(random()) || 0, 0, 0.999999) * v.options.length)];
      }
    }
    v.winner = winner;
    v.ballots = ballots;
    drawRound(winner);
    s.until = now() + (solo ? SOLO_VOTE_RESULT : TIMING.VOTE_RESULT);
  }

  function startRound(cat) {
    if (s.roundCat !== cat || !s.roundIds.length) drawRound(cat);
    if (!s.roundIds.length) {
      // Intet at spørge om i kategorien (bør ikke ske): marker den som spillet og prøv igen.
      if (s.played.indexOf(cat) === -1) s.played.push(cat);
      s.roundNo -= 1;
      return startVote();
    }
    s.qNo = 0;
    s.liveJokers = {};
    s.roundJokers = [];
    s.vote = null;
    enter(PHASE.ROUND, now() + TIMING.ROUND_INTRO);
  }

  function freezeJokers() {
    const list = Object.keys(s.liveJokers)
      .filter((pid) => s.players[pid] && s.players[pid].jokerRound === 0)
      .map((pid) => s.players[pid])
      .sort(byOrder);
    list.forEach((p) => {
      p.jokerRound = s.roundNo;
    });
    s.roundJokers = list.map((p) => p.pid);
    s.liveJokers = {};
  }

  function startAsk(i) {
    let idx = i;
    while (idx < s.roundIds.length && !getQ(s.roundIds[idx])) idx += 1;
    if (idx >= s.roundIds.length) return endRound();
    const id = s.roundIds[idx];
    const q = getQ(id);
    const T = questionMs(q);
    const t = now();
    s.qNo = idx + 1;
    s.step += 1;
    const startsAt = t + (solo ? SOLO_LEAD_IN : TIMING.LEAD_IN);
    s.ask = { step: s.step, id, startsAt, endsAt: startsAt + T, T };
    s.answers = {};
    s.allIn = false;
    s.reveal = null;
    if (s.asked.indexOf(id) === -1) s.asked.push(id);
    markUsed(id);
    enter(PHASE.ASK, null);
  }

  function fastClose() {
    return s.allIn || solo || count() === 0;
  }

  function askUntil() {
    if (!s.ask) return null;
    return fastClose() ? s.ask.endsAt : s.ask.endsAt + TIMING.GRACE;
  }

  function closeAsk() {
    const a = s.ask;
    const q = a && getQ(a.id);
    if (!q) return afterReveal();
    const before = rankMap(playerList());
    const results = {};
    const hist = {};
    const players = playerList().sort(byOrder);
    players.forEach((p) => {
      const ans = s.answers[p.pid];
      const value = ans ? ans.value : null;
      const j = judgeQ(q, value);
      const t = ans ? ans.t : null;
      let pts;
      let bonus = 0;
      let joker = false;
      if (s.final) {
        const max = s.wager && s.wager.max && isNum(s.wager.max[p.pid]) ? s.wager.max[p.pid] : wagerMax(p.score);
        const amount = clampWager(s.wagers[p.pid], max);
        const fp = finalPoints(j.correct, amount, p.score);
        pts = fp.pts;
        p.score = fp.score;
      } else {
        joker = s.roundJokers.indexOf(p.pid) !== -1;
        const r = scoreAnswer({ acc: j.acc, correct: j.correct, t, T: a.T, streak: p.streak, joker });
        pts = r.pts;
        bonus = r.bonus;
        p.score += r.pts;
        p.streak = r.streak;
      }
      results[p.pid] = {
        value,
        acc: round3(j.acc),
        correct: j.correct,
        label: j.label,
        t,
        pts,
        bonus,
        joker,
        streak: p.streak,
        score: p.score,
        rank: 0,
        move: 0,
      };
    });
    const after = rankMap(playerList());
    players.forEach((p) => {
      const r = results[p.pid];
      r.rank = after[p.pid];
      r.move = move(before[p.pid], after[p.pid]);
      hist[p.pid] = { value: r.value, acc: r.acc, correct: r.correct, t: r.t, pts: r.pts, joker: r.joker, rank: r.rank };
    });
    s.reveal = { step: a.step, id: a.id, results };
    s.history.push({ step: a.step, id: a.id, type: q.type, cat: q.cat, round: s.final ? s.roundsOf + 1 : s.roundNo, final: s.final, T: a.T, results: hist });
    s.revealMs = revealMsOf(q);
    enter(PHASE.REVEAL, s.settings.auto || s.pausing ? now() + s.revealMs + TIMING.FACT : null);
  }

  // --------------------------------------------------------------------------
  // Pause. Alt ligger i snapshottet, så spillet kan genoptages dage senere med samme point.
  //   • Et spørgsmål bliver spillet færdigt, og facit vist, før pausen begynder (s.pausing).
  //   • "Fortsæt" begynder scenen forfra med friske frister — ingen mister et svar på en pause.
  // --------------------------------------------------------------------------
  const PAUSABLE = [PHASE.INTRO, PHASE.VOTE, PHASE.ROUND, PHASE.ASK, PHASE.REVEAL, PHASE.SCORES, PHASE.WAGER];

  function enterPause() {
    if (PAUSABLE.indexOf(s.phase) === -1) return;
    if (s.phase === PHASE.ASK && s.ask) {
      // Kun når et gemt spil åbnes midt i et spørgsmål: spørgsmålet stilles forfra.
      const id = s.ask.id;
      s.asked = s.asked.filter((x) => x !== id);
      s.ask = null;
      s.answers = {};
      s.allIn = false;
    }
    s.pausing = false;
    s.pause = { from: s.phase };
    enter(PHASE.PAUSE, null);
  }

  function requestPause(on) {
    if (s.pausing) {
      if (on !== true) s.pausing = false;
      if (!s.pausing && s.phase === PHASE.REVEAL && !s.settings.auto) s.until = null;
      return;
    }
    if (on === false) return;
    const t = now();
    if (s.phase === PHASE.ASK) s.pausing = true;
    else if (s.phase === PHASE.REVEAL && t < s.at + s.revealMs) {
      s.pausing = true;
      s.until = s.at + s.revealMs + TIMING.FACT;
    } else enterPause();
  }

  function resumeGame() {
    const from = s.pause && s.pause.from;
    s.pause = null;
    switch (from) {
      case PHASE.ASK:
        return startAsk(Math.max(0, s.qNo - 1));
      case PHASE.REVEAL:
        return afterReveal();
      case PHASE.ROUND:
        return enter(PHASE.ROUND, now() + TIMING.ROUND_INTRO);
      case PHASE.VOTE:
        if (s.vote && s.vote.winner) return startRound(s.vote.winner);
        if (!s.vote) return startVote();
        s.step += 1;
        s.vote.step = s.step;
        s.votes = {};
        return enter(PHASE.VOTE, solo || count() === 0 ? null : now() + TIMING.VOTE);
      case PHASE.WAGER:
        return enter(PHASE.WAGER, solo ? null : now() + TIMING.WAGER);
      default:
        return startVote(); // efter introen eller en stilling
    }
  }

  function afterReveal() {
    if (s.pausing) return enterPause();
    if (s.final) return endGame();
    if (s.qNo < s.roundIds.length) return startAsk(s.qNo);
    return endRound();
  }

  function endRound() {
    if (s.roundCat && s.played.indexOf(s.roundCat) === -1) s.played.push(s.roundCat);
    if (count() === 0) return startVote();
    s.qNo = s.roundIds.length;
    enter(PHASE.SCORES, solo ? now() + SOLO_SCORES : s.settings.auto ? now() + TIMING.SCORES : null);
  }

  function startFinal() {
    s.final = true;
    s.vote = null;
    s.ask = null;
    s.reveal = null;
    s.liveJokers = {};
    s.roundJokers = [];
    const q = getQ(s.finalId);
    if (!q) return endGame();
    s.roundCat = q.cat;
    s.roundIds = [q.id];
    s.qNo = 0;
    if (count() === 0) {
      s.wager = null;
      return startAsk(0);
    }
    s.step += 1;
    const max = {};
    playerList().forEach((p) => {
      max[p.pid] = wagerMax(p.score);
    });
    s.wager = { step: s.step, cat: q.cat, max };
    s.wagers = {};
    enter(PHASE.WAGER, solo ? null : now() + TIMING.WAGER);
  }

  function endGame() {
    const fest = !solo;
    let awards = [];
    if (fest && count() >= 3) {
      const ranked = rankPlayers(playerList());
      const finalHist = s.history.filter((h) => h.final)[0];
      try {
        awards = computeAwards({
          players: ranked.map((r) => {
            const p = s.players[r.pid];
            return { pid: r.pid, name: p.name, score: r.score, rank: r.rank, fx: p.fx };
          }),
          history: s.history,
          wagers: s.wagers,
          finalResults: finalHist ? finalHist.results : {},
          getQ,
        });
      } catch (e) {
        awards = [];
      }
    }
    s.ask = null;
    s.reveal = null;
    if (awards.length) {
      s.awards = awards;
      s.awardNo = 1;
      s.awardAt = now();
      enter(PHASE.AWARDS, null);
      return undefined;
    }
    s.awards = [];
    return toPodium();
  }

  function toPodium() {
    if (!s.awards) s.awards = [];
    s.awardNo = s.awards.length;
    s.podium = rankPlayers(playerList())
      .slice(0, 3)
      .map((r) => r.pid);
    s.ask = null;
    s.reveal = null;
    s.vote = null;
    enter(PHASE.PODIUM, null);
  }

  function nextAward() {
    if (s.awards && s.awardNo < s.awards.length) {
      s.awardNo += 1;
      s.awardAt = now();
    } else toPodium();
  }

  function awardsUntil() {
    if (!s.settings.auto || !s.awards) return null;
    return s.awardAt + (s.awards.length - s.awardNo + 1) * TIMING.AWARD_EACH;
  }

  // --------------------------------------------------------------------------
  // Uret
  // --------------------------------------------------------------------------
  function due() {
    return s.until !== null && now() >= s.until;
  }

  /** Ét skridt frem, hvis noget er forfaldent. Returnerer true ved faseskift/ændring. */
  function stepOnce() {
    const t = now();
    if (awaitSync) {
      if (t - restoredAt >= RESTORE_WAIT || t < restoredAt) awaitSync = false;
      else if (s.phase === PHASE.ASK || s.phase === PHASE.VOTE || s.phase === PHASE.WAGER) return false;
    }
    switch (s.phase) {
      case PHASE.INTRO:
        if (due()) return startVote(), true;
        return false;
      case PHASE.VOTE: {
        const v = s.vote;
        if (!v) return startVote(), true;
        if (!v.winner) {
          if (allDone(s.votes)) {
            if (solo) return decideVote(), true;
            const target = t + ALL_DONE_MS;
            if (s.until === null || s.until > target) s.until = target;
          }
          if (due()) return decideVote(), true;
          return false;
        }
        if (due()) return startRound(v.winner), true;
        return false;
      }
      case PHASE.ROUND:
        if (due()) return freezeJokers(), startAsk(0), true;
        return false;
      case PHASE.ASK: {
        const a = s.ask;
        if (!a || !getQ(a.id)) return afterReveal(), true;
        if (!s.allIn && allDone(s.answers)) {
          s.allIn = true;
          a.endsAt = Math.min(a.endsAt, Math.max(t, a.startsAt) + ALL_DONE_MS);
        }
        if (fastClose()) {
          if (t >= a.endsAt) return closeAsk(), true;
          return false;
        }
        const g = a.endsAt + TIMING.GRACE;
        if (t >= g && (s.polledAt > g || t >= g + CLOSE_FALLBACK)) return closeAsk(), true;
        return false;
      }
      case PHASE.REVEAL:
        if (due()) return afterReveal(), true;
        return false;
      case PHASE.SCORES:
        if (due()) return startVote(), true;
        return false;
      case PHASE.WAGER:
        if (allDone(s.wagers)) {
          if (solo) return startAsk(0), true;
          const target = t + ALL_DONE_MS;
          if (s.until === null || s.until > target) s.until = target;
        }
        if (due()) return startAsk(0), true;
        return false;
      case PHASE.AWARDS:
        if (s.settings.auto && t >= s.awardAt + TIMING.AWARD_EACH) return nextAward(), true;
        return false;
      default:
        return false;
    }
  }

  function advance() {
    for (let i = 0; i < 12; i += 1) if (!stepOnce()) break;
  }

  // --------------------------------------------------------------------------
  // Spillernes input
  // --------------------------------------------------------------------------
  /**
   * En ny mobil med samme navn som en spiller, der har været væk længe, er den samme gæst: mobilen
   * er skiftet ud, eller browseren har glemt den, siden spillet blev sat på pause. Pladsen, pointene
   * og historikken flytter med. Den gamle mobil lukkes ude, så der ikke bliver to af samme gæst.
   */
  function claimPlayer(pid, doc) {
    if (solo || s.phase === PHASE.LOBBY || s.phase === PHASE.PODIUM) return null;
    const name = cleanName(doc.name).toLocaleLowerCase('da');
    const t = now();
    const p = playerList().filter((x) => x.name.toLocaleLowerCase('da') === name && t - x.seenAt > CLAIM_AFTER)[0];
    if (!p) return null;
    const old = p.pid;
    const rename = (map) => {
      if (isObj(map) && map[old] !== undefined) {
        map[pid] = map[old];
        delete map[old];
      }
    };
    rename(s.players);
    [s.votes, s.answers, s.wagers, s.liveJokers, s.wager && s.wager.max, s.reveal && s.reveal.results].forEach(rename);
    s.history.forEach((h) => rename(h.results));
    s.roundJokers = s.roundJokers.map((x) => (x === old ? pid : x));
    if (s.vote && isObj(s.vote.ballots)) {
      Object.keys(s.vote.ballots).forEach((c) => {
        s.vote.ballots[c] = s.vote.ballots[c].map((x) => (x === old ? pid : x));
      });
    }
    p.pid = pid;
    p.avatar = cleanAvatar(doc.avatar);
    p.seenAt = isNum(doc.seenAt) ? doc.seenAt : t;
    s.kicked.push(old);
    emit({ type: 'back', pid });
    return p;
  }

  function addPlayer(pid, doc) {
    const t = now();
    const order = s.nextOrder;
    s.nextOrder += 1;
    const p = {
      pid,
      name: cleanName(doc.name),
      avatar: cleanAvatar(doc.avatar),
      color: PLAYER_COLORS[order % PLAYER_COLORS.length].name,
      joinedAt: isNum(doc.joinedAt) ? doc.joinedAt : t,
      seenAt: isNum(doc.seenAt) ? doc.seenAt : t,
      order,
      score: 0,
      streak: 0,
      jokerRound: 0,
      fx: 0,
    };
    s.players[pid] = p;
    if (s.phase === PHASE.WAGER && s.wager) s.wager.max[pid] = wagerMax(0);
    emit({ type: 'join', pid });
    return p;
  }

  function removePlayer(pid) {
    if (!s.players[pid]) return;
    delete s.players[pid];
    delete s.votes[pid];
    delete s.answers[pid];
    delete s.wagers[pid];
    delete s.liveJokers[pid];
  }

  function handleFx(p, list, silent) {
    if (!Array.isArray(list)) return;
    const seen = fxSeen[p.pid] || (fxSeen[p.pid] = []);
    const t = now();
    list.slice(-8).forEach((f) => {
      if (!isObj(f) || !isStr(f.id) || !f.id || f.id.length > 64) return;
      if (seen.indexOf(f.id) !== -1) return;
      seen.push(f.id);
      if (seen.length > FX_SEEN_MAX) seen.splice(0, seen.length - FX_SEEN_MAX);
      if (silent) return;
      const kind = f.kind === 'rocket' || f.kind === 'emoji' ? f.kind : null;
      if (!kind) return;
      if (kind === 'emoji' && REACTIONS.indexOf(f.e) === -1) return;
      const times = (fxTimes[p.pid] || []).filter((x) => t - x < 1000 && x <= t);
      if (times.length >= FX_PER_SEC) {
        fxTimes[p.pid] = times;
        return;
      }
      times.push(t);
      fxTimes[p.pid] = times;
      p.fx = (p.fx || 0) + 1;
      const ev = { type: 'fx', pid: p.pid, kind };
      if (kind === 'emoji') ev.e = f.e;
      emit(ev);
    });
  }

  function handleVote(p, v) {
    if (s.phase !== PHASE.VOTE || !s.vote || s.vote.winner || !isObj(v)) return;
    if (v.step !== s.vote.step || s.vote.options.indexOf(v.cat) === -1) return;
    if (s.votes[p.pid] === v.cat) return;
    s.votes[p.pid] = v.cat;
    emit({ type: 'vote', pid: p.pid });
  }

  function handleJoker(p, j) {
    if (s.phase !== PHASE.ROUND || s.final || !isObj(j)) return;
    const want = j.round === s.roundNo && p.jokerRound === 0;
    const cur = !!s.liveJokers[p.pid];
    if (want === cur) return;
    if (want) s.liveJokers[p.pid] = true;
    else delete s.liveJokers[p.pid];
    emit({ type: 'joker', pid: p.pid, on: want });
  }

  function handleWager(p, w) {
    if (s.phase !== PHASE.WAGER || !s.wager || !isObj(w) || w.step !== s.wager.step || !isNum(w.amount)) return;
    const max = isNum(s.wager.max[p.pid]) ? s.wager.max[p.pid] : wagerMax(p.score);
    const amount = clampWager(w.amount, max);
    if (s.wagers[p.pid] === amount) return;
    s.wagers[p.pid] = amount;
    emit({ type: 'wager', pid: p.pid });
  }

  function handleAnswer(p, a) {
    if (s.phase !== PHASE.ASK || !s.ask || !isObj(a) || a.step !== s.ask.step) return;
    if (s.answers[p.pid] !== undefined) return;
    if (a.value === null || a.value === undefined) return;
    const q = getQ(s.ask.id);
    if (!q) return;
    const T = s.ask.T;
    s.answers[p.pid] = {
      value: sanitizeValue(q, a.value),
      t: isNum(a.t) ? Math.round(clamp(a.t, 0, T)) : T,
    };
    emit({ type: 'answer', pid: p.pid });
  }

  let ctlQueue = null; // under sync: kommandoer udføres, når alle dokumenter er læst

  function handleCtl(c) {
    if (!hostKey || !isObj(c) || c.key !== hostKey || !isStr(c.id) || !c.id) return;
    if (s.ctlSeen.indexOf(c.id) !== -1) return;
    s.ctlSeen.push(c.id);
    if (s.ctlSeen.length > CTL_SEEN_MAX) s.ctlSeen = s.ctlSeen.slice(-CTL_SEEN_MAX);
    if (CTL_CMDS.indexOf(c.cmd) === -1) return;
    if (ctlQueue) ctlQueue.push(c);
    else runCommand(c.cmd, c.arg);
  }

  function ingest(pid, doc) {
    if (!isStr(pid) || !pid || pid.length > 64 || !isObj(doc)) return;
    if (s.kicked.indexOf(pid) !== -1) return;
    let p = s.players[pid];
    let created = false;
    if (!p) p = claimPlayer(pid, doc);
    if (!p) {
      if (count() >= MAX_PLAYERS) return;
      p = addPlayer(pid, doc);
      created = true;
    } else {
      if (doc.name !== undefined) p.name = cleanName(doc.name);
      if (doc.avatar !== undefined) p.avatar = cleanAvatar(doc.avatar);
      const wasAway = isAway(p);
      if (isNum(doc.seenAt) && doc.seenAt > p.seenAt) p.seenAt = doc.seenAt;
      if (wasAway && !isAway(p)) emit({ type: 'back', pid });
    }
    const first = !sessionSeen.has(pid);
    sessionSeen.add(pid);
    const inp = isObj(doc.in) ? doc.in : {};
    handleFx(p, inp.fx, first && !created);
    handleVote(p, inp.vote);
    handleJoker(p, inp.joker);
    handleWager(p, inp.wager);
    handleAnswer(p, inp.ans);
    handleCtl(inp.ctl);
  }

  // --------------------------------------------------------------------------
  // Kommandoer
  // --------------------------------------------------------------------------
  function runCommand(cmd, arg) {
    switch (cmd) {
      case 'start':
        if (s.phase === PHASE.LOBBY) startGame();
        break;
      case 'next':
        // "Videre" gælder det, afsenderen SÅ (arg.mark = viewMark(PublicState)). Er showet allerede
        // gået videre — et dobbelttryk, eller en fjernbetjening, der er et par sekunder bagud —
        // er trykket forældet og må ikke springe det næste over.
        if (isObj(arg) && arg.mark !== undefined && arg.mark !== viewMark({ phase: s.phase, step: s.step, at: s.at, vote: s.vote, awardNo: s.awardNo })) break;
        switch (s.phase) {
          case PHASE.INTRO:
            startVote();
            break;
          case PHASE.VOTE:
            if (s.vote && !s.vote.winner) decideVote();
            else if (s.vote) startRound(s.vote.winner);
            break;
          case PHASE.ROUND:
            freezeJokers();
            startAsk(0);
            break;
          case PHASE.ASK:
            if (s.ask) closeAsk();
            break;
          case PHASE.REVEAL:
            afterReveal();
            break;
          case PHASE.SCORES:
            startVote();
            break;
          case PHASE.WAGER:
            startAsk(0);
            break;
          case PHASE.AWARDS:
            nextAward();
            break;
          case PHASE.PAUSE:
            resumeGame();
            break;
          default:
            break;
        }
        break;
      case 'pause':
        requestPause(arg);
        break;
      case 'auto': {
        const on = typeof arg === 'boolean' ? arg : !s.settings.auto;
        if (on === s.settings.auto) break;
        s.settings.auto = on;
        const t = now();
        if (s.phase === PHASE.REVEAL && !s.pausing) s.until = on ? t + (s.revealMs || DEFAULT_REVEAL) + TIMING.FACT : null;
        else if (s.phase === PHASE.SCORES && !solo) s.until = on ? t + TIMING.SCORES : null;
        else if (s.phase === PHASE.AWARDS && on) s.awardAt = t;
        break;
      }
      case 'length':
        if (s.phase === PHASE.LOBBY && isStr(arg) && LENGTHS[arg]) {
          // En mobil kan stadig vise de gamle længder lige efter værtens kategoriskift.
          const options = availableLengths(questions, s.settings.cats);
          if (!options.length || options.includes(arg)) s.settings.length = arg;
        }
        break;
      case 'cats':
        if (s.phase === PHASE.LOBBY && Array.isArray(arg)) {
          const list = catIds.filter((c) => arg.indexOf(c) !== -1);
          if (list.length) {
            s.settings.cats = list;
            const options = availableLengths(questions, list);
            // Alle spørgsmål er en hel aften eller to: det skal værten selv vælge, hvis der er andet.
            const normal = options.filter((id) => !LENGTHS[id].all);
            if (options.length && !options.includes(s.settings.length)) s.settings.length = (normal.length ? normal : options).slice(-1)[0];
          }
        }
        break;
      case 'again':
        if (s.phase === PHASE.PODIUM) {
          resetGame();
          s.game += 1;
          enter(PHASE.LOBBY, null);
        }
        break;
      case 'pick':
        if (s.phase === PHASE.VOTE && s.vote && !s.vote.winner && isStr(arg)) {
          if (s.vote.options.indexOf(arg) !== -1) decideVote(arg);
        }
        break;
      case 'kick':
        if (isStr(arg) && s.players[arg]) {
          removePlayer(arg);
          if (s.kicked.indexOf(arg) === -1) s.kicked.push(arg);
        }
        break;
      case 'end':
        if (s.phase !== PHASE.LOBBY && s.phase !== PHASE.PODIUM) {
          if (!s.awards) s.awards = [];
          s.pausing = false;
          s.pause = null;
          toPodium();
        }
        break;
      default:
        break;
    }
  }

  // --------------------------------------------------------------------------
  // PublicState
  // --------------------------------------------------------------------------
  function roundInfo() {
    const ph = s.phase;
    if (ph === PHASE.LOBBY || ph === PHASE.INTRO || ph === PHASE.AWARDS || ph === PHASE.PODIUM) return null;
    if (s.final) {
      return { no: s.roundsOf + 1, of: s.roundsOf, cat: s.roundCat, qNo: 1, qOf: 1, jokers: [], final: true };
    }
    if (ph === PHASE.VOTE) {
      const w = s.vote && s.vote.winner;
      return { no: s.roundNo, of: s.roundsOf, cat: w || null, qNo: 0, qOf: w ? s.roundIds.length : s.perRound, jokers: [], final: false };
    }
    if (ph === PHASE.ROUND) {
      const jokers = Object.keys(s.liveJokers)
        .filter((pid) => s.players[pid])
        .map((pid) => s.players[pid])
        .sort(byOrder)
        .map((p) => p.pid);
      return { no: s.roundNo, of: s.roundsOf, cat: s.roundCat, qNo: 0, qOf: s.roundIds.length, jokers, final: false };
    }
    return { no: s.roundNo, of: s.roundsOf, cat: s.roundCat, qNo: s.qNo, qOf: s.roundIds.length, jokers: s.roundJokers.slice(), final: false };
  }

  function buildPublic() {
    const t = now();
    const ph = s.phase;
    const ranked = rankPlayers(playerList());
    const players = ranked.map((r) => {
      const p = s.players[r.pid];
      return {
        pid: p.pid,
        name: p.name,
        avatar: p.avatar,
        color: p.color,
        score: p.score,
        rank: r.rank,
        streak: p.streak,
        joker: p.jokerRound === 0,
        away: isAway(p, t),
      };
    });
    let until = s.until;
    if (ph === PHASE.ASK) until = askUntil();
    else if (ph === PHASE.AWARDS) until = awardsUntil();
    const inAsk = (ph === PHASE.ASK || ph === PHASE.REVEAL) && s.ask;
    return {
      proto: PROTO,
      bank: bankId,
      seed: s.code + '#' + s.game,
      title: TITLE,
      phase: ph,
      at: s.at,
      until,
      step: s.step,
      settings: { length: s.settings.length, auto: s.settings.auto, cats: s.settings.cats.slice() },
      players,
      round: roundInfo(),
      vote: ph === PHASE.VOTE && s.vote ? copy(s.vote) : null,
      ask: inAsk ? { step: s.ask.step, id: s.ask.id, startsAt: s.ask.startsAt, endsAt: s.ask.endsAt } : null,
      reveal: ph === PHASE.REVEAL && s.reveal ? copy(s.reveal) : null,
      wager: s.final && s.wager && (ph === PHASE.WAGER || ph === PHASE.ASK || ph === PHASE.REVEAL) ? copy(s.wager) : null,
      awards: ph === PHASE.AWARDS || ph === PHASE.PODIUM ? copy(s.awards || []) : null,
      awardNo: ph === PHASE.AWARDS ? s.awardNo : ph === PHASE.PODIUM ? (s.awards || []).length : 0,
      podium: ph === PHASE.PODIUM ? (s.podium || []).slice() : null,
      game: s.game,
      pausing: s.pausing === true,
      pause: ph === PHASE.PAUSE && s.pause
        ? { from: s.pause.from, done: s.asked.length, of: playAll() ? Math.max(s.asked.length, questionCount(questions, s.settings.cats)) : null }
        : null,
    };
  }

  function refresh() {
    let next;
    try {
      next = buildPublic();
    } catch (e) {
      return;
    }
    const str = JSON.stringify(next);
    if (str === pubStr && pub) return;
    pub = next;
    pubStr = str;
    subs.slice().forEach((fn) => {
      try {
        fn();
      } catch (e) {
        /* en abonnent må ikke vælte motoren */
      }
    });
  }

  function guarded(fn) {
    try {
      fn();
    } catch (e) {
      // Motoren må aldrig kaste ud i UI'et. (Bør ikke ske; testene leder efter det.)
      if (typeof console !== 'undefined' && console.error) console.error('engine:', e);
    }
    try {
      advance();
    } catch (e) {
      if (typeof console !== 'undefined' && console.error) console.error('engine:', e);
    }
    refresh();
  }

  // --------------------------------------------------------------------------
  // API
  // --------------------------------------------------------------------------
  const engine = {
    public() {
      if (!pub) refresh();
      return pub;
    },

    sync(docs, meta) {
      guarded(() => {
        const m = isObj(meta) ? meta : {};
        const list = [];
        if (Array.isArray(docs)) docs.forEach((d) => isObj(d) && list.push([d.pid, d]));
        else if (isObj(docs)) Object.keys(docs).forEach((k) => isObj(docs[k]) && list.push([isStr(docs[k].pid) ? docs[k].pid : k, docs[k]]));
        // Nye spillere i ankomstrækkefølge (så farver og rækkefølge bliver rigtige).
        list.sort((a, b) => (isNum(a[1].joinedAt) ? a[1].joinedAt : 0) - (isNum(b[1].joinedAt) ? b[1].joinedAt : 0));
        ctlQueue = [];
        list.forEach((x) => {
          try {
            ingest(x[0], x[1]);
          } catch (e) {
            /* ét dårligt dokument må ikke stoppe resten */
          }
        });
        const queued = ctlQueue;
        ctlQueue = null;
        if (Array.isArray(m.gone)) m.gone.forEach((pid) => isStr(pid) && removePlayer(pid));
        if (isNum(m.polledAt) && m.polledAt > s.polledAt) s.polledAt = m.polledAt;
        awaitSync = false; // indbakken er læst: nu må tidsfristerne gælde igen
        // Først frem i tiden med de nye svar (så et "Videre" ikke lukker før svarene er talt med) …
        advance();
        // … så værtens fjernbetjening, i den rækkefølge den kom.
        queued.forEach((c) => runCommand(c.cmd, c.arg));
      });
    },

    tick() {
      guarded(() => {});
    },

    command(cmd, arg) {
      guarded(() => runCommand(cmd, arg));
    },

    subscribe(fn) {
      if (typeof fn !== 'function') return () => {};
      subs.push(fn);
      return () => {
        const i = subs.indexOf(fn);
        if (i !== -1) subs.splice(i, 1);
      };
    },

    drain() {
      const out = events;
      events = [];
      return out;
    },

    view() {
      const ph = s.phase;
      const inAsk = (ph === PHASE.ASK || ph === PHASE.REVEAL) && s.ask;
      const players = {};
      playerList().forEach((p) => {
        players[p.pid] = { joinedAt: p.joinedAt, seenAt: p.seenAt, order: p.order, fx: p.fx, jokerRound: p.jokerRound };
      });
      return {
        phase: ph,
        step: s.step,
        question: inAsk ? getQ(s.ask.id) : null,
        answered: ph === PHASE.ASK || ph === PHASE.REVEAL ? Object.keys(s.answers) : [],
        voted: ph === PHASE.VOTE ? Object.keys(s.votes) : [],
        wagered: s.final ? Object.keys(s.wagers) : [],
        wagers: s.final ? copy(s.wagers) : {},
        jokers: ph === PHASE.ROUND ? Object.keys(s.liveJokers) : s.roundJokers.slice(),
        history: copy(s.history),
        final: s.finalId ? { id: s.finalId, cat: (getQ(s.finalId) || {}).cat || null } : null,
        roundIds: s.roundIds.slice(),
        played: s.played.slice(),
        tiebreak: ph === PHASE.VOTE ? s.tiebreak : null,
        pollAfter: ph === PHASE.ASK && s.ask && !fastClose() ? s.ask.endsAt + TIMING.GRACE : null,
        revealMs: ph === PHASE.REVEAL ? s.revealMs || DEFAULT_REVEAL : null,
        players,
      };
    },

    snapshot() {
      return copy(s);
    },

    usedIds() {
      return s.used.slice();
    },
  };

  // Et gemt spil, der åbnes igen, venter på værten i stedet for at køre videre af sig selv.
  if (restored && o.pauseOnRestore === true) enterPause();
  refresh();
  return engine;
}
