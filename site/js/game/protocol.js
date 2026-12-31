// ============================================================================
// PROTOKOLLEN mellem storskærmen (værten) og mobilerne.
//
// Storskærmen er sandheden: den kører spillet og skriver en PublicState til
// serveren. Mobilerne poller den og tegner sig selv ud fra den. Mobilerne
// skriver kun deres egne PlayerInputs, som storskærmen henter ("inbox").
// Serveren er dum opbevaring (se server/room-logic.mjs).
//
// Denne fil er kontrakten. Ændr den kun, hvis både js/game/engine.js,
// js/tv/** og js/phone/** følger med.
// ============================================================================

export const PROTO = 1;

/** Spillets faser. Værdien er den streng, der står i PublicState.phase. */
export const PHASE = Object.freeze({
  LOBBY: 'lobby',     // venter på spillere
  INTRO: 'intro',     // velkomst + regler på 9 sekunder
  VOTE: 'vote',       // spillerne stemmer om næste kategori
  ROUND: 'round',     // rundeintro: kategorien præsenteres, jokere kan sættes
  ASK: 'ask',         // et spørgsmål er i gang
  REVEAL: 'reveal',   // facit + point for spørgsmålet
  SCORES: 'scores',   // stillingen efter en runde
  WAGER: 'wager',     // Midnatsfinalen: spillerne satser point
  AWARDS: 'awards',   // årets priser uddeles
  PODIUM: 'podium',   // top 3 + fyrværkeri. Spillet er slut.
  PAUSE: 'pause',     // værten holder pause: spillet er gemt og venter på "Fortsæt"
});

/** Varigheder i millisekunder. */
export const TIMING = Object.freeze({
  LEAD_IN: 4000,       // fra et spørgsmål annonceres, til uret starter (dækker over polling-forsinkelse)
  INTRO: 9000,
  VOTE: 12000,
  VOTE_RESULT: 3500,   // vinderkategorien vises, før runden starter
  ROUND_INTRO: 9000,   // joker-vinduet
  FACT: 7000,          // faktaboks + point, efter svarformens egen afsløring (mechanic.revealMs)
  SCORES: 10000,
  WAGER: 20000,
  AWARD_EACH: 5500,
  GRACE: 900,          // ekstra tid efter deadline til at svar når frem
  AWAY_AFTER: 45000,   // en spiller, der ikke har givet lyd fra sig så længe, tæller som "væk"
});

/** Spillængder, værten kan vælge imellem. */
export const LENGTHS = Object.freeze({
  kvik: { id: 'kvik', label: 'Kvik', rounds: 3, perRound: 4, blurb: 'ca. 15 min.' },
  klassisk: { id: 'klassisk', label: 'Klassisk', rounds: 4, perRound: 5, blurb: 'ca. 30 min.' },
  stor: { id: 'stor', label: 'Stor', rounds: 6, perRound: 5, blurb: 'ca. 45 min.' },
  maraton: { id: 'maraton', label: 'Maraton', rounds: 8, perRound: 6, blurb: 'hele året – ca. 75 min.' },
  // Alle spørgsmål i de valgte kategorier. Antallet af runder regnes ud (perRound = højst så mange pr. runde).
  alt: { id: 'alt', label: 'Det hele', rounds: 0, perRound: 6, all: true, blurb: 'alle spørgsmål – hold pause undervejs' },
});

/** Pointregler. Et spørgsmål giver højst BASE + SPEED (+ stimebonus), evt. ganget med jokeren. */
export const SCORING = Object.freeze({
  BASE: 750,           // × præcision (acc 0..1)
  SPEED: 250,          // × præcision × (1 − t/T): hurtighed tæller, men kun en fjerdedel
  STREAK_FROM: 3,      // stimebonus fra og med 3. rigtige i træk
  STREAK_STEP: 50,     // +50 pr. rigtig i stimen ud over de to første
  STREAK_MAX: 200,
  JOKER_FACTOR: 2,     // jokeren fordobler rundens point
  WAGER_MIN_MAX: 500,  // i finalen må man altid satse op til 500, også selvom man har færre point
});

/** Farver, spillerne får tildelt i den rækkefølge, de kommer ind (navn = konfetti-token --c-<navn>). */
export const PLAYER_COLORS = Object.freeze([
  { name: 'red', hex: '#FF4F6D' },
  { name: 'cyan', hex: '#39C6FF' },
  { name: 'yellow', hex: '#FFD23F' },
  { name: 'green', hex: '#2EDFA3' },
  { name: 'violet', hex: '#B872FF' },
  { name: 'orange', hex: '#FF8A3D' },
  { name: 'pink', hex: '#FF6FCF' },
  { name: 'blue', hex: '#6C7BFF' },
]);

