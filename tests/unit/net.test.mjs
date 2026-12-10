// Integrationstest: klientens netværkslag (site/js/net/api.js) mod dev-serveren.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startDevServer } from '../../tools/dev-server.mjs';
import {
  createApi, createClock, createInputSender, createStatePoller, createHostLink, newIdentity, ApiError,
} from '../../site/js/net/api.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, ms = 10000, what = 'betingelse') {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await sleep(20);
  }
  throw new Error('Timeout: ' + what);
}

/** Pak et api ind og tæl kald pr. metode (og saml PUT-versioner). */
function counting(a) {
  const calls = {};
  const puts = [];
  const wrapped = {};
  for (const k of Object.keys(a)) {
    if (typeof a[k] !== 'function') continue;
    wrapped[k] = (...args) => {
      calls[k] = (calls[k] || 0) + 1;
      if (k === 'putState') puts.push(args[2]);
      return a[k](...args);
    };
  }
  return { api: wrapped, calls, puts };
}

describe('net: klientlag mod dev-server (ingen fejl)', () => {
  let srv;
  let a;
  before(async () => {
    srv = await startDevServer({ port: 0, host: '127.0.0.1', quiet: true });
    a = createApi({ base: srv.url, clock: createClock() });
  });
  after(() => srv.close());

  test('statiske filer og omskrivning', async () => {
    const r = await fetch(srv.url + '/js/game/protocol.js');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /text\/javascript/);
    assert.equal(r.headers.get('cache-control'), 'no-cache');
    const trav = await fetch(srv.url + '/%2e%2e/package.json');
    assert.equal(trav.status, 404);
    const api404 = await fetch(srv.url + '/api/findes-ikke');
    assert.equal(api404.status, 404);
    assert.equal((await api404.json()).error, 'not_found');
  });

  test('fuldt flow: rum, join, inputs, inbox, publish, poller (same-vejen)', async (t) => {
    const stops = [];
    t.after(() => stops.forEach((s) => s.stop()));
    const { code, hostKey } = await a.createRoom();
    const me = await a.join(code, { name: 'Mette', avatar: '🎩' });
    assert.ok(me.pid && me.secret);

    const seen = {};
    const hostCalls = counting(a);
    const link = createHostLink({
      code, hostKey, api: hostCalls.api, interval: () => 100,
      onPlayers: (changed, gone) => {
        Object.assign(seen, changed);
        gone.forEach((p) => delete seen[p]);
      },
    });
    stops.push(link);
    await waitFor(() => seen[me.pid], 3000, 'spilleren dukker op i inbox');
    assert.equal(seen[me.pid].name, 'Mette');

    const sender = createInputSender({ code, pid: me.pid, secret: me.secret, api: a });
    stops.push(sender);
    sender.set({ vote: { step: 1, cat: 'sport' } });
    sender.set({ ans: { step: 2, value: 3, t: 1234 } });
    await sender.flush();
    assert.deepEqual(sender.get(), { vote: { step: 1, cat: 'sport' }, ans: { step: 2, value: 3, t: 1234 } });
    await waitFor(() => seen[me.pid].in.ans, 3000, 'svaret når værten');
    assert.deepEqual(seen[me.pid].in, { vote: { step: 1, cat: 'sport' }, ans: { step: 2, value: 3, t: 1234 } });

    // Poller
    const states = [];
    const pollCalls = counting(a);
    const sameCount = { n: 0 };
    const origGet = pollCalls.api.getState;
    pollCalls.api.getState = (...args) => origGet(...args).then((r) => {
      if (r.same) sameCount.n++;
      return r;
    });
    const poller = createStatePoller({ code, api: pollCalls.api, interval: () => 60, onState: (s, v) => states.push({ s, v }) });
    stops.push(poller);
    await waitFor(() => states.length >= 1, 3000, 'første tilstand');
    assert.equal(states[0].s, null); // ingen tilstand udgivet endnu
    const v1 = await link.publish({ phase: 'lobby', n: 1 });
    assert.ok(v1 >= 1);
    await waitFor(() => states.some((x) => x.s && x.s.n === 1), 3000, 'lobby-tilstand');
    await sleep(800); // interval-gulvet er 250 ms
    assert.ok(sameCount.n >= 2, 'poller bruger same-vejen');
    const before = states.length;
    await sleep(300);
    assert.equal(states.length, before, 'onState kaldes kun ved ændringer');
    await link.publish({ phase: 'intro', n: 2 });
    await waitFor(() => states[states.length - 1].s.n === 2, 3000, 'intro');
    poller.stop();
    sender.stop();
    link.stop();
  });

  test('publish 20 gange hurtigt: nyeste tilstand vinder, v vokser', async () => {
    const { code, hostKey } = await a.createRoom();
    const c = counting(a);
    const link = createHostLink({ code, hostKey, api: c.api, interval: () => 5000, onPlayers: () => {} });
    const proms = [];
    for (let i = 1; i <= 20; i++) {
      proms.push(link.publish({ phase: 'ask', i }));
      if (i % 5 === 0) await sleep(3); // nogle i samme tick, nogle spredt
    }
    const vs = await Promise.all(proms);
    const last = await a.getState(code);
    assert.equal(last.state.i, 20);
    assert.ok(c.puts.length < 20, `samlet (${c.puts.length} PUT)`);
    for (let i = 1; i < c.puts.length; i++) assert.ok(c.puts[i] > c.puts[i - 1], 'v vokser');
    assert.equal(last.v, c.puts[c.puts.length - 1]);
    for (let i = 1; i < vs.length; i++) assert.ok(vs[i] >= vs[i - 1]);
    link.stop();
  });

  test('vært genindlæst: ny link starter fra v=0 og springer forbi gemt v (409 stale)', async () => {
    const { code, hostKey } = await a.createRoom();
    await a.putState(code, hostKey, 50, { gammel: true });
    const link = createHostLink({ code, hostKey, api: a, interval: () => 5000, onPlayers: () => {} });
    const v = await link.publish({ ny: true });
    assert.ok(v > 50);
    assert.deepEqual((await a.getState(code)).state, { ny: true });
    link.stop();
  });

  test('sender: 409 stale (nyere n gemt) → springer forbi og gemmer', async () => {
    const { code, hostKey } = await a.createRoom();
    const me = await a.join(code, { name: 'Ur', avatar: '🕛' });
    await a.sendInputs(code, { pid: me.pid, secret: me.secret, in: { fra: 'fremtiden' }, n: Date.now() + 1e9 });
    const sender = createInputSender({ code, pid: me.pid, secret: me.secret, api: a });
    sender.set({ ans: { step: 1, value: 2, t: 3 } });
    await sender.flush();
    const box = await a.inbox(code, hostKey, {});
    assert.deepEqual(box.players[me.pid].in, { ans: { step: 1, value: 2, t: 3 } });
    sender.stop();
  });

  test('sender: forkert secret → gone, flush afvises', async () => {
    const { code } = await a.createRoom();
    const me = await a.join(code, { name: 'X', avatar: '🎩' });
    const statuses = [];
    const sender = createInputSender({ code, pid: me.pid, secret: 'forkert', api: a, onStatus: (s) => statuses.push(s) });
    sender.set({ ans: 1 });
    await assert.rejects(sender.flush(), (e) => e instanceof ApiError && e.status === 403);
    assert.deepEqual(statuses, ['gone']);
    sender.stop();
  });

  test('sender: puls genskriver og opdaterer seenAt', async () => {
    const { code, hostKey } = await a.createRoom();
    const me = await a.join(code, { name: 'Puls', avatar: '🎩' });
    const sender = createInputSender({ code, pid: me.pid, secret: me.secret, api: a, heartbeat: 150 });
    const first = (await a.inbox(code, hostKey, {})).players[me.pid].seenAt;
    await sleep(500);
    const later = (await a.inbox(code, hostKey, {})).players[me.pid].seenAt;
    assert.ok(later > first, 'seenAt er opdateret af pulsen');
    sender.stop();
  });

  test('poller: ukendt rum → gone', async () => {
    const statuses = [];
    const poller = createStatePoller({ code: 'ZZZZ', api: a, onState: () => {}, onStatus: (s) => statuses.push(s) });
    await waitFor(() => statuses.includes('gone'), 3000, 'gone');
    poller.stop();
  });

  test('poller: interval null = pause, kick() poller', async () => {
    const { code, hostKey } = await a.createRoom();
    const c = counting(a);
    const states = [];
    const poller = createStatePoller({ code, api: c.api, interval: () => null, onState: (s) => states.push(s) });
    await waitFor(() => states.length === 1, 2000, 'første');
    await a.putState(code, hostKey, 1, { k: 1 });
    await sleep(300);
    assert.equal(c.calls.getState, 1);
    poller.kick();
    await waitFor(() => states.length === 2, 2000, 'efter kick');
    assert.deepEqual(states[1], { k: 1 });
    poller.stop();
  });
});

