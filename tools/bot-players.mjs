#!/usr/bin/env node
// ============================================================================
// BOT-SPILLERE: N "mobiler", der spiller med mod en rigtig server — til at teste storskærmen.
//
//   node tools/bot-players.mjs --code KODE [--base http://localhost:8104] [--n 6] [--skill 0.6]
//                              [--fx] [--slow] [--quick] [--leave 0.1] [--seed 1] [--quiet] [--stay]
//
//  • Kommer ind med danske navne og avatarer, stemmer, sætter joker, svarer i de rigtige
//    value-formater (rigtigt med sandsynlighed --skill) efter en tilfældig tænkepause, og satser
//    i finalen. Bruger site/js/net/api.js præcis som mobilen (createInputSender + createStatePoller).
//    Hvad en bot gør hvornår, bestemmer den fælles bot-hjerne `createBrain` i site/js/dev/sim.js
//    (samme hjerne som det simulerede spil i demo-tilstandene).
//  • --slow: nogle svarer i sidste øjeblik (kladden sendes ved endsAt med t = T, som mobilen gør)
//    eller slet ikke; stemmer og indsatser kommer sent.
//  • --quick: alle svarer, stemmer og satser inden for få sekunder (hurtige gennemspilninger).
//  • --fx: sender raketter og skåle op på skærmen i lobby, afsløring, stilling, priser og podie.
//  • --leave 0.1: ved hver ny runde "mister" hver bot forbindelsen med 10 % sandsynlighed i
//    20–70 s (holder op med at poll'e og skrive) og kommer så ind igen med samme identitet.
//  • Tjekker selv, at intet svar går tabt: hvert svar, serveren bekræftede inden endsAt + GRACE,
//    SKAL stå i afsløringen. Ellers logges "TABT!" og programmet slutter med kode 1.
//  • Stopper 10 s efter podiet (medmindre --stay, eller værten starter et nyt spil).
// ============================================================================

import { createApi, createClock, createInputSender, createStatePoller, newIdentity } from '../site/js/net/api.js';
import { BANK_ID, questionById } from '../site/js/game/bank.js';
import { AVATARS, TIMING } from '../site/js/game/protocol.js';
import { mulberry32 } from '../site/js/lib/rng.js';
import { createBrain, NAMES } from '../site/js/dev/sim.js';

function parseArgs(argv) {
  const o = { base: 'http://localhost:8104', code: '', n: 6, skill: 0.6, fx: false, slow: false, quick: false, leave: 0, seed: Date.now() % 100000, quiet: false, stay: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--base') o.base = next();
    else if (a === '--code') o.code = String(next() || '').toUpperCase();
    else if (a === '--n') o.n = Number(next());
    else if (a === '--skill') o.skill = Number(next());
    else if (a === '--fx') o.fx = true;
    else if (a === '--slow') o.slow = true;
    else if (a === '--quick') o.quick = true;
    else if (a === '--leave') o.leave = Number(next());
    else if (a === '--seed') o.seed = Number(next());
    else if (a === '--quiet') o.quiet = true;
    else if (a === '--stay') o.stay = true;
    else if (a === '-h' || a === '--help') {
      console.log('node tools/bot-players.mjs --code KODE [--base URL] [--n 6] [--skill 0.6] [--fx] [--slow] [--quick] [--leave 0.1] [--seed 1] [--quiet] [--stay]');
      process.exit(0);
    } else {
      console.error('Ukendt argument: ' + a);
      process.exit(2);
    }
  }
  if (!/^[A-Z]{4}$/.test(o.code)) {
    console.error('Angiv rummets kode: --code KXQT');
    process.exit(2);
  }
  o.n = Math.max(1, Math.min(30, Math.floor(o.n) || 1));
  return o;
}

const opt = parseArgs(process.argv.slice(2));
const clock = createClock();
const api = createApi({ base: opt.base, clock });
const rnd = mulberry32(opt.seed);
const t0 = Date.now();
const stamp = () => `[${((Date.now() - t0) / 1000).toFixed(1).padStart(6, ' ')}]`;
const later = (ms, fn) => setTimeout(fn, Math.max(0, ms));
const between = (a, b) => a + rnd() * (b - a);