/** Avatarer, spillerne kan vælge imellem på mobilen. */
export const AVATARS = Object.freeze([
  '🥂', '🍾', '🎩', '👑', '🎆', '🧨', '🪩', '🕛', '🐟', '🦭', '🦢', '🐷',
  '🍰', '🥔', '🧀', '🌭', '🚲', '⚽', '🎸', '🛸', '🦖', '🐙', '🌶️', '🍀',
]);

export const MAX_PLAYERS = 30;
export const NAME_MAX = 14;

/** Emojier, mobilerne kan sende op på storskærmen undervejs. */
export const REACTIONS = Object.freeze(['🥂', '😂', '😱', '👏', '🔥', '🙈']);

// ----------------------------------------------------------------------------
// Typer (JSDoc). PublicState er alt, hvad en mobil ved om spillet.
// ----------------------------------------------------------------------------

/**
 * @typedef {Object} Settings
 * @property {'kvik'|'klassisk'|'stor'|'maraton'|'alt'} length
 * @property {boolean} auto      true = showet går selv videre; false = værten trykker "Videre" mellem faserne
 * @property {string[]} cats     kategori-id'er, der må spilles (alle som standard)
 */

/**
 * @typedef {Object} PlayerPublic
 * @property {string} pid
 * @property {string} name
 * @property {string} avatar     emoji
 * @property {string} color      konfetti-navn, fx 'red' (→ var(--c-red))
 * @property {number} score
 * @property {number} rank       1 = fører (delte pladser får samme tal)
 * @property {number} streak     rigtige i træk lige nu
 * @property {boolean} joker     har stadig sin joker
 * @property {boolean} away      har ikke givet lyd fra sig længe
 */

/**
 * @typedef {Object} RoundInfo
 * @property {number} no         1-baseret rundenummer
 * @property {number} of         antal runder (finalen tæller ikke med)
 * @property {string|null} cat   kategori-id (null under afstemningen, indtil vinderen er fundet)
 * @property {number} qNo        1-baseret spørgsmålsnummer i runden (0 under afstemning og rundeintro)
 * @property {number} qOf        spørgsmål i runden
 * @property {string[]} jokers   pid'er, der har sat deres joker på denne runde
 * @property {boolean} final     true i Midnatsfinalen
 */

/**
 * @typedef {Object} VoteInfo
 * @property {number} step
 * @property {string[]} options  2–3 kategori-id'er
 * @property {string|null} winner  sættes, når afstemningen er afgjort (fasen er stadig 'vote' et øjeblik)
 * @property {Object<string,string[]>|null} ballots  kat-id → pid'er (sættes sammen med winner)
 */

/**
 * @typedef {Object} AskInfo
 * @property {number} step
 * @property {string} id         spørgsmålets id i banken (mobilerne har selv banken)
 * @property {number} startsAt   server-ms: uret starter (før det: "gør dig klar")
 * @property {number} endsAt     server-ms: tiden er gået
 */

/**
 * @typedef {Object} PlayerResult
 * @property {*} value           spillerens svar (null = intet svar)
 * @property {number} acc        præcision 0..1
 * @property {boolean} correct
 * @property {string} label      kort tekst om svaret, fx "42 %", "B", "3 af 4"
 * @property {number|null} t     svartid i ms
 * @property {number} pts        point for dette spørgsmål, alt inkl. (kan være negativ i finalen)
 * @property {number} bonus      heraf stimebonus
 * @property {boolean} joker     jokeren var i spil
 * @property {number} streak     stimen efter spørgsmålet
 * @property {number} score      samlet score efter spørgsmålet
 * @property {number} rank       placering efter spørgsmålet
 * @property {number} move       ændring i placering (+2 = to pladser op)
 */

/**
 * @typedef {Object} RevealInfo
 * @property {number} step
 * @property {string} id
 * @property {Object<string,PlayerResult>} results   pid → resultat
 */

/**
 * @typedef {Object} WagerInfo
 * @property {number} step
 * @property {string} cat                     finalekategorien
 * @property {Object<string,number>} max      pid → højeste tilladte indsats
 */

/**
 * @typedef {Object} Award
 * @property {string} id       fx 'lynet'
 * @property {string} emoji
 * @property {string} title    fx 'Årets hurtigste finger'
 * @property {string} pid      vinderen
 * @property {string} text     begrundelsen, fx 'Svarede i snit på 3,2 sekunder'
 */

