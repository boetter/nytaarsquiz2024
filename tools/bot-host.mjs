#!/usr/bin/env node
// ============================================================================
// BOT-VÆRT: kører motoren uden skærm mod en rigtig server — til at teste mobilen.
//
//   node tools/bot-host.mjs [--base http://localhost:8104] [--length kvik|klassisk|stor|maraton]
//                           [--manual] [--start-when N] [--start-after sek] [--loop] [--quiet]
//
//  • Opretter et rum og skriver rumkoden + adresserne på konsollen.
//  • Kører motoren (createEngine) med createHostLink: inbox → engine.sync, engine.subscribe → publish.
//  • Starter, når N spillere er kommet ind (standard 1), efter --start-after sekunder (standard 3).
//    --start-when 0: starter straks uden spillere (oplæser-tilstand; værten vælger kategori selv).
//  • --manual: auto fra (værten skal trykke videre) og ingen automatisk start. Tast + Enter:
//      s = start · n = videre · a = auto til/fra · e = afslut · g = én gang til · l <længde>
//      p <kat-id> = vælg kategori · k <navn> = smid ud · q = stop
//  • --loop: efter podiet startes et nyt spil i samme rum (efter 15 s).
//  • Logger hver faseændring kort og ved hver afsløring, hvem der svarede ("MODTAGET step=…").
//  • Stopper af sig selv efter podiet (medmindre --loop eller --manual); Ctrl-C stopper.
// ============================================================================

import readline from 'node:readline';
import { createApi, createClock, createHostLink } from '../site/js/net/api.js';
import { createEngine } from '../site/js/game/engine.js';
import { MECHANICS } from '../site/js/mechanics/index.js';
import { QUESTIONS, BANK_ID, questionById } from '../site/js/game/bank.js';
import { CATEGORIES, CATEGORY_BY_ID } from '../site/data/categories.js';
import { LENGTHS } from '../site/js/game/protocol.js';

function parseArgs(argv) {
  const o = { base: 'http://localhost:8104', length: 'kvik', manual: false, startWhen: 1, startAfter: 3, loop: false, quiet: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--base') o.base = next();
    else if (a === '--length') o.length = next();
    else if (a === '--manual') o.manual = true;
    else if (a === '--start-when') o.startWhen = Number(next());
    else if (a === '--start-after') o.startAfter = Number(next());
    else if (a === '--loop') o.loop = true;
    else if (a === '--quiet') o.quiet = true;
    else if (a === '-h' || a === '--help') {
      console.log('node tools/bot-host.mjs [--base URL] [--length kvik|klassisk|stor|maraton] [--manual] [--start-when N] [--start-after sek] [--loop] [--quiet]');
      process.exit(0);
    } else {
      console.error('Ukendt argument: ' + a);
      process.exit(2);
    }
  }
  if (!LENGTHS[o.length]) throw new Error('Ukendt længde: ' + o.length);
  return o;
}

const opt = parseArgs(process.argv.slice(2));
const clock = createClock();
const api = createApi({ base: opt.base, clock });
const t0 = Date.now();
const stamp = () => {
  const s = (Date.now() - t0) / 1000;
  return `[${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(1).padStart(4, '0')}]`;
};
const log = (...a) => console.log(stamp(), ...a);
const catName = (id) => (CATEGORY_BY_ID[id] ? CATEGORY_BY_ID[id].name : id || '?');