const totals = { sent: 0, confirmed: 0, inResult: 0, late: 0, lost: 0, notSentInTime: 0 };

class Bot {
  constructor(i) {
    this.i = i;
    this.name = NAMES[i % NAMES.length] + (i >= NAMES.length ? ' ' + (Math.floor(i / NAMES.length) + 1) : '');
    this.avatar = AVATARS[(i * 5 + 3) % AVATARS.length];
    this.pid = null;
    this.secret = null;
    this.state = null;
    this.sent = {}; // step → { at, confirmedAt, endsAt, checked }
    this.handled = {}; // nøgle → true (gør hver ting én gang)
    this.offline = false;
    this.inputs = {};
    this.seenGame = 0;
    this.podiumAt = 0;
  }

  log(...a) {
    if (!opt.quiet) console.log(stamp(), `[${this.name}]`, ...a);
  }

  async join() {
    // Som den rigtige mobil: identiteten vælges FØR første forsøg, så genforsøg aldrig giver dubletter.
    if (!this.pid) Object.assign(this, newIdentity());
    for (let k = 0; ; k += 1) {
      try {
        const body = { name: this.name, avatar: this.avatar, pid: this.pid, secret: this.secret };
        const r = await api.join(opt.code, body);
        this.pid = r.pid;
        this.secret = r.secret;
        if (!this.brain) {
          this.brain = createBrain({
            pid: this.pid,
            skill: opt.skill,
            random: mulberry32(opt.seed * 1000 + this.i),
            slow: opt.slow && this.i % 3 === 0,
            quick: opt.quick,
            fx: opt.fx,
            getQ: questionById,
          });
        }
        break;
      } catch (e) {
        if (e.status === 404) throw new Error(`Rummet ${opt.code} findes ikke`);
        if (e.status === 409) throw new Error(e.message);
        if (k > 20) throw e;
        await new Promise((r) => setTimeout(r, 300 + k * 200));
      }
    }
    this.connect();
  }

  connect() {
    this.offline = false;
    clearInterval(this.thinkTimer);
    this.thinkTimer = setInterval(() => this.think(), 100);
    this.sender = createInputSender({ code: opt.code, pid: this.pid, secret: this.secret, api, initial: this.inputs });
    this.poller = createStatePoller({
      code: opt.code,
      api,
      onState: (st) => this.onState(st),
      interval: (st) => {
        if (!st) return 800;
        if (st.phase === 'ask' || st.phase === 'vote' || st.phase === 'wager' || st.phase === 'round') {
          if (st.until && st.until - clock.now() < 700) return Math.max(250, st.until - clock.now() + 80);
          return 700;
        }
        return 1200;
      },
    });
  }

  disconnect() {
    this.offline = true;
    clearInterval(this.thinkTimer);
    this.inputs = this.sender.get();
    this.sender.stop();
    this.poller.stop();
  }

  set(partial) {
    if (this.offline) return null;
    Object.assign(this.inputs, partial);
    this.sender.set(partial);
    return this.sender.flush();
  }

  once(key) {
    if (this.handled[key]) return false;
    this.handled[key] = true;
    return true;
  }

  onState(st) {
    this.state = st;
    if (st.bank && st.bank !== BANK_ID && this.once('bank')) this.log(`ADVARSEL: anden bank (${st.bank} ≠ ${BANK_ID})`);
    const me = st.players.find((p) => p.pid === this.pid);
    if (!me) {
      if (this.handled.seenSelf && this.once('kicked')) {
        this.log('er ikke længere med (smidt ud?) – stopper');
        this.disconnect();
      }
      return;
    }
    this.handled.seenSelf = true;
    if (st.game !== this.seenGame) {
      this.seenGame = st.game;
      this.podiumAt = 0;
    }
    if (st.phase === 'round' && this.once('round' + st.game + ':' + st.round.no)) {
      if (opt.leave > 0 && rnd() < opt.leave && st.round.no > 1) {
        const ms = between(20000, 70000);
        this.log(`mister forbindelsen i ${(ms / 1000).toFixed(0)} s`);
        this.disconnect();
        later(ms, () => {
          this.log('er tilbage');
          this.join().catch((e) => this.log('kunne ikke komme ind igen: ' + e.message));
        });
        return;
      }
    }
    if (st.phase === 'reveal' && st.reveal && this.once('rev' + st.reveal.step)) this.checkResult(st);
    this.think();

    if (st.phase === 'podium') {
      if (!this.podiumAt) this.podiumAt = Date.now();
    }
  }