describe('net: createHostLink — onPlayers(changed, gone, meta) og kick()', () => {
  test('kaldes efter hvert svar (også uden ændringer), meta i server-ms, kick under hentning', { timeout: 30000 }, async () => {
    const SKEW = 5000;
    const srv = await startDevServer({ port: 0, host: '127.0.0.1', quiet: true, lag: 200, now: () => Date.now() + SKEW });
    const stops = [];
    try {
      const clk = createClock();
      const a = createApi({ base: srv.url, clock: clk });
      await clk.sync(a, 3);
      const { code, hostKey } = await a.createRoom();
      const me = await a.join(code, { name: 'Sen', avatar: '🕛' });
      const calls = [];
      const link = createHostLink({
        code, hostKey, api: a, clock: clk, interval: () => 60000,
        onPlayers: (changed, gone, meta) => calls.push({ changed, gone, meta }),
      });
      stops.push(link);
      await waitFor(() => calls.length === 1, 5000, 'første inbox');
      assert.deepEqual(Object.keys(calls[0].changed), [me.pid]);
      const m0 = calls[0].meta;
      assert.ok(m0.sentAt <= m0.receivedAt);
      assert.ok(Math.abs(m0.receivedAt - (Date.now() + SKEW)) < 300, 'meta er i server-ms');

      // Ingen ændringer → onPlayers kaldes alligevel, med tomme lister
      link.kick();
      await waitFor(() => calls.length === 2, 5000, 'kick uden ændringer');
      assert.deepEqual([calls[1].changed, calls[1].gone], [{}, []]);

      // Lukkereglen: et svar gemt før "deadline", derefter kick → et svar med sentAt efter
      // deadline indeholder svaret. Kick to gange, mens en hentning er i luften.
      const sender = createInputSender({ code, pid: me.pid, secret: me.secret, api: a });
      stops.push(sender);
      link.kick(); // hentning i luften (sendt FØR svaret)
      sender.set({ ans: { step: 1, value: 3, t: 1500 } });
      await sender.flush();
      const deadline = clk.now();
      link.kick();
      link.kick(); // samles: én ekstra hentning efter den igangværende
      await waitFor(() => calls.some((c) => c.meta.sentAt > deadline), 5000, 'svar sendt efter deadline');
      const after = calls.filter((c) => c.meta.sentAt > deadline);
      assert.equal(after.length, 1, 'to kick() under en hentning giver én ekstra hentning');
      const seenAns = calls.some((c) => c.changed[me.pid] && c.changed[me.pid].in.ans && c.changed[me.pid].in.ans.step === 1);
      assert.ok(seenAns, 'svaret er set senest i svaret med sentAt efter deadline');
      for (let i = 1; i < calls.length; i++) assert.ok(calls[i].meta.sentAt >= calls[i - 1].meta.sentAt);
    } finally {
      stops.forEach((x) => x.stop());
      await srv.close();
    }
  });
});

