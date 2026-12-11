// ============================================================================
// TOASTMASTERENS REPLIKKER — én kort, lun og drilsk sætning til storskærmen.
// Ren logik (ingen DOM): kører i browseren og i Node.
//
//   import { toast } from './game/lines.js';
//   toast('reveal', { state, view, q, seed })  → 'Kun Bedste vidste det. Selvfølgelig.'
//
// kind: 'lobby' | 'intro' | 'vote' | 'round' | 'reveal' | 'scores' | 'wager' | 'final'
//       | 'awards' | 'podium'
//   state  PublicState (engine.public())
//   view   engine.view() (bruges til historikken: hvad er sket tidligere i spillet)
//   q      spørgsmålet (valgfrit)
//   seed   frø (standard: state.seed)
//
// Valget er deterministisk: samme situation + samme frø → samme replik. Inden for ét spil
// gentages en replik ikke, før alle varianter for situationen er brugt: replikkerne for en
// situation blandes med frøet, og der tages nr. k, hvor k = hvor mange gange situationen
// allerede er indtruffet i spillet (regnet ud fra historikken, ikke fra en skjult hukommelse).
// ============================================================================

import { shuffledIndices } from '../lib/rng.js';
import { num } from '../lib/format.js';
import { CATEGORY_BY_ID } from '../../data/categories.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

