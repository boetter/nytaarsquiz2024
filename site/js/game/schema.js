// ============================================================================
// DATAFORMATET for spørgsmål — og en validator, der virker både i browseren
// og i Node (tools/validate-questions.mjs). Ingen DOM, ingen afhængigheder.
//
// Fælles felter for alle spørgsmål:
//   id     'politik-01'            unik; <kategori>-<løbenummer>
//   cat    'politik'               kategori-id fra data/categories.js
//   type   'mc'                    svarform, se TYPES
//   q      'Spørgsmålet?'          højst 150 tegn
//   fact   'Sjov uddybning …'      vises efter facit; højst 260 tegn
//   src    'https://…'             kilde, hvor facit kan efterprøves
//   own    true                    (valgfri) personligt spørgsmål: familien er selv kilden, og src udelades
//   when   '2026-03-24'            (valgfri) hvornår begivenheden fandt sted
//   diff   1 | 2 | 3               sværhedsgrad (1 = let)
//   secs   30                      (valgfri) svartid, hvis svarformens standard ikke passer
//   final  true                    (valgfri, kun mc) egnet som finalespørgsmål
//
// Felter pr. svarform:
//   mc      options: [4 tekster], answer: indeks (0–3) på det rigtige svar
//           emoji: '🧊🤝🇺🇸' (valgfri: emoji-gåde vist stort på storskærmen)
//           quote: 'Citat …'  (valgfri: citat vist stort; q er så fx "Hvem sagde det?")
//   pop     options + answer som mc (svarene gemmer sig i champagneflasken)
//   swipe   cards: [{ t: 'udsagn', a: true|false, why: 'kort forklaring' }] (3–6 kort)
//           yes: 'Sandt', no: 'Skrøne' (valgfri: andre etiketter, fx '2026' / 'Ikke 2026')
//   slider  min, max, step, answer, unit ('mandater', '%', 'kr.', 'mio. kr.' …)
//           tol: afvigelse, der giver 0 point (lineært fald fra facit)
//           exact: (valgfri) afvigelse, der stadig giver fuldt hus (standard 0)
//   order   items: [{ t: 'tekst', note: '24. marts' }] i RIGTIG rækkefølge (3–5 stk.)
//           top: 'Først', bottom: 'Sidst' (etiketter for enderne)
//   map     lat, lon (decimalgrader), place: 'Skagen'
//           r0: km med fuldt hus (standard 15), r1: km der giver 0 point (standard 150)
//   wheel   answer: måned 1–12
//   pairs   left: [4 tekster], right: [4 tekster] — left[i] hører sammen med right[i]
//           leftTitle, rightTitle (valgfri kolonneoverskrifter)
//   letters answer: 'VINGEGAARD' (store bogstaver A–Å, evt. mellemrum; 3–14 bogstaver)
//           hint: 'Efternavn' (valgfri)
// ============================================================================

export const TYPES = Object.freeze(['mc', 'pop', 'swipe', 'slider', 'order', 'map', 'wheel', 'pairs', 'letters']);

export const LIMITS = Object.freeze({
  q: 150,
  fact: 260,
  option: 44,
  quote: 180,
  card: 110,
  why: 120,
  unit: 16,
  orderText: 60,
  orderNote: 28,
  endLabel: 16,
  place: 40,
  pairText: 32,
  hint: 34,
  lettersMin: 3,
  lettersMax: 14,
});

/** Danmark (uden Grønland/Færøerne): rammen for kort-spørgsmål. */
export const DK_BOUNDS = Object.freeze({ latMin: 54.45, latMax: 57.85, lonMin: 7.9, lonMax: 15.35 });

const isStr = (v) => typeof v === 'string' && v.trim().length > 0;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const len = (v) => Array.from(String(v)).length;

function checkText(errors, label, value, max, required = true) {
  if (value === undefined || value === null || value === '') {
    if (required) errors.push(`${label} mangler`);
    return;
  }
  if (!isStr(value)) {
    errors.push(`${label} skal være tekst`);
    return;
  }
  if (max && len(value) > max) errors.push(`${label} er ${len(value)} tegn (højst ${max})`);
}

function checkOptions(errors, q) {
  if (!Array.isArray(q.options) || q.options.length !== 4) {
    errors.push('options skal være præcis 4 svarmuligheder');
  } else {
    q.options.forEach((o, i) => checkText(errors, `options[${i}]`, o, LIMITS.option));
    if (new Set(q.options.map((o) => String(o).trim().toLowerCase())).size !== q.options.length) {
      errors.push('options indeholder dubletter');
    }
  }
  if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer > 3) errors.push('answer skal være et indeks 0–3');
}

