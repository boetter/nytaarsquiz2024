// Udtrækket af spørgsmål (site/js/game/deck.js) — med syntetiske banker.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { maxRounds, pickFinal, voteOptions, pickRound, remainingInCat, arrange, MAX_SAME_TYPE } from '../../site/js/game/deck.js';
import { SAMPLES } from '../../site/data/samples.js';
import { CATEGORIES } from '../../site/data/categories.js';
import { mulberry32 } from '../../site/js/lib/rng.js';

const CATS = CATEGORIES.map((c) => c.id);
const TEMPLATES = SAMPLES.filter((q) => !q.final);

/**
 * Syntetisk bank: `n` spørgsmål pr. kategori, klonet fra eksemplerne med nye id'er,
 * svarformer i rundgang og sværhedsgrad 1–3 i rundgang. `finals` mc-spørgsmål med final: true.
 */
function makeBank({ n = 12, cats = CATS, finals = 3, types } = {}) {
  const bank = [];
  cats.forEach((cat, ci) => {
    for (let i = 0; i < n; i += 1) {
      const pool = types ? TEMPLATES.filter((q) => types.includes(q.type)) : TEMPLATES;
      const t = pool[(i * 7 + ci * 3) % pool.length];
      bank.push({ ...JSON.parse(JSON.stringify(t)), id: `${cat}-${String(i + 1).padStart(2, '0')}`, cat, diff: (i % 3) + 1, final: undefined });
    }
  });
  const mcT = SAMPLES.find((q) => q.type === 'mc');
  for (let i = 0; i < finals; i += 1) {
    const cat = cats[i % cats.length];
    bank.push({ ...JSON.parse(JSON.stringify(mcT)), id: `${cat}-f${i + 1}`, cat, diff: 3, final: true });
  }
  return bank;
}

const SEEDS = Array.from({ length: 60 }, (_, i) => i + 1);

describe('deck: finalespørgsmålet', () => {
  test('bevarer hele runder ved at reservere finalen i en kategori med et ekstra spørgsmål', () => {
    const cats = ['sport', 'kultur'];
    const bank = makeBank({ n: 11, cats, finals: 3 });
    // 13 i sport og 12 i kultur. Kun en sportsfinale giver 4 hele runder.
    assert.equal(maxRounds(bank, cats, 6), 4);
    assert.equal(maxRounds(bank, ['kultur'], 6), 1);
    assert.equal(maxRounds(bank, [], 6), 0);
    for (const seed of SEEDS) {
      const final = pickFinal(bank, { random: mulberry32(seed), rounds: 4, perRound: 6 });
      assert.equal(final.cat, 'sport');
    }
  });
  test('vælger et spørgsmål med final: true, helst ubrugt', () => {
    const bank = makeBank();
    for (const seed of SEEDS) {
      const f = pickFinal(bank, { random: mulberry32(seed), used: ['politik-f1', 'sport-f2'] });
      assert.equal(f.final, true);
      assert.equal(f.id, 'kultur-f3');
    }
  });
  test('alle brugt → den længst-siden-brugte', () => {
    const bank = makeBank();
    const f = pickFinal(bank, { random: mulberry32(1), used: ['sport-f2', 'kultur-f3', 'politik-f1'] });
    assert.equal(f.id, 'sport-f2');
  });
  test('ingen final: true → et mc-spørgsmål; tom bank → null', () => {
    const bank = makeBank({ finals: 0 });
    const f = pickFinal(bank, { random: mulberry32(2) });
    assert.equal(f.type, 'mc');
    assert.equal(pickFinal([], {}), null);
    assert.equal(pickFinal(null), null);
  });
});

