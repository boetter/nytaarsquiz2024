// Tests af server/room-logic.mjs (ren logik, hukommelseslager).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { handleApi, createMemoryStore, cleanName, cleanAvatar, cleanup, CODE_RE, LIMITS } from '../../server/room-logic.mjs';
import { MAX_PLAYERS, NAME_MAX } from '../../site/js/game/protocol.js';

function harness(extra = {}) {
  const store = createMemoryStore();
  let t = 1_800_000_000_000;
  const opts = { now: () => t, cleanupP: 0, log: () => {}, ...extra };
  async function call(method, path, { body, headers, raw } = {}) {
    const init = { method, headers: { ...(headers || {}) } };
    if (raw !== undefined) init.body = raw;
    else if (body !== undefined) {
      init.body = JSON.stringify(body);
      init.headers['content-type'] = 'application/json';
    }
    const res = await handleApi(new Request('http://x' + path, init), store, opts);
    const data = await res.json();
    return { status: res.status, data, headers: res.headers };
  }
  return {
    store,
    call,
    advance: (ms) => (t += ms),
    get t() {
      return t;
    },
  };
}

async function room(h) {
  const r = await h.call('POST', '/api/rooms');
  assert.equal(r.status, 201);
  return r.data;
}
async function join(h, code, name = 'Mette', extra = {}) {
  return h.call('POST', `/api/rooms/${code}/join`, { body: { name, avatar: '🎩', ...extra } });
}

