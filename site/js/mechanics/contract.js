// ============================================================================
// KONTRAKTEN for en svarform ("mekanik").
//
// En svarform er et modul i js/mechanics/<type>.js, der default-eksporterer et
// objekt med nedenstående form. Skallen omkring (overskrift, spørgsmålstekst,
// ur, "Lås svar"-knap, faktaboks) leveres af appen — svarformen tegner KUN
// selve interaktionen/illustrationen og fylder sin beholder ud (100 % × 100 %).
//
// Data-formatet for spørgsmål står i js/game/schema.js.
//
// BEDØMMELSEN (judge) og facit-teksten (answerText) skrives IKKE i svarformens
// modul: de ligger samlet i js/game/judge.js, og `defineMechanic` hænger dem på.
// Så er storskærm, mobil, solo og tests altid enige om pointene.
//
// Et svarforms-modul skal kunne importeres i Node (motoren testes og kan køre
// uden browser): ingen adgang til window/document/navigator, når modulet
// indlæses — kun inde i komponenter, effekter og hændelser.
// ============================================================================

import { judge, answerText, hasJudge, NO_ANSWER } from '../game/judge.js';

/**
 * @typedef {Object} Judgement
 * @property {number} acc        præcision 0..1 (1 = helt rigtigt). Bruges til point.
 * @property {boolean} correct   tæller svaret som "rigtigt" (til stimer og priser)?
 * @property {string} label      kort tekst om SPILLERENS svar, fx "B", "41 mandater", "3 af 4", "87 km fra"
 */

/**
 * @typedef {Object} RevealEntry
 * @property {{pid:string,name:string,avatar:string,color:string}} player
 * @property {*} value           spillerens svar (null = svarede ikke)
 * @property {Judgement} result
 * @property {number} pts        point spilleren fik
 * @property {number|null} t     svartid i ms
 */

/**
 * @typedef {Object} MechanicCtx
 * @property {'tv'|'phone'|'solo'} surface
 * @property {(name:string)=>void} sfx       afspil en lyd (se fx/sound.js); er en no-op på mobil
 * @property {Object} fx                    fyrværkeri/konfetti-API (se fx/fireworks.js); kan være no-op
 * @property {boolean} reducedMotion
 * @property {(ms?:number|number[])=>void} buzz   haptik (navigator.vibrate hvor det findes)
 */

/**
 * Props til Input (mobil/solo):
 * @typedef {Object} InputProps
 * @property {Object} q                  spørgsmålet
 * @property {string} seed               frø til ens blanding på alle enheder (brug lib/rng.js)
 * @property {*} value                   nuværende kladde (null før spilleren har rørt noget)
 * @property {(value:*)=>void} onChange  meld en ny kladde (aktiverer "Lås svar"-knappen, når value != null)
 * @property {(value:*)=>void} onSubmit  lås svaret endeligt (bruges af autoLock-svarformer; ellers trykker spilleren selv "Lås svar")
 * @property {boolean} locked            true når svaret er låst eller tiden er gået → vis men tillad ikke ændringer
 * @property {number} timeLeft           ms tilbage (opdateres ca. 4 gange i sekundet)
 * @property {MechanicCtx} ctx
 *
 * Props til Stage (TV, mens der svares — må ALDRIG afsløre facit):
 * @typedef {Object} StageProps
 * @property {Object} q
 * @property {string} seed
 * @property {number} timeLeft
 * @property {number} playerCount        antal spillere i spillet (0 = "oplæser-tilstand" uden mobiler: så må Stage selv vise
 *                                       det, mobilerne ellers ville vise — fx svarmulighederne i Champagneproppen)
 * @property {MechanicCtx} ctx
 *
 * Props til Reveal (TV, afsløringen — animerer af sig selv fra den monteres og er færdig inden revealMs):
 * @typedef {Object} RevealProps
 * @property {Object} q
 * @property {string} seed
 * @property {RevealEntry[]} entries     alle spillere (også dem, der ikke svarede: value === null)
 * @property {MechanicCtx} ctx
 *
 * Props til Mine (mobil/solo efter afsløringen — "sådan klarede du dig"; valgfri):
 * @typedef {Object} MineProps
 * @property {Object} q
 * @property {string} seed
 * @property {*} value
 * @property {Judgement} result
 * @property {MechanicCtx} ctx
 */

/**
 * @typedef {Object} Mechanic
 * @property {string} type               nøglen i spørgsmålsdata, fx 'slider'
 * @property {string} name               svarformens navn, fx 'Raketten'
 * @property {string} icon               emoji
 * @property {string} verb               instruktion på højst ~40 tegn, fx 'Træk til dit bud – og fyr af'
 * @property {number} seconds            standard-svartid
 * @property {(q:Object)=>number} [secondsFor]   valgfri: svartid i sekunder for netop dette spørgsmål (fx flere kort → mere tid).
 *                                               Brug ALTID questionMs(q) fra mechanics/index.js (q.secs › secondsFor(q) › seconds) — ikke m.seconds direkte.
 * @property {boolean} autoLock          true: svaret låses, i det øjeblik spilleren har svaret (ingen "Lås svar"-knap)
 * @property {string} [lockLabel]        tekst på låseknappen (standard 'Lås svar'), fx 'Fyr af!'
 * @property {number} revealMs           hvor længe Reveal-animationen varer på TV
 * @property {(q:Object)=>number} [revealMsFor]  valgfri: afsløringens længde i ms for netop dette spørgsmål. Brug revealMs(q) fra mechanics/index.js.
 * @property {(q:Object, value:*)=>Judgement} judge     SÆTTES AF defineMechanic (fra game/judge.js); value === null → { acc:0, correct:false, label:'Intet svar' }
 * @property {(q:Object)=>string} answerText            SÆTTES AF defineMechanic; facit som tekst, fx '38 mandater'
 * @property {(props:InputProps)=>*} Input
 * @property {(props:StageProps)=>*} Stage
 * @property {(props:RevealProps)=>*} Reveal
 * @property {(props:MineProps)=>*} [Mine]
 */

const REQUIRED = ['type', 'name', 'icon', 'verb', 'seconds', 'autoLock', 'revealMs', 'Input', 'Stage', 'Reveal'];

/**
 * Pak en svarform ind: tjek, at den overholder kontrakten, og hæng den fælles
 * bedømmelse (judge + answerText fra game/judge.js) på.
 * @param {Omit<Mechanic,'judge'|'answerText'>} m
 * @returns {Mechanic}
 */
export function defineMechanic(m) {
  for (const key of REQUIRED) {
    if (m[key] === undefined || m[key] === null) {
      throw new Error(`Svarformen "${m.type || '?'}" mangler "${key}"`);
    }
  }
  if (!hasJudge(m.type)) throw new Error(`Svarformen "${m.type}" har ingen bedømmelse i game/judge.js`);
  return Object.freeze({ ...m, judge, answerText });
}

/** Standardbedømmelsen for et manglende svar. */
export { NO_ANSWER };