  /** Den fælles bot-hjerne (site/js/dev/sim.js) bestemmer, hvad der skal sendes og hvornår. */
  think() {
    const st = this.state;
    if (this.offline || !st) return;
    const patch = this.brain.act(st, clock.now());
    if (!patch) return;
    if (patch.ans) {
      const a = st.ask;
      const rec = { at: clock.now(), confirmedAt: null, endsAt: a.endsAt };
      this.sent[patch.ans.step] = rec;
      totals.sent += 1;
      console.log(`${stamp()} SENDT step=${patch.ans.step} pid=${this.pid} navn=${this.name} t=${patch.ans.t}`);
      const p = this.set(patch);
      if (p) {
        p.then(
          () => {
            rec.confirmedAt = clock.now();
            totals.confirmed += 1;
          },
          () => {},
        );
      }
      return;
    }
    this.set(patch);
  }

  checkResult(st) {
    const rec = this.sent[st.reveal.step];
    if (!rec) return;
    const res = st.reveal.results[this.pid];
    if (res && res.value !== null) {
      totals.inResult += 1;
      this.log(`svar talt med: ${res.label} → ${res.pts >= 0 ? '+' : ''}${res.pts} (i alt ${res.score}, nr. ${res.rank})`);
      return;
    }
    const deadline = rec.endsAt + TIMING.GRACE;
    if (rec.confirmedAt !== null && rec.confirmedAt <= deadline) {
      totals.lost += 1;
      console.log(`${stamp()} TABT! step=${st.reveal.step} pid=${this.pid} navn=${this.name} – bekræftet ${rec.confirmedAt - rec.endsAt} ms efter endsAt, men mangler i afsløringen`);
    } else {
      totals.late += 1;
      this.log(`svaret nåede ikke frem i tide (bekræftet ${rec.confirmedAt === null ? 'aldrig' : rec.confirmedAt - rec.endsAt + ' ms efter endsAt'})`);
    }
  }
}

async function main() {
  try {
    await clock.sync(api, 5);
  } catch (e) {
    /* prøv alligevel */
  }
  console.log(`${stamp()} ${opt.n} bots går ind i rum ${opt.code} på ${opt.base} (skill ${opt.skill}${opt.slow ? ', langsomme' : ''}${opt.fx ? ', fyrværkeri' : ''}${opt.leave ? `, forsvinder ${opt.leave * 100} %` : ''}, frø ${opt.seed})`);
  const bots = [];
  for (let i = 0; i < opt.n; i += 1) {
    const b = new Bot(i + Math.floor(opt.seed % 7));
    bots.push(b);
    try {
      await b.join();
      b.log(`er med (${b.avatar})`);
    } catch (e) {
      console.error(`${stamp()} ${b.name} kom ikke ind: ${e.message}`);
      if (/findes ikke/.test(e.message)) process.exit(1);
    }
    await new Promise((r) => setTimeout(r, between(150, 700)));
  }

  const finish = (code) => {
    bots.forEach((b) => {
      if (!b.offline && b.sender) b.disconnect();
    });
    console.log(
      `${stamp()} RESULTAT: sendt ${totals.sent} · bekræftet ${totals.confirmed} · talt med ${totals.inResult} · for sent (netværk) ${totals.late} · TABT ${totals.lost}`,
    );
    setTimeout(() => process.exit(code), 50);
  };

  setInterval(() => {
    if (opt.stay) return;
    const done = bots.filter((b) => b.state && b.state.phase === 'podium' && b.podiumAt && Date.now() - b.podiumAt > 10000);
    if (done.length && done.length === bots.filter((b) => !b.offline).length) finish(totals.lost ? 1 : 0);
  }, 1000);
  process.on('SIGINT', () => finish(totals.lost ? 1 : 0));
  process.on('SIGTERM', () => finish(totals.lost ? 1 : 0));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