/**
 * @typedef {Object} PublicState
 * @property {number} proto
 * @property {string} bank       spørgsmålsbankens fingeraftryk (se game/bank.js). Passer det ikke med mobilens, genindlæser mobilen siden.
 * @property {string} seed       spillets frø, fx "KXQT#2" — bruges til ens blanding på alle enheder
 * @property {string} title      quizzens titel
 * @property {string} phase      en af PHASE
 * @property {number} at         server-ms: fasen begyndte
 * @property {number|null} until server-ms: fasen slutter af sig selv (null = venter på værten)
 * @property {number} step       tæller, der stiger hver gang spillerne skal svare på noget nyt
 * @property {Settings} settings
 * @property {PlayerPublic[]} players   sorteret efter placering
 * @property {RoundInfo|null} round
 * @property {VoteInfo|null} vote
 * @property {AskInfo|null} ask
 * @property {RevealInfo|null} reveal
 * @property {WagerInfo|null} wager
 * @property {Award[]|null} awards
 * @property {number} awardNo    hvor mange priser der er afsløret indtil nu
 * @property {string[]|null} podium   pid'er: [vinder, nr. 2, nr. 3]
 * @property {number} game       spil nr. i dette rum (1, 2, …)
 * @property {boolean} pausing   værten har bedt om pause; den begynder, når spørgsmålet er afsluttet
 * @property {{from:string, done:number, of:number|null}|null} pause
 *           kun i fasen 'pause': hvor spillet standsede, stillede spørgsmål, og hvor mange der er i alt
 *           (of er kun sat, når alle spørgsmål skal spilles)
 */

/**
 * Det, en mobil skriver til serveren. Mobilen sender ALTID hele objektet (ikke en
 * del af det), én skrivning ad gangen, og prøver igen til det lykkes. Så kan
 * intet svar gå tabt, uanset rækkefølge.
 *
 * @typedef {Object} PlayerInputs
 * @property {{step:number, value:*, t:number}} [ans]     svar på spørgsmålet med AskInfo.step; t = ms fra startsAt til låsning
 * @property {{step:number, cat:string}} [vote]           stemme i afstemningen med VoteInfo.step
 * @property {{round:number}} [joker]                     jokeren er sat på runde nr. `round` (0 = fortrudt; kan ændres, så længe fasen er 'round')
 * @property {{step:number, amount:number}} [wager]       indsats i finalen
 * @property {{id:string, kind:'rocket'|'emoji', e?:string}[]} [fx]  de seneste højst 8 effekter (id er unik pr. effekt)
 * @property {{id:string, cmd:'start'|'next'|'auto'|'length'|'again'|'pick'|'pause', arg?:*, key:string}} [ctl]
 *           fjernbetjening fra værtens mobil. `key` er rummets hostKey; storskærmen ignorerer alt andet.
 *           `next` sendes med arg = { mark: viewMark(state) } (se viewMark).
 */

/**
 * Spillerdokumentet, som storskærmen får fra serverens inbox.
 * @typedef {Object} PlayerDoc
 * @property {string} pid
 * @property {string} name
 * @property {string} avatar
 * @property {number} joinedAt   server-ms
 * @property {number} seenAt     server-ms for seneste skrivning (puls hvert 20. sekund)
 * @property {PlayerInputs} in
 */

/**
 * Mærke for "det, værten ser lige nu". Sendes med kommandoen `next` ({ mark }), så motoren kan
 * kende et forældet tryk: et dobbelttryk, eller et tryk fra en fjernbetjening, der er et par
 * sekunder bagud. Skifter ved hvert faseskift, når en afstemning afgøres, og for hver pris.
 * @param {{phase:string, step:number, at:number, vote?:({winner:(string|null)}|null), awardNo?:number}} st  PublicState
 * @returns {string}
 */
export function viewMark(st) {
  const won = st.phase === PHASE.VOTE && st.vote && st.vote.winner ? 1 : 0;
  const award = st.phase === PHASE.AWARDS ? st.awardNo || 0 : 0;
  return [st.phase, st.step, st.at, won, award].join(':');
}

/**
 * "Der sker noget"-mærke: ændrer sig, når showet rykker, nogen kommer eller går, eller værten
 * vælger noget — men IKKE når en mobil bare falder i søvn (away) eller pointene flytter sig.
 * Storskærm og mobiler bruger det til at spare kald, når showet står stille længe.
 */
export function liveMark(st) {
  if (!st) return ''; // rummet har endnu ingen tilstand (storskærmen har ikke skrevet)
  const set = st.settings || {};
  const pids = (st.players || []).map((p) => p.pid).sort().join(',');
  return [st.phase, st.step, st.at, st.game, set.length, set.auto ? 1 : 0, pids].join('|');
}

/** localStorage-nøgler (ét sted, så de ikke kolliderer). */
export const STORE = Object.freeze({
  HOST: 'nq26.host',        // storskærmens gemte spil (til genoptagelse efter genindlæsning)
  PARKED: 'nq26.parked',    // spil på pause, som er lagt til side for et nyt spil
  USED: 'nq26.used',        // id'er på spørgsmål, der har været brugt på denne enhed
  PLAYER: 'nq26.player',    // mobilens identitet pr. rum: { [code]: { pid, secret, name, avatar, hostKey? } }
  PROFILE: 'nq26.profile',  // seneste navn + avatar
  SOLO: 'nq26.solo',        // solo-fremskridt og rekorder
  PREFS: 'nq26.prefs',      // lyd til/fra m.m.
});