describe('deck: kategorimuligheder', () => {
  test('3 muligheder blandt de uspillede; ingen genbrug før alle er spillet', () => {
    const bank = makeBank();
    for (const seed of SEEDS.slice(0, 20)) {
      const rnd = mulberry32(seed);
      const played = [];
      const seen = [];
      for (let r = 0; r < CATS.length; r += 1) {
        const opts = voteOptions({ cats: CATS, played, questions: bank, random: rnd });
        const left = CATS.length - played.length;
        assert.equal(opts.length, Math.min(3, left), `runde ${r + 1}`);
        opts.forEach((c) => assert.ok(!played.includes(c), 'allerede spillet: ' + c));
        assert.equal(new Set(opts).size, opts.length);
        played.push(opts[0]);
        seen.push(opts[0]);
      }
      assert.equal(new Set(seen).size, CATS.length);
      // Alle spillet → forfra
      const again = voteOptions({ cats: CATS, played, questions: bank, random: rnd });
      assert.equal(again.length, 3);
    }
  });
  test('2 og 1 tilbage', () => {
    const bank = makeBank();
    const played = CATS.slice(0, -2);
    assert.equal(voteOptions({ cats: CATS, played, questions: bank, random: mulberry32(1) }).length, 2);
    assert.deepEqual(voteOptions({ cats: CATS, played: CATS.slice(0, -1), questions: bank, random: mulberry32(1) }), CATS.slice(-1));
  });
  test('én valgmulighed pr. gruppe, men brug stadig uspillede kategorier først', () => {
    const cats = ['sport', 'natur', 'marvel', 'demon', 'album'];
    const questions = makeBank({ cats });
    const groupByCat = new Map([['marvel', 'kids'], ['demon', 'kids'], ['album', 'parents']]);
    for (const seed of SEEDS) {
      const opts = { cats, questions, groupByCat, random: mulberry32(seed) };
      const all = voteOptions(opts);
      assert.equal(new Set(all.map((c) => groupByCat.get(c))).size, 3);
      const rest = voteOptions({ ...opts, played: ['album'] });
      assert.equal(rest.length, 3);
      assert.ok(!rest.includes('album'));
    }
  });
  test('en rest på tre spørgsmål må ikke forkorte en runde med seks', () => {
    const cats = ['sport', 'natur'];
    const questions = makeBank({ cats, n: 6, finals: 0 });
    const asked = ['sport-01', 'sport-02', 'sport-03'];
    const opts = voteOptions({ cats, questions, asked, perRound: 6, played: cats });
    assert.deepEqual(opts, ['natur']);
  });
  test('kategorier med under 3 spørgsmål tilbage tilbydes ikke', () => {
    const bank = makeBank({ n: 4, finals: 0 });
    const asked = ['sport-01', 'sport-02'];
    for (const seed of SEEDS.slice(0, 30)) {
      const opts = voteOptions({ cats: CATS, played: [], questions: bank, asked, random: mulberry32(seed) });
      assert.ok(!opts.includes('sport'));
    }
  });
  test('finalespørgsmålet tæller ikke med i kategoriens beholdning', () => {
    const bank = makeBank({ n: 2, cats: ['politik', 'sport'], finals: 1 });
    // politik har 2 + finalen = 3, men finalen er reserveret → kun 2 tilbage
    const opts = voteOptions({ cats: ['politik', 'sport'], questions: bank, finalId: 'politik-f1', random: mulberry32(3) });
    // Ingen har ≥ 3 → fald tilbage til dem med mindst ét
    assert.deepEqual(opts.slice().sort(), ['politik', 'sport']);
    assert.equal(remainingInCat(bank, 'politik', [], 'politik-f1').length, 2);
  });
  test('en lille kategori tilbydes som en hel, kortere runde – men kun én gang', () => {
    const cats = ['sport', 'royal'];
    const questions = makeBank({ cats: ['sport'], n: 12, finals: 1 }).concat(makeBank({ cats: ['royal'], n: 3, finals: 0 }));
    const o = { cats, questions, perRound: 5, finalId: 'sport-f1' };
    assert.deepEqual(voteOptions(o).sort(), ['royal', 'sport']);
    assert.deepEqual(voteOptions({ ...o, asked: ['royal-01'], played: ['royal'] }), ['sport']);
    assert.equal(pickRound(questions, 'royal', 5).length, 3);
    // sport 13 = 2 runder + finalen, royal 3 = 1 kort runde
    assert.equal(maxRounds(questions, cats, 5), 3);
  });
  test('finalen tages ikke fra en lille kategori, der så mister sin runde', () => {
    const questions = [['sport', 5], ['kultur', 4], ['royal', 3]].flatMap(([cat, n]) => makeBank({ cats: [cat], n, finals: 0, types: ['mc'] }));
    assert.equal(maxRounds(questions, ['sport', 'kultur', 'royal'], 5), 3);
    for (const seed of SEEDS) {
      assert.notEqual(pickFinal(questions, { random: mulberry32(seed), rounds: 3, perRound: 5 }).cat, 'royal');
    }
  });
  test('en fastholdt gruppe har altid en plads, til den er spillet', () => {
    const cats = ['sport', 'natur', 'marvel', 'album', 'royal', 'penge'];
    const questions = makeBank({ cats });
    const groupByCat = new Map([['marvel', 'kids'], ['album', 'parents'], ['royal', 'egne'], ['penge', 'egne']]);
    for (const seed of SEEDS) {
      const o = { cats, questions, groupByCat, pin: 'egne', random: mulberry32(seed) };
      assert.equal(voteOptions(o).filter((c) => groupByCat.get(c) === 'egne').length, 1);
      assert.ok(voteOptions({ ...o, played: ['royal'] }).includes('penge'));
      assert.equal(voteOptions({ ...o, played: ['royal', 'penge'] }).length, 3);
    }
  });
  test('banken brugt op → ingen muligheder', () => {
    const bank = makeBank({ n: 3, cats: ['politik'] , finals: 0 });
    assert.deepEqual(voteOptions({ cats: ['politik'], questions: bank, asked: bank.map((q) => q.id), random: mulberry32(1) }), []);
  });
});