describe('net: urkorrektion', () => {
  test('clock.sync finder serverens forskydning', async () => {
    const SKEW = 3_600_000 + 1234;
    const srv = await startDevServer({ port: 0, host: '127.0.0.1', quiet: true, lag: 40, now: () => Date.now() + SKEW });
    try {
      const clk = createClock();
      const a = createApi({ base: srv.url, clock: clk });
      await clk.sync(a, 6);
      // Med 20–60 ms tilfældig forsinkelse (asymmetrisk fordelt før/efter) er fejlen højst ~halvdelen af rundturen.
      assert.ok(Math.abs(clk.offset - SKEW) < 60, `offset ${clk.offset} ≈ ${SKEW}`);
      assert.ok(Math.abs(clk.now() - (Date.now() + SKEW)) < 60);
      assert.ok(clk.rtt > 0 && clk.rtt < 200);
    } finally {
      await srv.close();
    }
  });

  test('clock: vælger målingen med kortest rundtur; små ændringer glides ind', async () => {
    const clk = createClock();
    const t = performance.now();
    clk.sample(t - 400, t, Date.now() + 5000); // langsom måling
    clk.sample(t - 10, t, Date.now() + 1000); // hurtig måling → vinder (stort spring tages straks)
    assert.ok(Math.abs(clk.offset - 1000) < 30, String(clk.offset));
    clk.sample(t - 5, t, Date.now() + 1200); // endnu hurtigere, lille ændring → glides
    const o1 = clk.offset;
    assert.ok(o1 < 1100, 'hopper ikke straks');
    await sleep(1100);
    assert.ok(clk.offset > o1, 'glider mod det nye estimat');
  });

  test('clock: en måling taget hen over søvn (de to ure er uenige om rundturen) kasseres', () => {
    const clk = createClock();
    const t = performance.now();
    const w = Date.now();
    // Normal måling: 80 ms rundtur på begge ure, serveren er 2 s foran
    clk.sample(t - 80, t, w - 40 + 2000, w - 80, w);
    assert.ok(Math.abs(clk.offset - 2000) < 5, String(clk.offset));
    // Telefonen sov 30 s midt i kaldet: perfNow siger 20 ms, væguret 30 s. Svaret er 30 s gammelt.
    clk.sample(t - 20, t, w - 30000 + 2000, w - 30020, w);
    assert.ok(Math.abs(clk.offset - 2000) < 5, 'søvn-målingen må ikke vinde: ' + clk.offset);
    assert.equal(Math.round(clk.rtt), 80);
    // Væguret blev stillet et minut frem midt i kaldet: kasseres også
    clk.sample(t - 15, t, w + 2000, w - 60015, w);
    assert.equal(Math.round(clk.rtt), 80);
    // Lidt uenighed (afrunding, NTP-justering) er i orden
    clk.sample(t - 30, t, w - 15 + 2000, w - 60, w);
    assert.equal(Math.round(clk.rtt), 30);
    // Uden vægurstider (ældre kaldere, tests) virker målingen som før
    const old = createClock();
    old.sample(t - 10, t, Date.now() + 700);
    assert.ok(Math.abs(old.offset - 700) < 30, String(old.offset));
    // En sovende første måling giver ikke et synkroniseret ur
    const cold = createClock();
    cold.sample(t - 20, t, w - 30000, w - 30020, w);
    assert.equal(cold.synced, false);
  });

  test('newIdentity: gyldigt pid og hemmelighed, forskellige hver gang', () => {
    const ids = Array.from({ length: 200 }, () => newIdentity());
    for (const id of ids) {
      assert.match(id.pid, /^[a-z0-9]{10}$/);
      assert.match(id.secret, /^[A-Za-z0-9_-]{32}$/);
    }
    assert.equal(new Set(ids.map((x) => x.pid)).size, 200);
    assert.equal(new Set(ids.map((x) => x.secret)).size, 200);
  });
});