describe('room-logic', () => {
  test('ping: now + no-store', async () => {
    const h = harness();
    const r = await h.call('GET', '/api/ping');
    assert.equal(r.status, 200);
    assert.deepEqual(r.data, { ok: true, now: h.t });
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.match(r.headers.get('content-type'), /application\/json/);
  });

  test('opret rum: kode, nøgle, kun hash gemt, tom tilstand', async () => {
    const h = harness();
    const { code, hostKey } = await room(h);
    assert.match(code, CODE_RE);
    assert.ok(hostKey.length >= 40);
    const meta = h.store.data.get(`rooms/${code}/meta`).text;
    assert.ok(!meta.includes(hostKey));
    assert.match(JSON.parse(meta).hostKeyHash, /^[0-9a-f]{64}$/);
    const s = await h.call('GET', `/api/rooms/${code}`);
    assert.deepEqual(s.data, { v: 0, state: null, now: h.t });
  });

  test('rumkode-kollision: prøver en ny kode', async () => {
    // Første fire bytes giver samme kode to gange, derefter en anden.
    const seq = [[0, 0, 0, 0], [0, 0, 0, 0], [1, 2, 3, 4]];
    let i = 0;
    const rnd = (n) => {
      if (n === 4) return Uint8Array.from(seq[Math.min(i++, seq.length - 1)]);
      return crypto.getRandomValues(new Uint8Array(n));
    };
    const h = harness({ randomBytes: rnd });
    const a = await room(h);
    const b = await room(h);
    assert.equal(a.code, 'BBBB');
    assert.equal(b.code, 'CDFG');
  });

  test('GET state: 404 for ukendt/ugyldig kode, same ved samme v', async () => {
    const h = harness();
    assert.equal((await h.call('GET', '/api/rooms/BBBB')).status, 404);
    assert.equal((await h.call('GET', '/api/rooms/AEIO')).data.error, 'room_not_found');
    assert.equal((await h.call('GET', '/api/rooms/../../x')).status, 404);
    const { code, hostKey } = await room(h);
    const put = await h.call('PUT', `/api/rooms/${code}`, { body: { v: 1, state: { phase: 'lobby' } }, headers: { 'x-host-key': hostKey } });
    assert.deepEqual(put.data, { v: 1, now: h.t });
    h.store.resetOps();
    const same = await h.call('GET', `/api/rooms/${code}?v=1`);
    assert.deepEqual(same.data, { v: 1, same: true, now: h.t });
    assert.deepEqual(h.store.ops, { get: 1, set: 0, list: 0, delete: 0 });
    const full = await h.call('GET', `/api/rooms/${code.toLowerCase()}?v=0`);
    assert.deepEqual(full.data.state, { phase: 'lobby' });
  });

  test('PUT state: auth, validering, stale', async () => {
    const h = harness();
    const { code, hostKey } = await room(h);
    const put = (body, key = hostKey) => h.call('PUT', `/api/rooms/${code}`, { body, headers: key ? { 'x-host-key': key } : {} });
    assert.equal((await put({ v: 1, state: {} }, 'forkert')).status, 403);
    assert.equal((await put({ v: 1, state: {} }, null)).status, 403);
    assert.equal((await put({ v: 0, state: {} })).status, 400);
    assert.equal((await put({ v: 1.5, state: {} })).status, 400);
    assert.equal((await put({ v: 1, state: 'x' })).status, 400);
    assert.equal((await put({ v: 1 })).status, 400);
    assert.equal((await put({ v: 5, state: { a: 5 } })).status, 200);
    const stale = await put({ v: 4, state: { a: 4 } });
    assert.equal(stale.status, 409);
    assert.equal(stale.data.error, 'stale');
    assert.equal(stale.data.v, 5);
    assert.equal((await put({ v: 5, state: { a: 'igen' } })).status, 409);
    assert.deepEqual((await h.call('GET', `/api/rooms/${code}`)).data.state, { a: 5 });
    assert.equal((await h.call('PUT', `/api/rooms/ZZZZ`, { body: { v: 1, state: {} }, headers: { 'x-host-key': hostKey } })).status, 404);
  });

  test('PUT state: for stor krop → 413, ugyldig JSON → 400', async () => {
    const h = harness();
    const { code, hostKey } = await room(h);
    const big = { v: 1, state: { x: 'å'.repeat(LIMITS.BODY_STATE) } };
    const r = await h.call('PUT', `/api/rooms/${code}`, { body: big, headers: { 'x-host-key': hostKey } });
    assert.equal(r.status, 413);
    const bad = await h.call('PUT', `/api/rooms/${code}`, { raw: '{"v":1,', headers: { 'x-host-key': hostKey } });
    assert.equal(bad.status, 400);
    assert.equal(bad.data.error, 'bad_json');
    const arr = await h.call('PUT', `/api/rooms/${code}`, { raw: '[1]', headers: { 'x-host-key': hostKey } });
    assert.equal(arr.status, 400);
  });

  test('ukendt rute 404, forkert metode 405 med Allow', async () => {
    const h = harness();
    assert.equal((await h.call('GET', '/api/nope')).status, 404);
    assert.equal((await h.call('GET', '/api/rooms/BBBB/hemmelig')).status, 404);
    const r = await h.call('DELETE', '/api/rooms/BBBB');
    assert.equal(r.status, 405);
    assert.equal(r.headers.get('allow'), 'GET, PUT');
    assert.equal((await h.call('GET', '/api/rooms')).status, 405);
    assert.equal((await h.call('GET', '/api/rooms/BBBB/join')).status, 405);
    assert.equal((await h.call('POST', '/api/ping')).status, 405);
  });

  test('join: navnerens, avatar, pid/secret, kun hash gemt', async () => {
    const h = harness();
    const { code } = await room(h);
    const r = await join(h, code, '  Lars\u0007 ‮  Ølgaard-Hansen den Ældre  ');
    assert.equal(r.status, 201);
    const { pid, secret } = r.data;
    assert.match(pid, /^[a-z0-9]{10}$/);
    assert.ok(secret.length >= 30);
    const raw = h.store.data.get(`rooms/${code}/p/${pid}`).text;
    assert.ok(!raw.includes(secret));
    const doc = JSON.parse(raw);
    assert.equal(doc.name, 'Lars Ølgaard-H');
    assert.equal([...doc.name].length, NAME_MAX);
    assert.equal(doc.avatar, '🎩');
    assert.deepEqual(doc.in, {});
    assert.equal(doc.joinedAt, h.t);

    assert.equal((await join(h, code, '   ')).status, 400);
    assert.equal((await join(h, code, '\u0000\u0001')).data.error, 'bad_name');
    assert.equal((await join(h, code, 42)).status, 400);
    assert.equal((await join(h, 'ZZZZ')).status, 404);
    // Ens navne er tilladt
    assert.equal((await join(h, code, 'Lars Ølgaard-Hansen')).status, 201);
  });

  test('cleanName/cleanAvatar', () => {
    assert.equal(cleanName('  a \n\t b  '), 'a b');
    assert.equal(cleanName('👨‍👩‍👧‍👦'.repeat(20)), '👨‍👩‍👧‍👦'.repeat(NAME_MAX));
    assert.equal(cleanName(null), '');
    assert.equal(cleanAvatar('🌶️'), '🌶️');
    assert.equal([...cleanAvatar('123456789abc')].length, LIMITS.AVATAR_MAX);
    assert.equal(cleanAvatar(''), '🥂');
    assert.equal(cleanAvatar({}), '🥂');
  });

  test('join: højst MAX_PLAYERS', async () => {
    const h = harness();
    const { code } = await room(h);
    for (let i = 0; i < MAX_PLAYERS; i++) assert.equal((await join(h, code, 'S' + i)).status, 201);
    const full = await join(h, code, 'For sent');
    assert.equal(full.status, 409);
    assert.equal(full.data.error, 'room_full');
  });

  test('genindtræden bevarer in og opdaterer navn/avatar; ugyldig secret → ny spiller', async () => {
    const h = harness();
    const { code, hostKey } = await room(h);
    const { pid, secret } = (await join(h, code, 'Mette')).data;
    await h.call('POST', `/api/rooms/${code}/in`, { body: { pid, secret, in: { ans: { step: 3, value: 1, t: 900 } }, n: 10 } });
    h.advance(5000);
    const again = await join(h, code, 'Mette K', { avatar: '👑', pid, secret });
    assert.equal(again.status, 200);
    assert.equal(again.data.pid, pid);
    assert.equal(again.data.secret, secret);
    const inbox = await h.call('POST', `/api/rooms/${code}/inbox`, { body: { known: {} }, headers: { 'x-host-key': hostKey } });
    const doc = inbox.data.players[pid];
    assert.equal(doc.name, 'Mette K');
    assert.equal(doc.avatar, '👑');
    assert.deepEqual(doc.in, { ans: { step: 3, value: 1, t: 900 } });
    assert.equal(doc.seenAt, h.t);
    // n bevares ved genindtræden: en gammel skrivning kan stadig ikke vinde
    const old = await h.call('POST', `/api/rooms/${code}/in`, { body: { pid, secret, in: {}, n: 9 } });
    assert.equal(old.status, 409);
    // Forkert secret: ny identitet, den gamle røres ikke
    const imp = await join(h, code, 'Snyd', { pid, secret: 'x'.repeat(32) });
    assert.equal(imp.status, 201);
    assert.notEqual(imp.data.pid, pid);
  });

  test('idempotent tilmelding: mobilens egen identitet giver aldrig en dublet', async () => {
    const h = harness();
    const { code, hostKey } = await room(h);
    const me = { pid: 'abcde12345', secret: 'S'.repeat(24) };
    // Første forsøg: spilleren oprettes med netop den identitet (svaret "bliver væk")
    const first = await join(h, code, 'Mette', me);
    assert.equal(first.status, 201);
    assert.deepEqual({ pid: first.data.pid, secret: first.data.secret }, me);
    assert.equal(first.data.rejoined, undefined);
    assert.ok(!h.store.data.get(`rooms/${code}/p/${me.pid}`).text.includes(me.secret)); // kun hash gemt
    // Andet forsøg med samme identitet: samme spiller, ikke en ny
    const again = await join(h, code, 'Mette', me);
    assert.equal(again.status, 200);
    assert.equal(again.data.rejoined, true);
    assert.equal(again.data.pid, me.pid);
    const count = () => [...h.store.data.keys()].filter((k) => k.startsWith(`rooms/${code}/p/`)).length;
    assert.equal(count(), 1);
    // Fem samtidige forsøg (utålmodig tommelfinger + automatiske genforsøg): stadig én spiller
    const other = { pid: 'zzzzz99999', secret: 'T'.repeat(32) };
    const burst = await Promise.all([1, 2, 3, 4, 5].map(() => join(h, code, 'Bo', other)));
    assert.ok(burst.every((r) => (r.status === 200 || r.status === 201) && r.data.pid === other.pid));
    assert.equal(burst.filter((r) => r.status === 201).length, 1);
    assert.equal(count(), 2);
    // Svar gemt med identiteten virker, og værten ser præcis to spillere
    assert.equal((await h.call('POST', `/api/rooms/${code}/in`, { body: { ...me, in: { vote: { step: 1, cat: 'sport' } }, n: 1 } })).status, 200);
    const inbox = await h.call('POST', `/api/rooms/${code}/inbox`, { body: { known: {} }, headers: { 'x-host-key': hostKey } });
    assert.deepEqual(Object.keys(inbox.data.players).sort(), [me.pid, other.pid]);

    // En andens pid (forkert hemmelighed): serveren vælger en ny identitet, den gamle røres ikke
    const thief = await join(h, code, 'Snyd', { pid: me.pid, secret: 'X'.repeat(24) });
    assert.equal(thief.status, 201);
    assert.notEqual(thief.data.pid, me.pid);
    assert.equal(JSON.parse(h.store.data.get(`rooms/${code}/p/${me.pid}`).text).name, 'Mette');
    // For kort eller mærkelig hemmelighed bruges ikke: serveren vælger selv
    const weak = await join(h, code, 'Svag', { pid: 'kort000000', secret: 'abc' });
    assert.equal(weak.status, 201);
    assert.notEqual(weak.data.pid, 'kort000000');
    assert.ok(weak.data.secret.length >= 30);
    assert.equal((await join(h, code, 'Tegn', { pid: 'tegn000000', secret: 'æøå'.repeat(10) })).data.pid === 'tegn000000', false);
    // Ukendt rum: 404, også med egen identitet (og intet dokument efterlades)
    assert.equal((await join(h, 'ZZZZ', 'Væk', { pid: 'ingen00000', secret: 'U'.repeat(24) })).status, 404);
    assert.equal([...h.store.data.keys()].some((k) => k.startsWith('rooms/ZZZZ/')), false);
  });

  test('idempotent tilmelding i et fuldt rum: genforsøg fra nr. 30 lykkes, nr. 31 afvises', async () => {
    const h = harness();
    const { code } = await room(h);
    for (let i = 0; i < MAX_PLAYERS - 1; i++) assert.equal((await join(h, code, 'S' + i)).status, 201);
    const last = { pid: 'sidste0000', secret: 'L'.repeat(24) };
    assert.equal((await join(h, code, 'Sidste', last)).status, 201);
    const retry = await join(h, code, 'Sidste', last);
    assert.equal(retry.status, 200);
    assert.equal(retry.data.rejoined, true);
    const late = await join(h, code, 'For sent', { pid: 'forsent000', secret: 'F'.repeat(24) });
    assert.equal(late.status, 409);
    assert.equal(late.data.error, 'room_full');
  });

  test('oprydning kører efter hver rumoprettelse: et gammelt rum er væk, når det næste oprettes', async () => {
    const h = harness({ cleanupP: undefined }); // standard-sandsynligheden (1)
    assert.equal(LIMITS.CLEANUP_P, 1);
    const old = await room(h);
    await join(h, old.code, 'Gammel');
    h.advance(LIMITS.ROOM_TTL - 60_000);
    const mid = await room(h); // det første rum er endnu ikke 48 timer gammelt
    assert.ok(h.store.data.has(`rooms/${old.code}/meta`));
    h.advance(120_000);
    const fresh = await room(h);
    assert.equal([...h.store.data.keys()].some((k) => k.startsWith(`rooms/${old.code}/`)), false);
    assert.ok(h.store.data.has(`rooms/${mid.code}/meta`));
    assert.ok(h.store.data.has(`rooms/${fresh.code}/meta`));
  });

  test('in: erstatter hele in, seenAt, auth, størrelse, rækkefølge (n)', async () => {
    const h = harness();
    const { code } = await room(h);
    const { pid, secret } = (await join(h, code)).data;
    const send = (body) => h.call('POST', `/api/rooms/${code}/in`, { body });
    h.store.resetOps();
    const ok = await send({ pid, secret, in: { vote: { step: 1, cat: 'sport' } }, n: 100 });
    assert.deepEqual(ok.data, { ok: true, now: h.t });
    assert.deepEqual(h.store.ops, { get: 1, set: 1, list: 0, delete: 0 });
    h.advance(1000);
    await send({ pid, secret, in: { ans: { step: 2, value: 0, t: 1 } }, n: 101 });
    const doc = JSON.parse(h.store.data.get(`rooms/${code}/p/${pid}`).text);
    assert.deepEqual(doc.in, { ans: { step: 2, value: 0, t: 1 } }); // HELE in erstattet
    assert.equal(doc.seenAt, h.t);

    const stale = await send({ pid, secret, in: { gammel: true }, n: 100 });
    assert.equal(stale.status, 409);
    assert.equal(stale.data.n, 101);
    assert.equal((await send({ pid, secret: 'forkert', in: {}, n: 200 })).status, 403);
    assert.equal((await send({ pid: 'aaaaaaaaaa', secret, in: {}, n: 200 })).status, 403);
    assert.equal((await send({ pid: '../meta', secret, in: {} })).status, 403);
    assert.equal((await send({ pid, secret, in: [1], n: 200 })).status, 400);
    assert.equal((await send({ pid, secret, in: {}, n: -1 })).status, 400);
    assert.equal((await send({ pid, secret, in: { x: 'a'.repeat(9000) }, n: 200 })).status, 413);
    // Uden n: accepteres (ingen rækkefølgekontrol)
    assert.equal((await send({ pid, secret, in: { uden: 1 } })).status, 200);
  });

  test('inbox: auth, etag-diff, gone, aldrig secretHash', async () => {
    const h = harness();
    const { code, hostKey } = await room(h);
    const inbox = (known, key = hostKey) => h.call('POST', `/api/rooms/${code}/inbox`, { body: { known }, headers: { 'x-host-key': key } });
    assert.equal((await inbox({}, 'forkert')).status, 403);
    const a = (await join(h, code, 'A')).data;
    const b = (await join(h, code, 'B')).data;

    h.store.resetOps();
    const r1 = await inbox({});
    assert.deepEqual(Object.keys(r1.data.players).sort(), [a.pid, b.pid].sort());
    assert.deepEqual(h.store.ops, { get: 2, set: 0, list: 1, delete: 0 }); // meta er husket fra oprettelsen
    for (const doc of Object.values(r1.data.players)) {
      assert.deepEqual(Object.keys(doc).sort(), ['avatar', 'in', 'joinedAt', 'name', 'pid', 'seenAt']);
    }
    assert.ok(!JSON.stringify(r1.data).includes('secretHash'));
    const known = r1.data.etags;

    h.store.resetOps();
    const r2 = await inbox(known);
    assert.deepEqual(r2.data.players, {});
    assert.deepEqual(r2.data.gone, []);
    assert.deepEqual(h.store.ops, { get: 0, set: 0, list: 1, delete: 0 });

    h.advance(10);
    await h.call('POST', `/api/rooms/${code}/in`, { body: { pid: b.pid, secret: b.secret, in: { ans: 1 }, n: 5 } });
    h.store.resetOps();
    const r3 = await inbox({ ...known, zzzzzzzzzz: '"x"' });
    assert.deepEqual(Object.keys(r3.data.players), [b.pid]);
    assert.deepEqual(r3.data.players[b.pid].in, { ans: 1 });
    assert.notEqual(r3.data.etags[b.pid], known[b.pid]);
    assert.deepEqual(r3.data.gone, ['zzzzzzzzzz']);
    assert.deepEqual(h.store.ops, { get: 1, set: 0, list: 1, delete: 0 });

    const bad = await h.call('POST', `/api/rooms/${code}/inbox`, { body: { known: [1] }, headers: { 'x-host-key': hostKey } });
    assert.equal(bad.status, 400);
  });

  test('blob-operationer pr. kaldtype (koldt meta-cache)', async () => {
    const h = harness({ metaCache: new Map() });
    const ops = {};
    const measure = async (name, fn) => {
      h.store.resetOps();
      const r = await fn();
      ops[name] = { ...h.store.ops, status: r.status };
    };
    let code, hostKey, p;
    await measure('createRoom', async () => {
      const r = await h.call('POST', '/api/rooms');
      ({ code, hostKey } = r.data);
      return r;
    });
    await measure('join', async () => {
      const r = await join(h, code);
      p = r.data;
      return r;
    });
    await measure('rejoin', () => join(h, code, 'X', { pid: p.pid, secret: p.secret }));
    await measure('in', () => h.call('POST', `/api/rooms/${code}/in`, { body: { pid: p.pid, secret: p.secret, in: {}, n: 1 } }));
    await measure('putState', () => h.call('PUT', `/api/rooms/${code}`, { body: { v: 1, state: {} }, headers: { 'x-host-key': hostKey } }));
    await measure('getState', () => h.call('GET', `/api/rooms/${code}`));
    await measure('getStateSame', () => h.call('GET', `/api/rooms/${code}?v=1`));
    await measure('inboxNoChange', () => h.call('POST', `/api/rooms/${code}/inbox`, { body: { known: {} }, headers: { 'x-host-key': hostKey } }).then(async (r) => {
      h.store.resetOps();
      return h.call('POST', `/api/rooms/${code}/inbox`, { body: { known: r.data.etags }, headers: { 'x-host-key': hostKey } });
    }));
    await measure('ping', () => h.call('GET', '/api/ping'));
    // Udskriv til rapporten
    console.log('# blob-operationer pr. kald:', JSON.stringify(ops));
    assert.deepEqual(ops.getStateSame, { get: 1, set: 0, list: 0, delete: 0, status: 200 });
    assert.deepEqual(ops.in, { get: 1, set: 1, list: 0, delete: 0, status: 200 });
    assert.deepEqual(ops.ping, { get: 0, set: 0, list: 0, delete: 0, status: 200 });
    assert.deepEqual(ops.createRoom, { get: 0, set: 2, list: 0, delete: 0, status: 201 });
    assert.deepEqual(ops.join, { get: 0, set: 1, list: 1, delete: 0, status: 201 }); // meta husket fra oprettelse
    assert.deepEqual(ops.putState, { get: 1, set: 1, list: 0, delete: 0, status: 200 });
    assert.deepEqual(ops.inboxNoChange, { get: 0, set: 0, list: 1, delete: 0, status: 200 });
  });

  test('husket meta udløber; kold vært koster ét ekstra opslag', async () => {
    const h = harness({ metaCache: new Map() });
    const { code, hostKey } = await room(h);
    h.advance(LIMITS.META_TTL + 1);
    h.store.resetOps();
    await h.call('PUT', `/api/rooms/${code}`, { body: { v: 1, state: {} }, headers: { 'x-host-key': hostKey } });
    assert.deepEqual(h.store.ops, { get: 2, set: 1, list: 0, delete: 0 });
  });

  test('oprydning: sletter kun rum ældre end 48 t, begrænset, fejler aldrig kaldet', async () => {
    const h = harness();
    const old = await room(h);
    await join(h, old.code, 'Gammel');
    await join(h, old.code, 'Gammel 2');
    h.advance(LIMITS.ROOM_TTL + 1000);
    const fresh = await room(h);
    await join(h, fresh.code, 'Ny');
    const before = [...h.store.data.keys()].filter((k) => k.startsWith(`rooms/${old.code}/`)).length;
    assert.equal(before, 4);
    const n = await cleanup(h.store, h.t);
    assert.equal(n, 4);
    assert.equal([...h.store.data.keys()].filter((k) => k.startsWith(`rooms/${old.code}/`)).length, 0);
    assert.ok(h.store.data.has(`rooms/${fresh.code}/meta`));
    assert.equal((await h.call('GET', `/api/rooms/${old.code}`)).status, 404);

    // Begrænset antal sletninger pr. kald
    const h2 = harness();
    const r = await room(h2);
    for (let i = 0; i < 25; i++) await join(h2, r.code, 'P' + i);
    const r2 = await room(h2);
    for (let i = 0; i < 25; i++) await join(h2, r2.code, 'Q' + i);
    for (const letter of ['R', 'S', 'T', 'U']) {
      const rx = await room(h2);
      for (let i = 0; i < 25; i++) await join(h2, rx.code, letter + i);
    }
    h2.advance(LIMITS.ROOM_TTL + 1);
    assert.equal(h2.store.data.size, 6 * 27);
    assert.equal(await cleanup(h2.store, h2.t), LIMITS.CLEANUP_DELETES);
    let total = LIMITS.CLEANUP_DELETES;
    for (let i = 0; i < 5; i++) total += await cleanup(h2.store, h2.t);
    assert.equal(total, 6 * 27);
    assert.equal(h2.store.data.size, 0);

    // Oprydning via rumoprettelse (sandsynlighed 1) med et lager, der fejler ved list
    const h3 = harness({ cleanupP: 1, random: () => 0 });
    const origList = h3.store.list;
    h3.store.list = async (p) => {
      if (p === 'rooms/') throw new Error('bum');
      return origList(p);
    };
    assert.equal((await h3.call('POST', '/api/rooms')).status, 201);

    // Oprydning kører via waitUntil, hvis den findes
    const waited = [];
    const h4 = harness({ cleanupP: 1, random: () => 0, waitUntil: (p) => waited.push(p) });
    assert.equal((await h4.call('POST', '/api/rooms')).status, 201);
    assert.equal(waited.length, 1);
    await Promise.all(waited);
  });

  test('uventet lagerfejl → 500 uden detaljer', async () => {
    const h = harness();
    h.store.get = async () => {
      throw new Error('hemmelig intern detalje');
    };
    const r = await h.call('GET', '/api/rooms/BBBB');
    assert.equal(r.status, 500);
    assert.equal(r.data.error, 'server_error');
    assert.ok(!JSON.stringify(r.data).includes('hemmelig'));
  });

  test('samtidige skrivninger til samme dokument: CAS sikrer, at nyeste n vinder', async () => {
    const h = harness();
    const { code } = await room(h);
    const { pid, secret } = (await join(h, code)).data;
    // Fyr 20 skrivninger af samtidig i tilfældig rækkefølge
    const ns = Array.from({ length: 20 }, (_, i) => i + 1).sort(() => Math.random() - 0.5);
    const res = await Promise.all(ns.map((n) => h.call('POST', `/api/rooms/${code}/in`, { body: { pid, secret, in: { n }, n } })));
    const doc = JSON.parse(h.store.data.get(`rooms/${code}/p/${pid}`).text);
    // Den gemte er den største n, der blev accepteret, og ingen accepteret er større
    const accepted = ns.filter((n, i) => res[i].status === 200);
    assert.equal(doc.in.n, Math.max(...accepted));
    assert.ok(res.every((r) => r.status === 200 || r.status === 409 || r.status === 503));
  });
});