// ----------------------------------------------------------------------------
// Replikkerne. {navn} m.fl. udfyldes af fill(). Ingen emoji, ingen ondskab.
// ----------------------------------------------------------------------------
export const LINES = {
  lobby: {
    waiting: [
      'Bordet er dækket. Nu mangler vi bare gæsterne.',
      'Find mobilen frem. Ja, også dig i sofaen.',
      'Scan koden – det gør ikke ondt.',
      'Champagnen er kold, og quizzen er klar. Hvor bliver I af?',
      'Den første på mobilen får æren. Og intet andet.',
      'Skærmen venter. Den har god tid. Det har champagnen ikke.',
    ],
    few: [
      '{navn} er her allerede. Resten leder vist efter opladeren.',
      '{navn} var først. Det tæller ikke, men det er noteret.',
      'Velkommen, {navn}. Gør dig godt tilpas, de andre kommer nok.',
      '{navn} er klar. Der er plads til flere ved bordet.',
      '{navn} har fundet mobilen. Imponerende for en nytårsaften.',
      'Så er vi i gang med at samle holdet. {navn} er med!',
    ],
    many: [
      '{antal} er klar. Det bliver en tæt aften.',
      'Fuldt hus! Nu mangler vi kun, at værten trykker start.',
      '{antal} kloge hoveder. Lad os se, hvor kloge.',
      'Der er mere mobil end menneske herinde nu. Perfekt.',
      '{antal} spillere – og kun én kan blive årets quizmester.',
      'Holdet er samlet. {navn} kom sidst, men det glemmer vi.',
    ],
  },
  intro: {
    main: [
      'Velkommen til året, der gik. Hold godt fast i glasset.',
      'Godt nytår på forskud. Nu skal vi se, hvem der fulgte med.',
      'Et år i spørgsmål. Nogle af dem kan I faktisk svare på.',
      'Mobilerne frem, ryggen rank. Nu går det løs.',
      'Husk: det er bare for sjov. Indtil man taber.',
      'I aften finder vi ud af, hvem der læste nyhederne.',
    ],
    none: [
      'Ingen mobiler i aften – så råber vi bare svarene.',
      'Oplæser-udgaven: værten styrer, I gætter højt.',
      'Uden mobiler, med stemmer. Råb, når I ved det.',
      'Svarene kommer på skærmen. Æren går til den, der råber først.',
      'Klassisk quiz-stil i aften: hoveder, ikke mobiler.',
      'Værten tager rattet. I tager æren.',
    ],
  },
  vote: {
    open: [
      'Stem på mobilen. Demokrati er også for sjov.',
      'Hvilket emne får din sidemand til at svede?',
      'Vælg med omhu. Eller med maven.',
      'Afstemningen er åben. Valgfusk opdages ikke, men frarådes.',
      'Hvad ved I mest om? Ærlige svar, tak.',
      'Stem nu – ellers bestemmer de andre.',
    ],
    winner: [
      'Folket har talt: {kategori}.',
      '{kategori} vandt. Håber I har læst på lektien.',
      'Det blev {kategori}. Nogen jubler, andre sveder.',
      'Valget er afgjort: {kategori}. Ingen omtælling.',
      'Så blev det {kategori}. Ret ryggen.',
      'Og vinderen er … {kategori}. Overraskende for nogen.',
    ],
    tiebreak: [
      'Stemmelighed! {navn} sidder sidst og afgør det. Sådan er reglerne.',
      'Dødt løb – så bestemmer sidstepladsen. Værsgo, {navn}.',
      'Lige mange stemmer. {navn} får det sidste ord. Nyd magten.',
      'Stemmelighed, og {navn} har vetoret. Livet er retfærdigt i aften.',
      'Når stemmerne står lige, bestemmer den bagerste. {navn} har valgt.',
      'Sidstepladsen afgør! {navn} tog beslutningen.',
    ],
    host: [
      'Værten vælger. Tryk på emnets nummer.',
      'Hvad skal det være? Værten bestemmer.',
      'Værten har ordet. Og fjernbetjeningen.',
      'Vælg med hjertet. Vi skal nok få brug for hjernen bagefter.',
      'Rummet stemmer med råb, værten trykker.',
      'Hvilket emne vil I helst undgå? Sig det lige til værten.',
    ],
  },
  round: {
    first: [
      'Første runde: {kategori}. Varm op, hjerne.',
      'Vi lægger ud med {kategori}. Blidt, forhåbentlig.',
      '{kategori} åbner ballet. Alle starter på nul.',
      'Runde et. Ingen har dummet sig endnu.',
      'Nu gælder det. {kategori} først.',
      'Første kategori er {kategori}. Det var jer, der valgte.',
    ],
    middle: [
      'Runde {nr}: {kategori}. Nu skal der hentes point.',
      '{kategori}. Overvej jokeren – eller lad være.',
      'Runde {nr} af {af}. Det er nu, man rykker.',
      '{kategori}. Sidste chance for at sige, man ikke fulgte med.',
      'Ny runde, nye muligheder. {kategori}.',
      '{kategori} – sæt jokeren, hvis du tør.',
    ],
    last: [
      'Sidste runde: {kategori}. Så kommer Midnatsfinalen.',
      'Det er nu eller aldrig. {kategori}.',
      'Sidste runde før finalen. Har du jokeren endnu?',
      '{kategori} som det sidste. Gem ikke jokeren til næste år.',
      'Finalen venter. Først {kategori}.',
      'Sidste runde. Alt kan stadig ske. Næsten alt.',
    ],
  },
  reveal: {
    empty: [
      'Facit står på skærmen. Hvem råbte rigtigt?',
      'Der er svaret. Hånden op, hvis du vidste det.',
      'Facit! Point gives efter ære og samvittighed.',
      'Så ved vi det. Nogen vidste det vist i forvejen.',
      'Der var svaret. Ingen sure miner.',
      'Det var det. Næste!',
    ],
    silence: [
      'Ingen svarede. Er mobilerne faldet i søvn?',
      'Total stilhed. Respekt for den kollektive tænkepause.',
      'Ingen svar. Måske var spørgsmålet for godt.',
      'Uret vandt den her. Klart og tydeligt.',
      'Ingen turde. Det noterer vi os.',
      'Ikke ét svar. Så har vi da noget at snakke om.',
    ],
    allRight: [
      'Alle rigtige. Det var vist for nemt.',
      'Fuldt hus! I er for kloge til jeres eget bedste.',
      'Alle havde den. Quizmasteren skammer sig lidt.',
      'Hundrede procent. Det sker ikke tit.',
      'Alle rigtige – nu bliver det næste svært.',
      'Enighed på tværs af bordet. Det er nytårsmagi.',
    ],
    noneRight: [
      'Ingen rigtige. Vi taler ikke mere om det.',
      'Ikke én. Vi lader, som om det aldrig skete.',
      'Ingen rigtige. Det var også et grimt spørgsmål.',
      'Nul rigtige. Til gengæld var der stor fantasi.',
      'Ingen vidste det. Nu ved I det.',
      'Det spørgsmål vandt. Vi andre tabte.',
    ],
    closeButNo: [
      'Ingen ramte plet, men nogen var tæt på.',
      'Tæt på. Altså … ikke rigtig tæt.',
      'Ingen fuld plet, men et par pæne forsøg.',
      'Ingen helt rigtige. Der er point for næsten.',
      'I kredsede om det. Ingen landede.',
      'Det var tæt. Ikke tæt nok, men tæt.',
    ],
    onlyOne: [
      'Kun {navn} vidste det. Selvfølgelig.',
      '{navn} er den eneste. Lad os give et bifald.',
      'Kun {navn}. Resten af bordet må lige sunde sig.',
      'Én rigtig – og det var {navn}. Hatten af.',
      '{navn} alene mod resten. {navn} vandt.',
      'Kun {navn} havde den. Hvem har læst avis?',
    ],
    newLeader: [
      '{navn} fører. Nyd det, mens det varer.',
      'Nyt navn i front: {navn}. Kronen klæder.',
      '{navn} overtager føringen. Pas på – det er koldt deroppe.',
      'Vi har en ny fører: {navn}.',
      '{navn} snupper førstepladsen. De andre tager det pænt.',
      'Føringen skifter hænder. Nu er det {navn}.',
    ],
    jokerWin: [
      'Jokeren gav pote for {navn}. Dobbelt op!',
      '{navn} satte jokeren rigtigt. Det kalder man timing.',
      'Jokeren arbejder for {navn}. Det svinger.',
      '{navn} og jokeren: et godt makkerpar.',
      'Dobbelt op til {navn}. Jokeren var godt givet ud.',
      'Kloge {navn}. Jokeren betaler sig.',
    ],
    jokerFail: [
      'Jokeren gav bagslag for {navn}. Dobbelt op af ingenting.',
      'Av, {navn}. Jokeren var ikke med dig her.',
      'Dobbelt nul er stadig nul, {navn}.',
      '{navn} satte jokeren – spørgsmålet var ligeglad.',
      'Jokeren holdt pause lige dér, {navn}. Ærgerligt.',
      'Sådan kan det gå, {navn}. Næste spørgsmål!',
    ],
    streak: [
      '{navn} har {n} i træk. Nogen er varm i aften.',
      '{n} rigtige i træk til {navn}. Er det held eller bare talent?',
      '{navn} kører på stimen: {n} i træk.',
      'Stime! {navn} har {n} rigtige i træk.',
      '{navn} er i zonen. {n} i træk.',
      'Nogen stopper {navn}? {n} rigtige i træk.',
    ],
    mostlyWrong: [
      'De fleste gik galt i byen. Det er tilladt i aften.',
      'Langt de fleste forkert. Spørgsmålet var en drilsk en.',
      'Et flertal tog fejl. Det kalder man demokrati.',
      'Mange forkerte. Vi skyder skylden på bølgerne.',
      'Kun få fik den. Resten må tage revanche.',
      'Flere forkerte end rigtige. Det var også i år.',
    ],
    tight: [
      'Tæt løb i toppen: {a} og {b} er næsten lige.',
      '{a} og {b} skilles af en hårsbredde.',
      'Der er kun {diff} point mellem {a} og {b}.',
      'Det er tæt i toppen. {a} ånder {b} i nakken.',
      '{a} mod {b}. Det her bliver spændende.',
      'Toppen er åben. {a} og {b} er side om side.',
    ],
    soloRight: [
      'Rigtigt! {navn} er i topform.',
      'Klokkerent, {navn}.',
      'Sådan, {navn}. Pletskud.',
      '{navn} vidste det. Selvfølgelig.',
      'Der sad den, {navn}.',
      'Rigtigt igen. {navn} har læst på lektien.',
    ],
    soloWrong: [
      'Ikke helt, {navn}. Næste er din.',
      'Av. Den sad ikke, {navn}.',
      'Ved siden af, {navn}. Det sker for de bedste.',
      'Godt gættet, {navn}. Forkert, men godt gættet.',
      'Den gik lige forbi. Op igen, {navn}.',
      'Det var en svær en. Det siger vi i hvert fald.',
    ],
    mixed: [
      '{rigtige} af {antal} havde den. Ikke helt dårligt.',
      'Den delte vandene: {rigtige} af {antal} havde den.',
      'Nogen vidste det, andre gættede. Sådan skal det være.',
      '{rigtige} af {antal} fik den. Resten tager den næste.',
      'Halvt klogt, halvt sjovt. Fint nok.',
      'Lidt til hver. Videre!',
    ],
  },
  scores: {
    solo: [
      '{navn} har {point} point. Konkurrencen er til at overskue.',
      '{point} point til {navn}. Rekorden lurer.',
      'Ensom i toppen: {navn} med {point} point.',
      '{navn} fører. Og er sidst. Begge dele med stil.',
      '{point} point. {navn} slår sig selv igen.',
      'Det går godt, {navn}. {point} point indtil videre.',
    ],
    tight: [
      'Tæt løb: kun {diff} point mellem {a} og {b}.',
      '{a} fører – men {b} er lige bagved.',
      'Det er helt åbent i toppen. {a} og {b} er side om side.',
      '{diff} point skiller {a} fra {b}. Det er ingenting.',
      'Spændingen stiger. {a} fører med en næsetip.',
      '{b} ånder {a} i nakken.',
    ],
    runaway: [
      '{navn} er stukket af. {diff} point foran.',
      '{navn} fører stort. Der skal ske noget i finalen.',
      '{diff} point ned til nr. 2. {navn} kan næsten ånde lettet op.',
      '{navn} kører sit eget løb. Resten kæmper om sølvet.',
      'Kan nogen stoppe {navn}? {diff} point er mange.',
      '{navn} er langt foran. Men husk: Midnatsfinalen.',
    ],
    leader: [
      '{navn} fører. Nyd det, mens det varer.',
      '{navn} på førstepladsen – {diff} point foran.',
      'Kronen sidder på {navn}. Indtil videre.',
      '{navn} fører med {diff} point. Det kan nås.',
      'Det er {navn}, der skal slås.',
      '{navn} i front. Resten har en plan. Forhåbentlig.',
    ],
    last: [
      '{sidst} er sidst – og har hele finalen at tage revanche i.',
      'Op med humøret, {sidst}. Står stemmerne lige, er det dig, der bestemmer.',
      '{sidst} har mest at vinde. Det er da også noget.',
      'Bunden er et godt sted at tage sats fra, {sidst}.',
      'Kom så, {sidst}! Comebacks er årets tema.',
      '{sidst} varmer bare op. Det tror vi på.',
    ],
    toFinal: [
      'Runderne er slut. Nu venter Midnatsfinalen.',
      '{navn} fører ind i finalen. Men alt kan ske.',
      'Sidste stilling før finalen. Tænk over din indsats.',
      'Klokken nærmer sig tolv. Finalen venter.',
      'Det er nu, det afgøres. Midnatsfinalen er næste.',
      'Stillingen er klar – men finalen kan vende alt.',
    ],
  },
  wager: {
    main: [
      'Sats med hjertet. Eller med hjernen.',
      'Alt ind? Halvdelen? Det er nu, man viser, hvem man er.',
      'Klokken er næsten tolv. Sats klogt.',
      'Rigtigt svar: du vinder indsatsen. Forkert: den ryger.',
      'Det er ikke frækt at satse det hele. Bare modigt.',
      'Her bliver årets quizmester kåret. Sats nu.',
    ],
    leader: [
      '{navn} fører – men tør {navn} satse?',
      'Nu skal {navn} forsvare føringen.',
      'Alle jagter {navn}. Sats derefter.',
      'Kan nogen indhente {navn}? Kun med en modig indsats.',
      '{navn} fører. Én forkert, og det hele vælter.',
      '{navn} på toppen. Hvor meget tør resten satse?',
    ],
  },
  final: {
    allWon: [
      'Alle havde finalen rigtig. Godt gået, hele bordet.',
      'Finalen var ingen sag. Alle vandt deres indsats.',
      'Fuldt hus i finalen. Så afgør indsatsen alt.',
      'Alle rigtige i finalen – det var flot.',
      'Ingen faldt i finalen. Respekt.',
      'Alle vandt indsatsen. Nu tæller modet.',
    ],
    allLost: [
      'Ingen havde finalen. Til gengæld var I modige.',
      'Finalen vandt over alle. Det var en grim en.',
      'Ingen rigtige i finalen. Indsatserne er væk.',
      'Alle tabte indsatsen. Det kalder vi solidaritet.',
      'Ikke én havde den. Så vinder den, der satsede mindst.',
      'Finalen bed fra sig. Hele bordet blev bidt.',
    ],
    newLeader: [
      'Finalen vendte det hele! {navn} snupper sejren.',
      'Midnatsdrama: {navn} går forbi i sidste sekund.',
      '{navn} satsede og vandt. Sådan vinder man en quiz.',
      'Føringen skiftede i finalen. {navn} er på toppen.',
      'Hvem havde set det komme? {navn} fører nu.',
      'Det var finalen, der afgjorde det. Tillykke, {navn}.',
    ],
    holds: [
      '{navn} holdt stand. Nerver af stål.',
      '{navn} var i front før finalen og er det stadig.',
      'Ingen kom forbi {navn}. Fortjent.',
      '{navn} bevarer føringen. Godt kæmpet, alle sammen.',
      'Føringen holdt. {navn} kan ånde lettet op.',
      '{navn} er stadig på toppen. Det var tæt på at gå galt.',
    ],
  },
  awards: {
    main: [
      'Og nu: årets priser. Ingen takketaler, tak.',
      'Priserne uddeles. Alle er vindere. Næsten.',
      'Tid til hæder og ære. Mest ære.',
      'Årets priser. Juryen har været grundig.',
      'Nogen skal hyldes. Her kommer de.',
      'Prisuddeling! Klap venligst for alle.',
    ],
  },
  podium: {
    main: [
      'Årets quizmester 2026 hedder {navn}.',
      '{navn} vandt. Resten vandt en hyggelig aften.',
      'Tillykke, {navn}! Kronen er din – til næste år.',
      '{navn} tager sejren. Skål!',
      'Klokken slår, og {navn} er quizmester.',
      'Hurra for {navn}! Og hurra for alle andre.',
    ],
    solo: [
      '{navn} vandt. Konkurrencen var overkommelig.',
      'Quizmester: {navn}. Ingen protester.',
      'Tillykke, {navn}! En sejr er en sejr.',
      '{navn} på toppen. Og i bunden. Godt nytår!',
      '{navn} slog alle. Alle var {navn}.',
      'Skål, {navn}. Godt spillet.',
    ],
    empty: [
      'Godt nytår! Tak fordi I spillede med.',
      'Det var det. Godt nytår, alle sammen!',
      'Quizzen er slut. Nytåret kan begynde.',
      'Tak for i aften. Skål og godt nytår!',
      'Slut, færdig, champagne. Godt nytår!',
      'Godt nytår! Ses vi til næste år?',
    ],
  },
};