function checkRound(round, { perRound, asked, finalId, cat }) {
  assert.ok(round.length <= perRound);
  const ids = round.map((q) => q.id);
  assert.equal(new Set(ids).size, ids.length, 'gentagelse i runden');
  round.forEach((q) => {
    assert.equal(q.cat, cat);
    assert.notEqual(q.id, finalId);
    assert.ok(!asked.has(q.id), 'allerede stillet: ' + q.id);
  });
}

describe('deck: rundens spørgsmål', () => {
  test('mange frø: ingen gentagelser i et spil, finalen er reserveret, variation og stigende sværhed', () => {
    const bank = makeBank({ n: 14 });
    for (const seed of SEEDS) {
      const rnd = mulberry32(seed);
      const final = pickFinal(bank, { random: rnd });
      const asked = new Set();
      for (const cat of CATS) {
        const perRound = 6;
        const round = pickRound(bank, cat, perRound, { asked, finalId: final.id, random: rnd });
        assert.equal(round.length, perRound);
        checkRound(round, { perRound, asked, finalId: final.id, cat });
        const counts = {};
        round.forEach((q) => {
          counts[q.type] = (counts[q.type] || 0) + 1;
        });
        Object.values(counts).forEach((c) => assert.ok(c <= MAX_SAME_TYPE, 'for mange af samme type'));
        for (let i = 1; i < round.length; i += 1) assert.notEqual(round[i].type, round[i - 1].type, 'to ens i træk');
        assert.ok(round[0].diff <= round[round.length - 1].diff, 'sværest til sidst');
        round.forEach((q) => asked.add(q.id));
      }
    }
  });

  test('stigende sværhedsgrad, når typerne tillader det', () => {
    const bank = makeBank({ n: 18 });
    for (const seed of SEEDS.slice(0, 30)) {
      const round = pickRound(bank, 'kultur', 5, { random: mulberry32(seed) });
      for (let i = 1; i < round.length; i += 1) {
        // Ingen fald i sværhed, medmindre det er nødvendigt for at undgå to ens typer i træk.
        if (round[i].diff < round[i - 1].diff) {
          const sorted = round.slice().sort((a, b) => a.diff - b.diff);
          const dupes = sorted.some((q, k) => k > 0 && q.type === sorted[k - 1].type);
          assert.ok(dupes, 'unødigt fald i sværhed');
        }
      }
    }
  });

  test('ubrugte foretrækkes; ellers de længst-siden-brugte', () => {
    const bank = makeBank({ n: 8 });
    const inCat = bank.filter((q) => q.cat === 'penge');
    const used = inCat.slice(0, 5).map((q) => q.id); // 5 brugt, 3 ubrugte
    for (const seed of SEEDS.slice(0, 30)) {
      const round = pickRound(bank, 'penge', 5, { used, random: mulberry32(seed) });
      const ids = round.map((q) => q.id);
      inCat.slice(5).forEach((q) => assert.ok(ids.includes(q.id), 'ubrugt mangler: ' + q.id));
      // de 2 resterende skal være blandt de ældst brugte, MEDMINDRE variationen kræver andet
      const usedPicked = ids.filter((id) => used.includes(id));
      assert.equal(usedPicked.length, 2);
    }
    // Rent friskheds-tjek med én svarform: de to ældste brugte vælges.
    const mono = makeBank({ n: 8, types: ['mc'] });
    const mcCat = mono.filter((q) => q.cat === 'penge');
    const used2 = mcCat.slice(0, 5).map((q) => q.id);
    const r2 = pickRound(mono, 'penge', 5, { used: used2, random: mulberry32(9) }).map((q) => q.id);
    assert.ok(r2.includes(used2[0]) && r2.includes(used2[1]));
    assert.ok(!r2.includes(used2[4]));
  });

  test('små kategorier giver kortere runder', () => {
    const bank = makeBank({ n: 4 });
    const round = pickRound(bank, 'royal', 6, { random: mulberry32(1) });
    assert.equal(round.length, 4);
    const asked = new Set(round.slice(0, 3).map((q) => q.id));
    assert.equal(pickRound(bank, 'royal', 6, { asked, random: mulberry32(1) }).length, 1);
    assert.equal(pickRound(bank, 'ukendt', 6, { random: mulberry32(1) }).length, 0);
  });

  test('få svarformer: højst to ens hvis muligt, aldrig to ens i træk hvis muligt', () => {
    const bank = makeBank({ n: 10, types: ['mc', 'slider'] });
    for (const seed of SEEDS.slice(0, 20)) {
      const round = pickRound(bank, 'sport', 4, { random: mulberry32(seed) });
      assert.equal(round.length, 4);
      for (let i = 1; i < round.length; i += 1) assert.notEqual(round[i].type, round[i - 1].type);
    }
  });

  test('arrange: tom, én og mange', () => {
    assert.deepEqual(arrange([]), []);
    const one = [{ id: 'a', type: 'mc', diff: 2 }];
    assert.deepEqual(arrange(one), one);
    const many = Array.from({ length: 9 }, (_, i) => ({ id: 'q' + i, type: i % 2 ? 'mc' : 'map', diff: (i % 3) + 1 }));
    const out = arrange(many);
    assert.equal(out.length, 9);
    assert.equal(new Set(out.map((q) => q.id)).size, 9);
  });

  test('eksempelbanken (4 pr. kategori) kan spille 8 runder af 4', () => {
    for (const seed of SEEDS.slice(0, 20)) {
      const rnd = mulberry32(seed);
      const final = pickFinal(SAMPLES, { random: rnd });
      const asked = new Set();
      const played = [];
      for (let r = 0; r < 8; r += 1) {
        const opts = voteOptions({ cats: CATS, played, questions: SAMPLES, asked, finalId: final.id, random: rnd });
        assert.ok(opts.length >= 1);
        const round = pickRound(SAMPLES, opts[0], 4, { asked, finalId: final.id, random: rnd });
        assert.ok(round.length >= 3);
        checkRound(round, { perRound: 4, asked, finalId: final.id, cat: opts[0] });
        round.forEach((q) => asked.add(q.id));
        played.push(opts[0]);
      }
    }
  });
});