describe('net: tilmelding er idempotent (svaret bliver væk)', () => {
  test('join-svaret tabes to gange: mobilen prøver igen med samme identitet → én spiller', async () => {
    const srv = await startDevServer({ port: 0, host: '127.0.0.1', quiet: true });
    try {
      const good = createApi({ base: srv.url, clock: createClock() });
      // Et net, hvor forespørgslen NÅR serveren, men svaret aldrig kommer hjem (de første to gange)
      let drop = 2;
      const lossy = createApi({
        base: srv.url,
        clock: createClock(),
        fetch: async (u, i) => {
          const res = await fetch(u, i);
          if (String(u).endsWith('/join') && drop > 0) {
            drop -= 1;
            await res.arrayBuffer();
            throw new TypeError('forbindelsen røg');
          }
          return res;
        },
      });
      const { code, hostKey } = await good.createRoom();
      const me = newIdentity();
      let got = null;
      let tries = 0;
      while (!got) {
        tries += 1;
        try {
          got = await lossy.join(code, { name: 'Mette', avatar: '🎩', pid: me.pid, secret: me.secret });
        } catch (e) {
          assert.equal(e.code, 'network');
        }
      }
      assert.equal(tries, 3);
      assert.equal(got.pid, me.pid);
      assert.equal(got.secret, me.secret);
      assert.equal(got.rejoined, true); // spilleren blev oprettet allerede ved første forsøg
      const inbox = await good.inbox(code, hostKey, {});
      assert.deepEqual(Object.keys(inbox.players), [me.pid]);
      // Uden identitet (gammel klient) ville hvert forsøg have givet en ny spiller — også det virker stadig
      const legacy = await good.join(code, { name: 'Gammel', avatar: '🎩' });
      assert.match(legacy.pid, /^[a-z0-9]{10}$/);
      assert.notEqual(legacy.pid, me.pid);
    } finally {
      await srv.close();
    }
  });
});