// ----------------------------------------------------------------------------
// Hjælpere
// ----------------------------------------------------------------------------

/** Udfyld {felter}. Ukendte felter bliver til tom streng (aldrig "undefined"). */
export function fill(tpl, data) {
  const d = data || {};
  const out = String(tpl).replace(/\{([a-zæøå]+)\}/g, (m, k) => {
    const v = d[k];
    return v === undefined || v === null ? '' : String(v);
  });
  return out.replace(/\s+/g, ' ').replace(/\s+([.,!?])/g, '$1').trim();
}

/** Vælg nr. k i en med frøet blandet rækkefølge (ingen gentagelser før alle er brugt). */
function choose(list, key, k) {
  if (!list || !list.length) return '';
  const order = shuffledIndices(list.length, key);
  const i = ((k % list.length) + list.length) % list.length;
  return list[order[i]];
}

function nameMap(state) {
  const m = {};
  (state && Array.isArray(state.players) ? state.players : []).forEach((p) => {
    m[p.pid] = p.name;
  });
  return m;
}

/** Spillere sorteret efter score (faldende), med navn. */
function standings(state) {
  return (state && Array.isArray(state.players) ? state.players.slice() : []).sort((a, b) => b.score - a.score);
}

function uniqueTop(scores) {
  const pids = Object.keys(scores);
  if (!pids.length) return null;
  let best = null;
  let tie = false;
  pids.forEach((pid) => {
    if (best === null || scores[pid] > scores[best]) {
      best = pid;
      tie = false;
    } else if (scores[pid] === scores[best]) tie = true;
  });
  return tie || scores[best] <= 0 ? null : best;
}