async function main() {
  try {
    await clock.sync(api, 5);
  } catch (e) {
    /* ignorér – createRoom fejler så tydeligt */
  }
  let room;
  for (let i = 0; i < 10 && !room; i += 1) {
    try {
      room = await api.createRoom();
    } catch (e) {
      if (i === 9) {
        console.error(`Kunne ikke oprette et rum på ${opt.base}: ${e.message}`);
        console.error('Kører serveren? node tools/dev-server.mjs --port 8104');
        process.exit(1);
      }
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  const { code, hostKey } = room;
  console.log('');
  console.log(`  Rum: ${code}`);
  console.log(`  Mobil:          ${opt.base}/spil?k=${code}`);
  console.log(`  Fjernbetjening: ${opt.base}/spil?k=${code}&h=${hostKey}`);
  console.log(`  Bots:           node tools/bot-players.mjs --code ${code} --base ${opt.base} --n 6`);
  console.log(`  Længde: ${LENGTHS[opt.length].label} · auto ${opt.manual ? 'fra' : 'til'} · bank ${BANK_ID} (${QUESTIONS.length} spørgsmål)`);
  console.log('');

  const engine = createEngine({
    mechanics: MECHANICS,
    questions: QUESTIONS,
    categories: CATEGORIES,
    bankId: BANK_ID,
    now: () => clock.now(),
    mode: 'fest',
    code,
    hostKey,
    used: [],
  });
  engine.command('length', opt.length);
  if (opt.manual) engine.command('auto', false);

  let polls = 0;
  const link = createHostLink({
    code,
    hostKey,
    api,
    clock,
    onPlayers(changed, gone, meta) {
      polls += 1;
      engine.sync(changed, { gone, polledAt: meta.sentAt });
    },
    interval: () => {
      const p = engine.public();
      return p.phase === 'ask' || p.phase === 'vote' || p.phase === 'wager' || p.phase === 'round' ? 500 : 1000;
    },
    onStatus: (s) => log(`forbindelse: ${s}`),
  });
  engine.subscribe(() => link.publish(engine.public()));
  link.publish(engine.public());

  const names = () => {
    const m = {};
    engine.public().players.forEach((p) => {
      m[p.pid] = p.name;
    });
    return m;
  };

  // --- log af faser og hændelser --------------------------------------------
  let lastKey = '';
  const received = { answers: 0, steps: 0 };
  function describe(p) {
    const r = p.round;
    switch (p.phase) {
      case 'lobby':
        return `lobby · spil ${p.game} · ${p.players.length} spillere`;
      case 'intro':
        return `intro · ${p.players.length} spillere: ${p.players.map((x) => x.name).join(', ')}`;
      case 'vote':
        return p.vote.winner
          ? `afstemning afgjort: ${catName(p.vote.winner)} (${p.vote.options.map((c) => `${catName(c)} ${p.vote.ballots[c].length}`).join(' · ')})`
          : `afstemning (runde ${r.no}/${r.of}): ${p.vote.options.map(catName).join(' / ')}`;
      case 'round':
        return `runde ${r.no}/${r.of}: ${catName(r.cat)} · ${r.qOf} spørgsmål`;
      case 'ask': {
        const q = questionById(p.ask.id);
        const T = ((p.ask.endsAt - p.ask.startsAt) / 1000).toFixed(0);
        return `${r.final ? 'FINALE' : `spørgsmål ${r.qNo}/${r.qOf}`} · step ${p.ask.step} · ${p.ask.id} (${q ? q.type : '?'}, ${T} s)${r.jokers.length ? ' · jokere: ' + r.jokers.map((pid) => names()[pid]).join(', ') : ''}`;
      }
      case 'reveal': {
        const res = p.reveal.results;
        const pids = Object.keys(res);
        const got = pids.filter((pid) => res[pid].value !== null);
        const right = pids.filter((pid) => res[pid].correct);
        received.answers += got.length;
        received.steps += 1;
        const nm = names();
        const top = p.players.slice(0, 3).map((x) => `${x.name} ${x.score}`).join(' · ');
        console.log(`${stamp()} MODTAGET step=${p.reveal.step} ${got.length}/${pids.length} pids=${got.join(',')}`);
        return `afsløring · svar ${got.length}/${pids.length} · rigtige ${right.length} · ${pids
          .map((pid) => `${nm[pid] || pid} ${res[pid].pts >= 0 ? '+' : ''}${res[pid].pts}`)
          .join(', ')} · top: ${top}`;
      }
      case 'scores':
        return `stilling efter runde ${r.no}: ${p.players.map((x) => `${x.rank}. ${x.name} ${x.score}`).join(' · ')}`;
      case 'wager':
        return `Midnatsfinalen: kategori ${catName(p.wager.cat)} – sats nu!`;
      case 'awards': {
        const a = p.awards[p.awardNo - 1];
        return `pris ${p.awardNo}/${p.awards.length}: ${a.emoji} ${a.title} → ${names()[a.pid]} – ${a.text}`;
      }
      case 'podium':
        return `PODIE: ${p.podium.map((pid, i) => `${i + 1}. ${names()[pid]}`).join(' · ') || '(ingen spillere)'} · ${p.players.map((x) => `${x.name} ${x.score}`).join(', ')}`;
      default:
        return p.phase;
    }
  }

  let startTimer = null;
  let podiumAt = 0;
  let done = false;

  function shutdown(codeOut) {
    if (done) return;
    done = true;
    clearInterval(ticker);
    link.stop();
    log(`slut · ${received.steps} afsløringer · ${received.answers} svar modtaget · ${polls} inbox-svar`);
    setTimeout(() => process.exit(codeOut || 0), 50);
  }

  const kicked = {};
  const ticker = setInterval(() => {
    engine.tick();
    const p = engine.public();
    const v = engine.view();
    // Luk hurtigt: hent inbox lige efter endsAt + GRACE.
    if (v.pollAfter && clock.now() >= v.pollAfter && kicked[p.step] !== true) {
      kicked[p.step] = true;
      link.kick();
    }
    for (const e of engine.drain()) {
      const nm = names()[e.pid] || e.pid;
      if (e.type === 'join') log(`+ ${nm} kom ind (${p.players.length} spillere)`);
      else if (e.type === 'back') log(`↺ ${nm} er tilbage`);
      else if (e.type === 'tiebreak') log(`Stemmelighed – sidstepladsen afgør: ${nm} → ${catName(e.cat)}`);
      else if (!opt.quiet && e.type === 'answer') log(`  ← svar fra ${nm} (step ${p.step})`);
      else if (!opt.quiet && e.type === 'fx') log(`  ✦ ${nm}: ${e.kind}${e.e ? ' ' + e.e : ''}`);
      else if (!opt.quiet && e.type === 'joker') log(`  joker ${e.on ? 'sat' : 'fortrudt'}: ${nm}`);
      else if (!opt.quiet && e.type === 'wager') log(`  indsats fra ${nm}`);
    }
    const key = `${p.phase}|${p.step}|${p.vote && p.vote.winner}|${p.awardNo}|${p.game}`;
    if (key !== lastKey) {
      lastKey = key;
      try {
        log(describe(p));
      } catch (e) {
        log(p.phase, '(kunne ikke beskrive: ' + e.message + ')');
      }
    }
    // Automatisk start
    if (!opt.manual && p.phase === 'lobby') {
      if (p.players.length >= opt.startWhen && !startTimer) {
        log(`${p.players.length} spiller(e) klar – starter om ${opt.startAfter} s`);
        startTimer = setTimeout(() => {
          startTimer = null;
          if (engine.public().phase === 'lobby' && engine.public().players.length >= opt.startWhen) engine.command('start');
        }, opt.startAfter * 1000);
      }
    }
    // Uden spillere venter afstemningen på værten: vælg den første.
    if (!opt.manual && p.phase === 'vote' && p.until === null && !p.vote.winner) engine.command('pick', p.vote.options[0]);
    if (p.phase === 'podium') {
      if (!podiumAt) podiumAt = Date.now();
      if (opt.loop && Date.now() - podiumAt > 15000) {
        podiumAt = 0;
        engine.command('again');
      } else if (!opt.loop && !opt.manual && Date.now() - podiumAt > 8000) shutdown(0);
    } else podiumAt = 0;
  }, 200);

  const rl = readline.createInterface({ input: process.stdin });
  rl.on('line', (line) => {
    const [c, ...rest] = line.trim().split(/\s+/);
    const arg = rest.join(' ');
    if (c === 's') engine.command('start');
    else if (c === 'n') engine.command('next');
    else if (c === 'a') engine.command('auto');
    else if (c === 'e') engine.command('end');
    else if (c === 'g') engine.command('again');
    else if (c === 'l') engine.command('length', arg);
    else if (c === 'p') engine.command('pick', arg);
    else if (c === 'k') {
      const pl = engine.public().players.find((x) => x.name === arg || x.pid === arg);
      if (pl) engine.command('kick', pl.pid);
    } else if (c === 'q') shutdown(0);
  });
  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
