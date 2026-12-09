// ============================================================================
// Mobilens mikrotekst: en lun, drilsk toastmaster. Replikkerne vælges seedet
// (spillets frø + step), så de skifter fra gang til gang, men ikke flimrer.
// ============================================================================

import { pickSeeded } from '../lib/rng.js';
import { num } from '../lib/format.js';

/** Vælg en replik fra en liste med et frø. */
export function line(list, seed) {
  return pickSeeded(list, String(seed)) || list[0];
}

export const LOBBY_SUBS = [
  'Kig op på skærmen – showet starter snart.',
  'Find et godt sted i sofaen. Showet starter snart.',
  'Hold mobilen klar. Værten trykker på start om lidt.',
  'Varm tommelfingrene op. Vi venter på værten.',
];

export const LOBBY_WAIT = [
  'Venter på, at værten starter showet …',
  'Værten pudser lige mikrofonen …',
  'Vi venter på de sidste gæster …',
];

export const INTRO_LINES = [
  'Find mobilen frem – nu går det løs!',
  'Tommelfingrene klar? Nu går det løs!',
];

export const VOTE_WAIT = [
  'Stemt! Du kan nå at skifte mening.',
  'Din stemme er talt. Fortryder du, så tryk på en anden.',
  'Stemmen er i urnen – men urnen er ikke lukket endnu.',
];

export const LOOKUP_SUBS = [
  'Svaret afsløres på storskærmen.',
  'Facit ruller over skærmen lige nu.',
  'Nu kommer sandheden – på storskærmen.',
  'Øjnene op! Skærmen viser alles svar.',
];

export const LOOKUP_NONE = [
  'Du nåede ikke at svare – men du kan stadig grine med.',
  'Intet svar denne gang. Se, hvordan de andre klarede sig.',
];

export const JOKER_SUBS = [
  'Dobbelt op på alle point i denne runde.',
  'Alt, du scorer i denne runde, tæller dobbelt.',
];

export const WAGER_LOCKED = [
  'Indsatsen er låst. Nu er der kun håbet tilbage.',
  'Indsatsen er låst. Krydser fingre for dig.',
  'Låst og forseglet. Held og lykke ved midnat!',
];

export const PODIUM_LINES = {
  1: ['Årets quizmester 2026 – det er dig!', 'Ingen slog dig i aften. Bøj dig for applausen!'],
  2: ['Sølv! Så tæt på tronen.', 'Nummer to – og stadig helt fantastisk.'],
  3: ['Bronze! Du er på podiet.', 'Tredjepladsen – medalje er medalje.'],
  mid: ['Et solidt show. Der er altid næste nytår.', 'Pænt klaret! Skærmen husker dig.', 'Midt i feltet og midt i festen.'],
  last: ['Nogen skal holde fast i bunden. Tak for indsatsen!', 'Sidst, men absolut ikke mindst sjov.'],
};

/** "Du er nr. 3 · op 2 pladser" */
export function placeLine(rank, move) {
  let s = `Du er nr. ${rank}`;
  if (move > 0) s += ` · op ${move === 1 ? 'én plads' : num(move) + ' pladser'}`;
  else if (move < 0) s += ` · ned ${move === -1 ? 'én plads' : num(-move) + ' pladser'}`;
  return s;
}

/** Afstanden til den foran / bagved. players = PlayerPublic[] sorteret efter placering. */
export function gapLine(players, pid) {
  const i = players.findIndex((p) => p.pid === pid);
  if (i === -1) return '';
  const me = players[i];
  if (players.length === 1) return 'Du spiller alene – og fører suverænt.';
  // Den nærmeste foran med flere point end mig.
  let ahead = null;
  for (let j = i - 1; j >= 0; j -= 1) {
    if (players[j].score > me.score) {
      ahead = players[j];
      break;
    }
  }
  if (!ahead) {
    const tied = players.filter((p) => p.pid !== pid && p.score === me.score);
    if (tied.length) return `Du deler førstepladsen med ${tied[0].name}${tied.length > 1 ? ' m.fl.' : ''}.`;
    const next = players.find((p) => p.pid !== pid);
    const d = me.score - (next ? next.score : 0);
    return `Du fører med ${num(d)} point ned til ${next ? next.name : 'resten'}.`;
  }
  const d = ahead.score - me.score;
  return `${num(d)} point op til ${ahead.name}.`;
}