/**
 * Situationen efter hvert spørgsmål i historikken (til k = hvor mange gange den er sket før).
 * Regner score og stimer op undervejs ud fra historikken (pts pr. spørgsmål).
 * @returns {Array<{key:string, data:Object}>}
 */
export function revealSituations(history, names) {
  const nm = names || {};
  const scores = {};
  const streaks = {};
  const out = [];
  (history || []).forEach((h) => {
    const res = (h && h.results) || {};
    const pids = Object.keys(res);
    const leaderBefore = uniqueTop(scores);
    pids.forEach((pid) => {
      if (!(pid in scores)) scores[pid] = 0;
      if (!(pid in streaks)) streaks[pid] = 0;
      const r = res[pid] || {};
      scores[pid] += isNum(r.pts) ? r.pts : 0;
      if (!h.final) streaks[pid] = r.correct ? streaks[pid] + 1 : 0;
    });
    const n = pids.length;
    const answered = pids.filter((pid) => res[pid] && res[pid].value !== null && res[pid].value !== undefined).length;
    const right = pids.filter((pid) => res[pid] && res[pid].correct);
    const maxAcc = pids.reduce((m, pid) => Math.max(m, (res[pid] && res[pid].acc) || 0), 0);
    const leaderNow = uniqueTop(scores);
    const nameOf = (pid) => nm[pid] || 'En gæst';
    let s;
    if (h.final) {
      const won = pids.filter((pid) => res[pid] && res[pid].pts > 0).length;
      const lost = pids.filter((pid) => res[pid] && res[pid].pts < 0).length;
      if (n && right.length === n) s = { key: 'allWon', data: {} };
      else if (n && right.length === 0) s = { key: 'allLost', data: { won, lost } };
      else if (leaderNow && leaderNow !== leaderBefore) s = { key: 'newLeader', data: { navn: nameOf(leaderNow) } };
      else if (leaderNow) s = { key: 'holds', data: { navn: nameOf(leaderNow) } };
      else s = { key: 'allLost', data: {} };
      s.final = true;
      out.push(s);
      return;
    }
    if (n === 0) s = { key: 'empty', data: {} };
    else if (answered === 0) s = { key: 'silence', data: {} };
    else if (n === 1) s = { key: right.length ? 'soloRight' : 'soloWrong', data: { navn: nameOf(pids[0]) } };
    else if (right.length === n) s = { key: 'allRight', data: {} };
    else if (right.length === 0) s = { key: maxAcc >= 0.5 ? 'closeButNo' : 'noneRight', data: {} };
    else if (n >= 3 && right.length === 1) s = { key: 'onlyOne', data: { navn: nameOf(right[0]) } };
    else if (leaderNow && leaderNow !== leaderBefore && leaderBefore !== null) s = { key: 'newLeader', data: { navn: nameOf(leaderNow) } };
    else {
      const jokers = pids.filter((pid) => res[pid] && res[pid].joker);
      const maxPts = pids.reduce((m, pid) => Math.max(m, (res[pid] && res[pid].pts) || 0), 0);
      const jFail = jokers.filter((pid) => res[pid].pts === 0 && res[pid].value !== null);
      const jWin = jokers.filter((pid) => res[pid].pts > 0 && res[pid].pts === maxPts);
      let streakPid = null;
      pids.forEach((pid) => {
        if (res[pid] && res[pid].correct && streaks[pid] >= 3 && (!streakPid || streaks[pid] > streaks[streakPid])) streakPid = pid;
      });
      const ranked = pids.slice().sort((a, b) => scores[b] - scores[a]);
      const diff = ranked.length >= 2 ? scores[ranked[0]] - scores[ranked[1]] : Infinity;
      if (jWin.length) s = { key: 'jokerWin', data: { navn: nameOf(jWin[0]) } };
      else if (jFail.length) s = { key: 'jokerFail', data: { navn: nameOf(jFail[0]) } };
      else if (streakPid) s = { key: 'streak', data: { navn: nameOf(streakPid), n: streaks[streakPid] } };
      else if (n >= 4 && right.length / n <= 0.3) s = { key: 'mostlyWrong', data: {} };
      else if (diff < 200 && scores[ranked[0]] > 0) s = { key: 'tight', data: { a: nameOf(ranked[0]), b: nameOf(ranked[1]), diff: num(diff) } };
      else s = { key: 'mixed', data: { rigtige: right.length, antal: n } };
    }
    out.push(s);
  });
  return out;
}