const CHECKS = {
  mc(errors, q) {
    checkOptions(errors, q);
    if (q.emoji !== undefined) checkText(errors, 'emoji', q.emoji, 24);
    if (q.quote !== undefined) checkText(errors, 'quote', q.quote, LIMITS.quote);
  },
  pop(errors, q) {
    checkOptions(errors, q);
  },
  swipe(errors, q) {
    if (!Array.isArray(q.cards) || q.cards.length < 3 || q.cards.length > 6) {
      errors.push('cards skal være 3–6 kort');
      return;
    }
    q.cards.forEach((c, i) => {
      if (!c || typeof c !== 'object') return errors.push(`cards[${i}] skal være et objekt`);
      checkText(errors, `cards[${i}].t`, c.t, LIMITS.card);
      if (typeof c.a !== 'boolean') errors.push(`cards[${i}].a skal være true/false`);
      checkText(errors, `cards[${i}].why`, c.why, LIMITS.why, false);
    });
    const trues = q.cards.filter((c) => c && c.a === true).length;
    if (trues === 0 || trues === q.cards.length) errors.push('cards skal have både sande og falske udsagn');
    if (q.yes !== undefined) checkText(errors, 'yes', q.yes, LIMITS.endLabel);
    if (q.no !== undefined) checkText(errors, 'no', q.no, LIMITS.endLabel);
  },
  slider(errors, q) {
    for (const k of ['min', 'max', 'step', 'answer', 'tol']) if (!isNum(q[k])) errors.push(`${k} skal være et tal`);
    if (errors.length) return;
    if (!(q.min < q.max)) errors.push('min skal være mindre end max');
    if (!(q.step > 0)) errors.push('step skal være større end 0');
    if (q.answer < q.min || q.answer > q.max) errors.push('answer ligger uden for min–max');
    const steps = (q.answer - q.min) / q.step;
    if (Math.abs(steps - Math.round(steps)) > 1e-6) errors.push('answer kan ikke rammes med det valgte step');
    if ((q.max - q.min) / q.step > 2000) errors.push('for mange trin (højst 2000) – brug et større step');
    if (!(q.tol > 0)) errors.push('tol skal være større end 0');
    if (q.exact !== undefined && !(isNum(q.exact) && q.exact >= 0 && q.exact < q.tol)) errors.push('exact skal være ≥ 0 og mindre end tol');
    // Facit må ikke kunne gættes ved bare at lade skyderen stå i midten eller i en ende.
    const pos = (q.answer - q.min) / (q.max - q.min);
    if (pos < 0.08 || pos > 0.92) errors.push('answer ligger for tæt på en ende af skalaen');
    checkText(errors, 'unit', q.unit, LIMITS.unit, false);
  },
  order(errors, q) {
    if (!Array.isArray(q.items) || q.items.length < 3 || q.items.length > 5) {
      errors.push('items skal være 3–5 ting i rigtig rækkefølge');
      return;
    }
    q.items.forEach((it, i) => {
      if (!it || typeof it !== 'object') return errors.push(`items[${i}] skal være et objekt`);
      checkText(errors, `items[${i}].t`, it.t, LIMITS.orderText);
      checkText(errors, `items[${i}].note`, it.note, LIMITS.orderNote, false);
    });
    checkText(errors, 'top', q.top, LIMITS.endLabel);
    checkText(errors, 'bottom', q.bottom, LIMITS.endLabel);
  },
  map(errors, q) {
    if (!isNum(q.lat) || !isNum(q.lon)) {
      errors.push('lat og lon skal være tal (decimalgrader)');
    } else if (q.lat < DK_BOUNDS.latMin || q.lat > DK_BOUNDS.latMax || q.lon < DK_BOUNDS.lonMin || q.lon > DK_BOUNDS.lonMax) {
      errors.push('lat/lon ligger uden for danmarkskortet');
    }
    checkText(errors, 'place', q.place, LIMITS.place);
    if (q.r0 !== undefined && !(isNum(q.r0) && q.r0 > 0)) errors.push('r0 skal være et positivt tal');
    if (q.r1 !== undefined && !(isNum(q.r1) && q.r1 > (q.r0 ?? 15))) errors.push('r1 skal være større end r0');
  },
  wheel(errors, q) {
    if (!Number.isInteger(q.answer) || q.answer < 1 || q.answer > 12) errors.push('answer skal være en måned 1–12');
  },
  pairs(errors, q) {
    for (const side of ['left', 'right']) {
      if (!Array.isArray(q[side]) || q[side].length !== 4) {
        errors.push(`${side} skal være præcis 4 tekster`);
        continue;
      }
      q[side].forEach((t, i) => checkText(errors, `${side}[${i}]`, t, LIMITS.pairText));
      if (new Set(q[side]).size !== q[side].length) errors.push(`${side} indeholder dubletter`);
    }
    if (q.leftTitle !== undefined) checkText(errors, 'leftTitle', q.leftTitle, LIMITS.endLabel + 8);
    if (q.rightTitle !== undefined) checkText(errors, 'rightTitle', q.rightTitle, LIMITS.endLabel + 8);
  },
  letters(errors, q) {
    if (!isStr(q.answer)) {
      errors.push('answer mangler');
      return;
    }
    if (!/^[A-ZÆØÅ]+( [A-ZÆØÅ]+)*$/.test(q.answer)) errors.push('answer må kun bestå af store bogstaver A–Å adskilt af enkelte mellemrum');
    const n = q.answer.replace(/ /g, '').length;
    if (n < LIMITS.lettersMin || n > LIMITS.lettersMax) errors.push(`answer skal have ${LIMITS.lettersMin}–${LIMITS.lettersMax} bogstaver (har ${n})`);
    if (q.hint !== undefined) checkText(errors, 'hint', q.hint, LIMITS.hint);
  },
};