describe('et spil på pause', () => {
  const reopen = (h, r) => h.call('POST', '/api/rooms', { body: { code: r.code, hostKey: r.hostKey } });

  test('genåbner sit rum med samme kode, og mobilerne er de samme spillere', async () => {
    const h = harness();
    const r = await room(h);
    const me = { pid: 'alfred0000', secret: 'A'.repeat(24) };
    await join(h, r.code, 'Alfred', me);
    h.advance(LIMITS.ROOM_TTL + 1000);
    await cleanup(h.store, h.t);
    assert.equal((await h.call('GET', `/api/rooms/${r.code}`)).status, 404);

    const back = await reopen(h, r);
    assert.equal(back.status, 201);
    assert.equal(back.data.code, r.code);
    const put = await h.call('PUT', `/api/rooms/${r.code}`, { body: { v: h.t, state: { phase: 'pause' } }, headers: { 'x-host-key': r.hostKey } });
    assert.equal(put.status, 200);
    const again = await join(h, r.code, 'Alfred', me);
    assert.equal(again.status, 201);
    assert.equal(again.data.pid, me.pid);

    // Et gentaget kald ændrer ingenting.
    assert.equal((await reopen(h, r)).status, 200);
    assert.deepEqual((await h.call('GET', `/api/rooms/${r.code}`)).data.state, { phase: 'pause' });
  });

  test('kan ikke tage et rum fra en anden eller åbne et med skrald', async () => {
    const h = harness();
    const r = await room(h);
    const other = 'x'.repeat(43);
    assert.equal((await reopen(h, { code: r.code, hostKey: other })).status, 409);
    assert.equal((await h.call('POST', `/api/rooms/${r.code}/inbox`, { body: {}, headers: { 'x-host-key': other } })).status, 403);
    assert.equal((await h.call('POST', `/api/rooms/${r.code}/inbox`, { body: {}, headers: { 'x-host-key': r.hostKey } })).status, 200);
    for (const bad of [{ code: 'AEIO', hostKey: other }, { code: 'BCDF', hostKey: 'kort' }, { code: 7, hostKey: other }, { hostKey: other }, { code: 'BCDF' }]) {
      assert.equal((await reopen(h, bad)).status, 400, JSON.stringify(bad));
    }
  });

  test('et rum, der stadig bliver brugt, slettes ikke efter 48 timer', async () => {
    const h = harness();
    const r = await room(h);
    h.advance(LIMITS.ROOM_TTL - 1000);
    await h.call('PUT', `/api/rooms/${r.code}`, { body: { v: 1, state: { phase: 'ask' } }, headers: { 'x-host-key': r.hostKey } });
    h.advance(5000);
    assert.equal(await cleanup(h.store, h.t), 0);
    assert.equal((await h.call('GET', `/api/rooms/${r.code}`)).status, 200);
    h.advance(LIMITS.ROOM_TTL);
    assert.equal(await cleanup(h.store, h.t), 2);
  });
});