describe('net: robusthed (lag 150 ms, 25 % fejl)', () => {
  test('12 samtidige spillere: ALLE svar når frem, ingen ældre skrivning vinder', { timeout: 120000 }, async () => {
    const srv = await startDevServer({ port: 0, host: '127.0.0.1', quiet: true, lag: 150, fail: 0.25 });
    const stops = [];
    try {
      const a = createApi({ base: srv.url, clock: createClock(), timeout: 4000 });
      // Opsætning med genforsøg (selve opsætningen er ikke det, der testes)
      const retry = async (fn) => {
        for (;;) {
          try {
            return await fn();
          } catch (e) {
            if (e.status && e.status !== 503) throw e;
            await sleep(50);
          }
        }
      };
      const { code, hostKey } = await retry(() => a.createRoom());
      const N = 12;
      const STEPS = 12;
      const players = [];
      for (let i = 0; i < N; i++) {
        // Join kan i sjældne tilfælde lykkes på serveren, mens svaret tabes → en ekstra
        // "spøgelsesspiller". Det er OK; vi følger kun dem, vi fik svar for.
        players.push(await retry(() => a.join(code, { name: 'Spiller ' + (i + 1), avatar: '🥂' })));
      }

      // Værten: følg hvert spillerdokument; et ældre svar må aldrig dukke op efter et nyere.
      const lastStep = {};
      const regressions = [];
      const statuses = new Set();
      const link = createHostLink({
        code, hostKey, api: a, interval: () => 250, onStatus: (s) => statuses.add('host:' + s),
        onPlayers: (changed) => {
          for (const pid in changed) {
            const step = (changed[pid].in.ans && changed[pid].in.ans.step) || 0;
            if (lastStep[pid] !== undefined && step < lastStep[pid]) regressions.push({ pid, from: lastStep[pid], to: step });
            lastStep[pid] = step;
          }
        },
      });

      // Spillerne: STEPS svar hver, med tilfældige pauser (nogle hurtigere end rundturen,
      // så nyere tilstand opstår, mens en skrivning er i luften), plus en stemme undervejs.
      const senders = players.map((p) =>
        createInputSender({ code, pid: p.pid, secret: p.secret, api: a, onStatus: (s) => statuses.add('player:' + s) }));
      stops.push(link, ...senders);
      await Promise.all(senders.map(async (s, i) => {
        for (let step = 1; step <= STEPS; step++) {
          s.set({ ans: { step, value: (i * 7 + step) % 4, t: step * 100 } });
          if (step === 5) s.set({ vote: { step: 99, cat: 'kultur' } });
          await sleep(Math.random() * 400);
        }
        await s.flush();
      }));

      // Facit direkte fra serveren
      const box = await retry(() => a.inbox(code, hostKey, {}));
      for (let i = 0; i < N; i++) {
        const doc = box.players[players[i].pid];
        assert.ok(doc, 'spiller findes');
        assert.deepEqual(doc.in, { ans: { step: STEPS, value: (i * 7 + STEPS) % 4, t: STEPS * 100 }, vote: { step: 99, cat: 'kultur' } });
      }
      // Værten ser også alles sidste svar
      await waitFor(() => players.every((p) => lastStep[p.pid] === STEPS), 20000, 'værten ser alle sidste svar');
      assert.deepEqual(regressions, [], 'ingen ældre skrivning vandt');

      // Publicér 20 gange hurtigt under samme forhold
      const putVs = [];
      const c = counting(a);
      const origPut = c.api.putState;
      c.api.putState = (...args) => {
        putVs.push(args[2]);
        return origPut(...args);
      };
      const link2 = createHostLink({ code, hostKey, api: c.api, interval: () => 10000, onPlayers: () => {} });
      stops.push(link2);
      const ps = [];
      for (let i = 1; i <= 20; i++) {
        ps.push(link2.publish({ phase: 'ask', i }));
        await sleep(Math.random() * 40);
      }
      await Promise.all(ps);
      const st = await retry(() => a.getState(code));
      assert.equal(st.state.i, 20);
      for (let i = 1; i < putVs.length; i++) assert.ok(putVs[i] > putVs[i - 1]);

      console.log(`# robusthed: ${srv.stats.api} API-kald, ${srv.stats.failedBefore} fejlet før + ${srv.stats.failedAfter} efter behandling; status set: ${[...statuses].join(', ')}`);
      assert.ok(srv.stats.failedBefore > 5 && srv.stats.failedAfter > 5, 'der blev faktisk simuleret fejl før og efter behandling');
    } finally {
      stops.forEach((x) => x.stop());
      await srv.close();
    }
  });

  test('opgivet (timeout) skrivning, der lander senere, overskriver aldrig en nyere', async () => {
    const srv = await startDevServer({ port: 0, host: '127.0.0.1', quiet: true });
    const stops = [];
    try {
      const setup = createApi({ base: srv.url, clock: createClock() });
      // fetch, der "hænger" den første /in-forespørgsel i 1,5 s og først DEREFTER sender
      // den til serveren — uden at kunne afbrydes (den er allerede på vej gennem nettet).
      let held = 0;
      const landed = [];
      const slowFetch = (url, init) => {
        if (url.endsWith('/in') && held++ === 0) {
          const { signal, ...rest } = init;
          void signal;
          return new Promise((resolve) => setTimeout(resolve, 1500))
            .then(() => fetch(url, rest))
            .then((r) => {
              landed.push(r.status);
              return new Response('{}', { status: 499 }); // klienten har opgivet den for længst
            });
        }
        return fetch(url, init);
      };
      const a = createApi({ base: srv.url, clock: createClock(), fetch: slowFetch, timeout: 200 });
      const { code, hostKey } = await setup.createRoom();
      const me = await setup.join(code, { name: 'Langsom', avatar: '🐢' });
      const sender = createInputSender({ code, pid: me.pid, secret: me.secret, api: a });
      stops.push(sender);
      sender.set({ ans: { step: 1, value: 'gammel', t: 1 } });
      await sleep(250); // første skrivning er nu opgivet (timeout) og venter på at lande
      sender.set({ ans: { step: 2, value: 'ny', t: 2 } });
      await sender.flush();
      await waitFor(() => landed.length === 1, 3000, 'den gamle lander');
      assert.equal(landed[0], 409, 'serveren afviste den gamle skrivning');
      const box = await setup.inbox(code, hostKey, {});
      assert.deepEqual(box.players[me.pid].in.ans, { step: 2, value: 'ny', t: 2 });
      sender.stop();

      // Kontrol: UDEN n (rækkefølgetal) ville den gamle have vundet.
      const other = await setup.join(code, { name: 'Kontrol', avatar: '🐢' });
      await setup.sendInputs(code, { pid: other.pid, secret: other.secret, in: { ans: 'ny' } });
      await setup.sendInputs(code, { pid: other.pid, secret: other.secret, in: { ans: 'gammel' } });
      const box2 = await setup.inbox(code, hostKey, {});
      assert.equal(box2.players[other.pid].in.ans, 'gammel');
    } finally {
      stops.forEach((x) => x.stop());
      await srv.close();
    }
  });
});