function countBefore(list, idx, key) {
  let k = 0;
  for (let i = 0; i < idx; i += 1) if (list[i].key === key) k += 1;
  return k;
}

// ----------------------------------------------------------------------------
// Situationen pr. kind → { group, key, data, k }
// ----------------------------------------------------------------------------
function situation(kind, o) {
  const state = o.state || {};
  const view = o.view || {};
  const players = standings(state);
  const n = players.length;
  const names = nameMap(state);
  const round = state.round || null;
  const catName = (id) => (id && CATEGORY_BY_ID[id] ? CATEGORY_BY_ID[id].name : 'kategorien');

  switch (kind) {
    case 'lobby': {
      if (!n) return { group: 'lobby', key: 'waiting', data: {}, k: 0 };
      // I lobbyen har alle 0 point, så listen står i ankomstrækkefølge: først = den første, sidst = den nyeste.
      const who = n <= 3 ? state.players[0] : state.players[n - 1];
      return { group: 'lobby', key: n <= 3 ? 'few' : 'many', data: { navn: who.name, antal: n }, k: n };
    }
    case 'intro':
      return { group: 'intro', key: n ? 'main' : 'none', data: {}, k: (state.game || 1) - 1 };
    case 'vote': {
      const v = state.vote || {};
      const k = round ? round.no - 1 : 0;
      if (v.winner && view.tiebreak && names[view.tiebreak]) return { group: 'vote', key: 'tiebreak', data: { navn: names[view.tiebreak] }, k };
      if (v.winner) return { group: 'vote', key: 'winner', data: { kategori: catName(v.winner) }, k };
      return { group: 'vote', key: n ? 'open' : 'host', data: {}, k };
    }
    case 'round': {
      const no = round ? round.no : 1;
      const of = round ? round.of : 1;
      const key = no <= 1 ? 'first' : no >= of ? 'last' : 'middle';
      return { group: 'round', key, data: { kategori: catName(round && round.cat), nr: no, af: of }, k: no - 1 };
    }
    case 'reveal':
    case 'final': {
      const hist = Array.isArray(view.history) ? view.history : [];
      const step = state.reveal ? state.reveal.step : null;
      let idx = hist.length - 1;
      if (step !== null) {
        for (let i = hist.length - 1; i >= 0; i -= 1) {
          if (hist[i].step === step) {
            idx = i;
            break;
          }
        }
      }
      if (idx < 0) return { group: 'reveal', key: n ? 'mixed' : 'empty', data: { rigtige: 0, antal: n }, k: 0 };
      const sits = revealSituations(hist.slice(0, idx + 1), names);
      const s = sits[idx];
      if (s.final) return { group: 'final', key: s.key, data: s.data, k: 0 };
      return { group: 'reveal', key: s.key, data: s.data, k: countBefore(sits, idx, s.key) };
    }
    case 'scores': {
      const k = round ? round.no - 1 : 0;
      if (n === 1) return { group: 'scores', key: 'solo', data: { navn: players[0].name, point: num(players[0].score) }, k };
      if (!n) return { group: 'reveal', key: 'empty', data: {}, k };
      const diff = players[0].score - players[1].score;
      const data = { navn: players[0].name, a: players[0].name, b: players[1].name, diff: num(diff), sidst: players[n - 1].name };
      if (round && round.no >= round.of) return { group: 'scores', key: 'toFinal', data, k: 0 };
      if (diff < 300) return { group: 'scores', key: 'tight', data, k };
      if (diff >= 2500) return { group: 'scores', key: 'runaway', data, k };
      return { group: 'scores', key: k % 2 === 1 && n >= 3 ? 'last' : 'leader', data, k };
    }
    case 'wager': {
      if (n >= 2 && players[0].score > players[1].score) return { group: 'wager', key: 'leader', data: { navn: players[0].name }, k: 0 };
      return { group: 'wager', key: 'main', data: {}, k: 0 };
    }
    case 'awards':
      return { group: 'awards', key: 'main', data: {}, k: 0 };
    case 'podium': {
      const pid = state.podium && state.podium[0];
      const name = pid ? names[pid] : n ? players[0].name : null;
      if (!name) return { group: 'podium', key: 'empty', data: {}, k: 0 };
      return { group: 'podium', key: n === 1 ? 'solo' : 'main', data: { navn: name }, k: 0 };
    }
    default:
      return { group: 'intro', key: 'main', data: {}, k: 0 };
  }
}

/**
 * Én replik til situationen.
 * @param {string} kind
 * @param {{ state?: Object, view?: Object, q?: Object, seed?: string }} [o]
 * @returns {string}
 */
export function toast(kind, o) {
  const opts = o || {};
  const state = opts.state || {};
  const seed = String(opts.seed !== undefined && opts.seed !== null ? opts.seed : state.seed || '');
  let s;
  try {
    s = situation(kind, opts);
  } catch (e) {
    s = { group: 'intro', key: 'main', data: {}, k: 0 };
  }
  const group = LINES[s.group] || LINES.intro;
  const list = group[s.key] || group[Object.keys(group)[0]];
  const tpl = choose(list, seed + '|' + s.group + '|' + s.key, s.k);
  const out = fill(tpl, s.data);
  return out || 'Skål!';
}