/**
 * Valider ét spørgsmål.
 * @param {Object} q
 * @param {string[]} [categoryIds] gyldige kategori-id'er (udelades → tjekkes ikke)
 * @returns {string[]} fejl (tom liste = alt i orden)
 */
export function validateQuestion(q, categoryIds) {
  const errors = [];
  if (!q || typeof q !== 'object') return ['spørgsmålet er ikke et objekt'];
  if (!isStr(q.id) || !/^[a-z0-9]+(-[a-z0-9]+)+$/.test(q.id)) errors.push('id mangler eller har forkert form (fx "sport-07")');
  if (!isStr(q.cat)) errors.push('cat mangler');
  else if (categoryIds && !categoryIds.includes(q.cat)) errors.push(`ukendt kategori "${q.cat}"`);
  if (!TYPES.includes(q.type)) errors.push(`ukendt type "${q.type}"`);
  checkText(errors, 'q', q.q, LIMITS.q);
  checkText(errors, 'fact', q.fact, LIMITS.fact);
  if (q.own !== undefined && q.own !== true) errors.push('own må kun være true');
  if (q.own === true) {
    if (q.src !== undefined) errors.push('src skal udelades, når own er true');
  } else if (!isStr(q.src) || !/^https?:\/\/\S+$/.test(q.src)) errors.push('src skal være en URL');
  if (q.when !== undefined && !(isStr(q.when) && /^\d{4}-\d{2}(-\d{2})?$/.test(q.when))) errors.push('when skal have formen ÅÅÅÅ-MM eller ÅÅÅÅ-MM-DD');
  if (![1, 2, 3].includes(q.diff)) errors.push('diff skal være 1, 2 eller 3');
  if (q.secs !== undefined && !(Number.isInteger(q.secs) && q.secs >= 8 && q.secs <= 90)) errors.push('secs skal være et heltal 8–90');
  if (q.final !== undefined && !(q.final === true && q.type === 'mc')) errors.push('final må kun være true, og kun på mc-spørgsmål');
  const check = CHECKS[q.type];
  if (check) {
    const sub = [];
    check(sub, q);
    errors.push(...sub);
  }
  return errors;
}

/**
 * Valider en hel bank.
 * @param {Object[]} questions
 * @param {string[]} [categoryIds]
 * @returns {{ ok: boolean, problems: {id:string, errors:string[]}[], stats: {total:number, byCat:Object<string,number>, byType:Object<string,number>, finals:number} }}
 */
export function validateBank(questions, categoryIds) {
  const problems = [];
  const stats = { total: 0, byCat: {}, byType: {}, finals: 0 };
  const seen = new Set();
  if (!Array.isArray(questions)) return { ok: false, problems: [{ id: '(bank)', errors: ['banken er ikke en liste'] }], stats };
  questions.forEach((q, i) => {
    const errors = validateQuestion(q, categoryIds);
    const id = (q && q.id) || `#${i}`;
    if (q && q.id) {
      if (seen.has(q.id)) errors.push('id er brugt flere gange');
      seen.add(q.id);
    }
    if (errors.length) problems.push({ id, errors });
    if (q && typeof q === 'object') {
      stats.total += 1;
      stats.byCat[q.cat] = (stats.byCat[q.cat] || 0) + 1;
      stats.byType[q.type] = (stats.byType[q.type] || 0) + 1;
      if (q.final) stats.finals += 1;
    }
  });
  return { ok: problems.length === 0, problems, stats };
}