// ----------------------------------------------------------------------------
// Netlify-adapteren mod det RIGTIGE @netlify/blobs-klientbibliotek og pakkens
// lokale BlobsServer (samme HTTP-protokol som produktion, inkl. etags = MD5,
// onlyIfNew/onlyIfMatch og stærk konsistens via uncachedEdgeURL).
// ----------------------------------------------------------------------------
describe('netlify/functions/api.mjs mod BlobsServer', () => {
  test('hele API-flowet gennem adapteren + blob-operationer pr. kald', { timeout: 60000 }, async () => {
    const { BlobsServer } = await import('@netlify/blobs/server');
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nq26-blobs-'));
    const ops = [];
    const token = 'test-token';
    const server = new BlobsServer({ directory: dir, token, onRequest: ({ type }) => ops.push(type) });
    const { port } = await server.start();
    const edge = `http://127.0.0.1:${port}`;
    const prevCtx = process.env.NETLIFY_BLOBS_CONTEXT;
    process.env.NETLIFY_BLOBS_CONTEXT = Buffer.from(
      JSON.stringify({ edgeURL: edge, uncachedEdgeURL: edge, token, siteID: 'nq26-test' }),
    ).toString('base64');
    try {
      const mod = await import('../../netlify/functions/api.mjs');
      assert.deepEqual(mod.config, { path: '/api/*' });
      const waits = [];
      const context = { waitUntil: (p) => waits.push(p) };
      const perCall = {};
      const call = async (label, method, p, body, headers = {}) => {
        ops.length = 0;
        const init = { method, headers: { ...headers } };
        if (body !== undefined) {
          init.body = JSON.stringify(body);
          init.headers['content-type'] = 'application/json';
        }
        const res = await mod.default(new Request('https://quiz.example' + p, init), context);
        await Promise.all(waits.splice(0));
        const counts = {};
        for (const t of ops) counts[t] = (counts[t] || 0) + 1;
        if (label) perCall[label] = counts;
        assert.equal(res.headers.get('cache-control'), 'no-store');
        return { status: res.status, data: await res.json() };
      };

      assert.equal((await call('ping', 'GET', '/api/ping')).status, 200);
      const created = await call('createRoom', 'POST', '/api/rooms');
      assert.equal(created.status, 201);
      const { code, hostKey } = created.data;
      const H = { 'x-host-key': hostKey };

      const s0 = await call('getState', 'GET', `/api/rooms/${code}`);
      assert.deepEqual([s0.status, s0.data.v, s0.data.state], [200, 0, null]);
      assert.equal((await call(null, 'GET', '/api/rooms/ZZZZ')).status, 404);

      const j = await call('join', 'POST', `/api/rooms/${code}/join`, { name: 'Mette', avatar: '🎩' });
      assert.equal(j.status, 201);
      const { pid, secret } = j.data;
      const j2 = await call(null, 'POST', `/api/rooms/${code}/join`, { name: 'Lars', avatar: '👑' });
      const rj = await call('rejoin', 'POST', `/api/rooms/${code}/join`, { name: 'Mette K', avatar: '🎩', pid, secret });
      assert.equal(rj.status, 200);

      const i1 = await call('in', 'POST', `/api/rooms/${code}/in`, { pid, secret, in: { ans: { step: 1, value: 2, t: 3 } }, n: 10 });
      assert.deepEqual(i1.data.ok, true);
      const old = await call(null, 'POST', `/api/rooms/${code}/in`, { pid, secret, in: { ans: 'gammel' }, n: 9 });
      assert.equal(old.status, 409, 'onlyIfMatch/n virker mod rigtige Blobs');
      assert.equal((await call(null, 'POST', `/api/rooms/${code}/in`, { pid, secret: 'x', in: {}, n: 11 })).status, 403);

      const b1 = await call('inboxAll', 'POST', `/api/rooms/${code}/inbox`, { known: {} }, H);
      assert.deepEqual(Object.keys(b1.data.players).sort(), [pid, j2.data.pid].sort());
      assert.equal(b1.data.players[pid].name, 'Mette K');
      assert.deepEqual(b1.data.players[pid].in, { ans: { step: 1, value: 2, t: 3 } });
      assert.ok(!JSON.stringify(b1.data).includes('secretHash'));
      const b2 = await call('inboxNoChange', 'POST', `/api/rooms/${code}/inbox`, { known: b1.data.etags }, H);
      assert.deepEqual([b2.data.players, b2.data.gone], [{}, []]);
      await call(null, 'POST', `/api/rooms/${code}/in`, { pid, secret, in: { ans: { step: 2, value: 0, t: 1 } }, n: 12 });
      const b3 = await call('inboxOneChanged', 'POST', `/api/rooms/${code}/inbox`, { known: { ...b1.data.etags, abcdefghij: '"x"' } }, H);
      assert.deepEqual(Object.keys(b3.data.players), [pid]);
      assert.deepEqual(b3.data.gone, ['abcdefghij']);

      assert.equal((await call(null, 'PUT', `/api/rooms/${code}`, { v: 1, state: {} }, { 'x-host-key': 'forkert' })).status, 403);
      const put = await call('putState', 'PUT', `/api/rooms/${code}`, { v: 1, state: { phase: 'lobby' } }, H);
      assert.deepEqual(put.data.v, 1);
      assert.equal((await call(null, 'PUT', `/api/rooms/${code}`, { v: 1, state: { phase: 'x' } }, H)).status, 409);
      const same = await call('getStateSame', 'GET', `/api/rooms/${code}?v=1`);
      assert.equal(same.data.same, true);
      const full = await call(null, 'GET', `/api/rooms/${code}?v=0`);
      assert.deepEqual(full.data.state, { phase: 'lobby' });

      // Oprydning mod rigtige Blobs: et rum "fra i forgårs".
      const { cleanup } = await import('../../server/room-logic.mjs');
      const st = mod.openStore();
      const deleted = await cleanup(st, Date.now() + 49 * 3600 * 1000);
      assert.ok(deleted >= 4);
      assert.equal((await call(null, 'GET', `/api/rooms/${code}`)).status, 404);

      // Uventet fejl → 500 med generisk besked (ugyldigt miljø)
      process.env.NETLIFY_BLOBS_CONTEXT = '';
      const origErr = console.error;
      console.error = () => {};
      try {
        const bad = await call(null, 'GET', `/api/rooms/${code}`);
        assert.equal(bad.status, 500);
        assert.equal(bad.data.error, 'server_error');
      } finally {
        console.error = origErr;
      }
      console.log('# blob-operationer pr. kald (rigtig @netlify/blobs + BlobsServer, varm instans):', JSON.stringify(perCall));
      assert.deepEqual(perCall.getStateSame, { get: 1 });
      assert.deepEqual(perCall.in, { get: 1, set: 1 });
      assert.deepEqual(perCall.inboxNoChange, { list: 1 });
    } finally {
      if (prevCtx === undefined) delete process.env.NETLIFY_BLOBS_CONTEXT;
      else process.env.NETLIFY_BLOBS_CONTEXT = prevCtx;
      await server.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
