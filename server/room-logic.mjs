// ============================================================================
// RUMLOGIKKEN — ren og testbar. Kender hverken Netlify eller Node-http.
//
//   handleApi(request: Request, store: Store, opts?) → Promise<Response>
//
// Serveren er "dum opbevaring": storskærmen skriver PublicState, hver mobil
// skriver sine egne PlayerInputs. Hver skriver har sine egne nøgler, så to
// klienter skriver aldrig det samme dokument:
//
//   rooms/<code>/meta        { hostKeyHash, createdAt }            (skrives én gang)
//   rooms/<code>/state       { v, state, updatedAt }               (kun værten)
//   rooms/<code>/p/<pid>     PlayerDoc + { secretHash, n }         (kun den spiller)
//
// Et rum, hvor intet er sket i 48 timer, slettes. Selve spillet er gemt på storskærmen, så et spil
// på pause kan genåbne sit rum med samme kode og værtsnøgle (se createRoom), og mobilerne kommer
// ind igen med den identitet, de selv har gemt.
//
// Tilmelding er idempotent: mobilen vælger selv pid + hemmelighed, FØR den kalder
// /join første gang. Bliver svaret væk, og mobilen prøver igen, rammer den sit eget
// dokument (samme hemmelighed) og er stadig én spiller — aldrig en dublet.
//
// Lager-interfacet (Store) — se createMemoryStore() og netlify/functions/api.mjs:
//   get(key)                         → { value, etag } | null
//   set(key, value, { ifNew?, ifMatch? }) → { modified: boolean, etag?: string }
//   list(prefix)                     → [{ key, etag }]
//   delete(key)                      → void
//
// "Ældre skrivning må aldrig vinde": både værtens PUT (felt v) og mobilens
// /in (felt n) bærer et stigende tal. Serveren læser dokumentet, afviser tal,
// der ikke er større end det gemte (409 stale), og skriver med onlyIfMatch på
// den læste etag (compare-and-swap). Så kan en forsinket, opgivet forespørgsel
// ikke overskrive en nyere, selv hvis den rammer serveren senere.
// ============================================================================

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { MAX_PLAYERS, NAME_MAX } from '../site/js/game/protocol.js';

export const CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ';
export const CODE_RE = /^[BCDFGHJKLMNPQRSTVWXZ]{4}$/;
const PID_RE = /^[a-z0-9]{10}$/;
const SECRET_RE = /^[A-Za-z0-9_-]{16,128}$/;
const HOST_KEY_RE = /^[A-Za-z0-9_-]{43}$/; // 32 tilfældige bytes, som token() laver dem

export const LIMITS = Object.freeze({
  BODY_DEFAULT: 8 * 1024,      // join, in, inbox
  BODY_STATE: 128 * 1024,      // PUT state (PublicState med 30 spillere og afsløring)
  AVATAR_MAX: 8,               // kodepunkter
  KNOWN_MAX: 200,              // poster i inbox.known
  ROOM_TTL: 48 * 3600 * 1000,  // rum uden aktivitet så længe må slettes
  CLEANUP_P: 1,                // oprydning efter hver rumoprettelse (én liste + få opslag)
  CLEANUP_ROOMS: 20,           // højst så mange rums alder slås op pr. oprydning
  CLEANUP_DELETES: 120,        // højst så mange sletninger pr. oprydning
  CAS_TRIES: 4,                // forsøg ved samtidige skrivninger (bør aldrig ske)
  META_TTL: 10 * 60 * 1000,    // hvor længe en funktion-instans husker et rums meta
});

// ----------------------------------------------------------------------------
// Små hjælpere
// ----------------------------------------------------------------------------

class HttpError extends Error {
  constructor(status, code, message, extra) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

function json(status, body, now, extraHeaders) {
  return new Response(JSON.stringify({ ...body, now }), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...(extraHeaders || {}),
    },
  });
}

export function sha256(s) {
  return createHash('sha256').update(String(s), 'utf8').digest('hex');
}

/** Sammenlign hemmelighed med gemt hash i konstant tid. */
export function checkSecret(secret, hash) {
  if (typeof secret !== 'string' || typeof hash !== 'string' || hash.length !== 64) return false;
  const a = Buffer.from(sha256(secret), 'hex');
  const b = Buffer.from(hash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

function isPlainObject(x) {
  return x !== null && typeof x === 'object' && !Array.isArray(x);
}

const keys = {
  room: (code) => `rooms/${code}/`,
  meta: (code) => `rooms/${code}/meta`,
  state: (code) => `rooms/${code}/state`,
  players: (code) => `rooms/${code}/p/`,
  player: (code, pid) => `rooms/${code}/p/${pid}`,
};

// Kontroltegn, linje-/afsnitsskift, retningsstyring (bidi) og "tomme" tegn.
// (ZWJ U+200D bevares, så sammensatte emoji overlever.)
const STRIP_RE = new RegExp('[\\u0000-\\u001F\\u007F-\\u009F\\u00AD\\u200B\\u200E\\u200F\\u2028-\\u202E\\u2060-\\u206F\\uFEFF\\uFFF9-\\uFFFB]', 'g');

function graphemes(s) {
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    return Array.from(new Intl.Segmenter('da', { granularity: 'grapheme' }).segment(s), (x) => x.segment);
  }
  return Array.from(s);
}

/** Rens et spillernavn: trim, fjern kontroltegn, saml mellemrum, højst NAME_MAX tegn. */
export function cleanName(raw) {
  if (typeof raw !== 'string') return '';
  let s = raw.normalize('NFC').replace(/\s+/g, ' ').replace(STRIP_RE, '').replace(/ +/g, ' ').trim();
  const g = graphemes(s);
  if (g.length > NAME_MAX) s = g.slice(0, NAME_MAX).join('').trim();
  return s;
}

/** Rens en avatar: kun tekst, højst AVATAR_MAX kodepunkter. Tom → standard. */
export function cleanAvatar(raw) {
  if (typeof raw !== 'string') return '🥂';
  const s = Array.from(raw.replace(STRIP_RE, '').replace(/\s+/g, '').trim()).slice(0, LIMITS.AVATAR_MAX).join('');
  return s || '🥂';
}

function publicDoc(doc) {
  return {
    pid: doc.pid,
    name: doc.name,
    avatar: doc.avatar,
    joinedAt: doc.joinedAt,
    seenAt: doc.seenAt,
    in: doc.in || {},
  };
}

async function readBody(request, limit) {
  const len = Number(request.headers.get('content-length'));
  if (Number.isFinite(len) && len > limit) throw new HttpError(413, 'too_large', 'Forespørgslen er for stor.');
  let text;
  try {
    text = await request.text();
  } catch {
    throw new HttpError(400, 'bad_body', 'Kunne ikke læse forespørgslen.');
  }
  if (Buffer.byteLength(text, 'utf8') > limit) throw new HttpError(413, 'too_large', 'Forespørgslen er for stor.');
  if (!text) throw new HttpError(400, 'bad_json', 'Tom forespørgsel.');
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new HttpError(400, 'bad_json', 'Ugyldig JSON.');
  }
  if (!isPlainObject(body)) throw new HttpError(400, 'bad_json', 'Forventede et JSON-objekt.');
  return body;
}

// Funktion-instanser genbruges mellem kald; et rums meta ændrer sig aldrig,
// så det kan huskes en stund og spare et blob-opslag pr. værtskald.
const metaCaches = new WeakMap();
function metaCacheFor(store) {
  let m = metaCaches.get(store);
  if (!m) metaCaches.set(store, (m = new Map()));
  return m;
}

async function getMeta(ctx, code) {
  const { store, now, metaCache: cache } = ctx;
  const hit = cache.get(code);
  if (hit && now - hit.at < LIMITS.META_TTL) return hit.meta;
  const got = await store.get(keys.meta(code));
  if (!got || !isPlainObject(got.value)) {
    cache.delete(code);
    return null;
  }
  if (cache.size > 500) cache.clear();
  cache.set(code, { meta: got.value, at: now });
  return got.value;
}

async function requireHost(ctx, code, request) {
  const cached = ctx.metaCache.has(code);
  let meta = await getMeta(ctx, code);
  if (!meta) throw new HttpError(404, 'room_not_found', 'Rummet findes ikke.');
  const key = request.headers.get('x-host-key');
  if (!checkSecret(key, meta.hostKeyHash) && cached) {
    // Husket meta kan i teorien være forældet (genbrugt kode) → læs forfra én gang.
    ctx.metaCache.delete(code);
    meta = await getMeta(ctx, code);
    if (!meta) throw new HttpError(404, 'room_not_found', 'Rummet findes ikke.');
  }
  if (!checkSecret(key, meta.hostKeyHash)) throw new HttpError(403, 'forbidden', 'Forkert værtsnøgle.');
  return meta;
}

function randomCode(rand) {
  const b = rand(4);
  let s = '';
  for (let i = 0; i < 4; i++) s += CODE_ALPHABET[b[i] % CODE_ALPHABET.length];
  return s;
}

function randomPid(rand) {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const b = rand(10);
  let s = '';
  for (let i = 0; i < 10; i++) s += abc[b[i] % abc.length];
  return s;
}

function token(rand, n) {
  return Buffer.from(rand(n)).toString('base64url');
}

// ----------------------------------------------------------------------------
// Ruter
// ----------------------------------------------------------------------------

/**
 * Et spil på pause kommer tilbage: { code, hostKey } genåbner rummet, hvis koden er ledig.
 * Er rummet der stadig med samme værtsnøgle, sker der ingenting, så kaldet må gentages.
 */
async function reopenRoom(ctx, body) {
  const { store, now } = ctx;
  const { code, hostKey } = body;
  if (typeof code !== 'string' || !CODE_RE.test(code)) throw new HttpError(400, 'bad_code', 'Ugyldig rumkode.');
  if (typeof hostKey !== 'string' || !HOST_KEY_RE.test(hostKey)) throw new HttpError(400, 'bad_host_key', 'Ugyldig værtsnøgle.');
  ctx.metaCache.delete(code);
  let meta = { hostKeyHash: sha256(hostKey), createdAt: now };
  const res = await store.set(keys.meta(code), meta, { ifNew: true });
  if (!res.modified) {
    const cur = await store.get(keys.meta(code));
    if (!cur || !checkSecret(hostKey, cur.value && cur.value.hostKeyHash)) throw new HttpError(409, 'code_taken', 'Rumkoden er i brug.');
    meta = cur.value;
  }
  await store.set(keys.state(code), { v: 0, state: null, updatedAt: now }, { ifNew: true });
  ctx.metaCache.set(code, { meta, at: now });
  return json(res.modified ? 201 : 200, { code, hostKey }, now);
}

async function createRoom(ctx, request) {
  const { store, now, rand } = ctx;
  // Et tomt kald er et nyt rum.
  if (request.body) {
    const body = await readBody(request, LIMITS.BODY_DEFAULT);
    if (body.code !== undefined || body.hostKey !== undefined) return reopenRoom(ctx, body);
  }
  const hostKey = token(rand, 32);
  const meta = { hostKeyHash: sha256(hostKey), createdAt: now };
  for (let i = 0; i < 10; i++) {
    const code = randomCode(rand);
    const res = await store.set(keys.meta(code), meta, { ifNew: true });
    if (!res.modified) continue;
    await store.set(keys.state(code), { v: 0, state: null, updatedAt: now });
    ctx.metaCache.set(code, { meta, at: now });
    ctx.afterResponse(() => cleanup(store, now, { rand, skipCode: code, log: ctx.log, metaCache: ctx.metaCache }));
    return json(201, { code, hostKey }, now);
  }
  throw new HttpError(503, 'no_code', 'Kunne ikke finde en ledig rumkode. Prøv igen.');
}

async function getState(ctx, code, url) {
  const { store, now } = ctx;
  const got = await store.get(keys.state(code));
  if (!got || !isPlainObject(got.value)) throw new HttpError(404, 'room_not_found', 'Rummet findes ikke.');
  const { v, state } = got.value;
  const qv = url.searchParams.get('v');
  if (qv !== null && qv !== '' && Number(qv) === v) return json(200, { v, same: true }, now);
  return json(200, { v, state }, now);
}

async function putState(ctx, code, request) {
  const { store, now } = ctx;
  await requireHost(ctx, code, request);
  const body = await readBody(request, LIMITS.BODY_STATE);
  const v = body.v;
  if (!Number.isSafeInteger(v) || v < 1) throw new HttpError(400, 'bad_v', 'v skal være et positivt heltal.');
  if (!('state' in body) || !isPlainObject(body.state)) throw new HttpError(400, 'bad_state', 'state skal være et objekt.');
  for (let i = 0; i < LIMITS.CAS_TRIES; i++) {
    const cur = await store.get(keys.state(code));
    if (!cur) throw new HttpError(404, 'room_not_found', 'Rummet findes ikke.');
    const curV = (cur.value && cur.value.v) || 0;
    if (v <= curV) throw new HttpError(409, 'stale', 'Der er allerede gemt en nyere tilstand.', { v: curV });
    const res = await store.set(keys.state(code), { v, state: body.state, updatedAt: now }, { ifMatch: cur.etag });
    if (res.modified) return json(200, { v }, now);
  }
  throw new HttpError(503, 'busy', 'Tilstanden blev ændret samtidig. Prøv igen.');
}

async function join(ctx, code, request) {
  const { store, now, rand } = ctx;
  const body = await readBody(request, LIMITS.BODY_DEFAULT);
  const name = cleanName(body.name);
  if (!name) throw new HttpError(400, 'bad_name', 'Skriv et navn.');
  const avatar = cleanAvatar(body.avatar);

  // Mobilens egen identitet (se toppen af filen). Tre udfald for et gyldigt pid + secret:
  //   dokumentet findes, hemmeligheden passer → genindtræden / gentaget forsøg (bevar `in`)
  //   dokumentet findes ikke                  → ny spiller med netop det pid ("free")
  //   dokumentet tilhører en anden            → ny spiller med et pid, serveren vælger
  const own = typeof body.pid === 'string' && PID_RE.test(body.pid)
    && typeof body.secret === 'string' && SECRET_RE.test(body.secret);
  let free = false;
  if (own) {
    let busy = true;
    for (let i = 0; i < LIMITS.CAS_TRIES; i++) {
      const cur = await store.get(keys.player(code, body.pid));
      if (!cur || !isPlainObject(cur.value)) {
        free = true;
        busy = false;
        break;
      }
      if (!checkSecret(body.secret, cur.value.secretHash)) {
        busy = false;
        break;
      }
      const doc = { ...cur.value, name, avatar, seenAt: now };
      const res = await store.set(keys.player(code, body.pid), doc, { ifMatch: cur.etag });
      if (res.modified) return json(200, { pid: body.pid, secret: body.secret, rejoined: true }, now);
    }
    // Dokumentet blev ved med at ændre sig under os: hellere "prøv igen" end en dublet.
    if (busy) throw new HttpError(503, 'busy', 'Prøv igen.');
  }

  const meta = await getMeta(ctx, code);
  if (!meta) throw new HttpError(404, 'room_not_found', 'Rummet findes ikke.');
  const list = await store.list(keys.players(code));
  if (list.length >= MAX_PLAYERS) throw new HttpError(409, 'room_full', `Rummet er fuldt (højst ${MAX_PLAYERS} spillere).`);

  const base = { name, avatar, joinedAt: now, seenAt: now, in: {}, n: 0 };
  if (free) {
    const key = keys.player(code, body.pid);
    const res = await store.set(key, { pid: body.pid, ...base, secretHash: sha256(body.secret) }, { ifNew: true });
    if (res.modified) return json(201, { pid: body.pid, secret: body.secret }, now);
    // Et samtidigt forsøg fra samme mobil nåede først: det er stadig den samme spiller.
    const cur = await store.get(key);
    if (cur && isPlainObject(cur.value) && checkSecret(body.secret, cur.value.secretHash)) {
      return json(200, { pid: body.pid, secret: body.secret, rejoined: true }, now);
    }
  }

  // Ingen (brugbar) identitet med: serveren vælger én.
  const secret = token(rand, 24);
  for (let i = 0; i < 5; i++) {
    const pid = randomPid(rand);
    const res = await store.set(keys.player(code, pid), { pid, ...base, secretHash: sha256(secret) }, { ifNew: true });
    if (res.modified) return json(201, { pid, secret }, now);
  }
  throw new HttpError(503, 'busy', 'Prøv igen.');
}

async function putInputs(ctx, code, request) {
  const { store, now } = ctx;
  const body = await readBody(request, LIMITS.BODY_DEFAULT);
  const { pid, secret } = body;
  if (typeof pid !== 'string' || !PID_RE.test(pid) || typeof secret !== 'string') {
    throw new HttpError(403, 'forbidden', 'Ukendt spiller.');
  }
  if (!isPlainObject(body.in)) throw new HttpError(400, 'bad_in', 'in skal være et objekt.');
  const n = body.n === undefined ? null : body.n;
  if (n !== null && (!Number.isSafeInteger(n) || n < 1)) throw new HttpError(400, 'bad_n', 'n skal være et positivt heltal.');

  for (let i = 0; i < LIMITS.CAS_TRIES; i++) {
    const cur = await store.get(keys.player(code, pid));
    if (!cur || !isPlainObject(cur.value) || !checkSecret(secret, cur.value.secretHash)) {
      throw new HttpError(403, 'forbidden', 'Ukendt spiller.');
    }
    const curN = cur.value.n || 0;
    if (n !== null && n <= curN) throw new HttpError(409, 'stale', 'Der er allerede gemt et nyere svar.', { n: curN });
    const doc = { ...cur.value, in: body.in, seenAt: now, n: n === null ? curN : n };
    const res = await store.set(keys.player(code, pid), doc, { ifMatch: cur.etag });
    if (res.modified) return json(200, { ok: true }, now);
  }
  throw new HttpError(503, 'busy', 'Prøv igen.');
}

async function inbox(ctx, code, request) {
  const { store, now } = ctx;
  await requireHost(ctx, code, request);
  const body = await readBody(request, LIMITS.BODY_DEFAULT);
  const known = body.known === undefined ? {} : body.known;
  if (!isPlainObject(known) || Object.keys(known).length > LIMITS.KNOWN_MAX) {
    throw new HttpError(400, 'bad_known', 'known skal være et objekt { pid: etag }.');
  }
  const prefix = keys.players(code);
  const list = await store.list(prefix);
  const present = new Set();
  const changed = [];
  for (const { key, etag } of list) {
    const pid = key.slice(prefix.length);
    if (!PID_RE.test(pid)) continue;
    present.add(pid);
    if (known[pid] !== etag) changed.push(pid);
  }
  const players = {};
  const etags = {};
  const docs = await Promise.all(changed.map((pid) => store.get(keys.player(code, pid))));
  changed.forEach((pid, i) => {
    const got = docs[i];
    if (!got || !isPlainObject(got.value)) {
      present.delete(pid);
      return;
    }
    players[pid] = publicDoc({ ...got.value, pid });
    etags[pid] = got.etag;
  });
  const gone = Object.keys(known).filter((pid) => !present.has(pid));
  return json(200, { players, etags, gone }, now);
}

// ----------------------------------------------------------------------------
// Oprydning (best effort): slet rum uden aktivitet i ROOM_TTL. Kører efter hver
// rumoprettelse (efter svaret er sendt) og ser på højst CLEANUP_ROOMS tilfældige
// rum, så et lager med få rum bliver ryddet helt hver gang. Begrænset arbejde
// pr. kald, og fejl sluges — den må aldrig få et kald til at fejle.
// ----------------------------------------------------------------------------

export async function cleanup(store, now, { rand = randomBytes, skipCode = null, log = () => {}, metaCache = null } = {}) {
  let deletes = 0;
  try {
    const all = await store.list('rooms/');
    const rooms = new Map();
    for (const { key } of all) {
      const m = /^rooms\/([A-Z]{4})\/(.+)$/.exec(key);
      if (!m || m[1] === skipCode) continue;
      if (!rooms.has(m[1])) rooms.set(m[1], []);
      rooms.get(m[1]).push(key);
    }
    // Tilfældig rækkefølge, så gentagne oprydninger når rundt om alle rum.
    const codes = Array.from(rooms.keys());
    const r = rand(Math.max(1, codes.length) * 2);
    for (let i = codes.length - 1; i > 0; i--) {
      const j = ((r[i * 2] << 8) | r[i * 2 + 1]) % (i + 1);
      const t = codes[i];
      codes[i] = codes[j];
      codes[j] = t;
    }
    const picked = codes.slice(0, LIMITS.CLEANUP_ROOMS);
    // Alderen står i meta: slå de udvalgte rum op samtidig. Er rummet gammelt, afgør storskærmens
    // seneste skrivning, om det stadig bruges (et spil kan strække sig over flere dage).
    const within = (t) => typeof t === 'number' && now - t < LIMITS.ROOM_TTL;
    const olds = await Promise.all(picked.map(async (code) => {
      const roomKeys = rooms.get(code);
      // Rester uden meta (afbrudt oprydning): ryd op, hvis der heller ikke er en tilstand.
      if (!roomKeys.includes(keys.meta(code))) return !roomKeys.includes(keys.state(code));
      const meta = await store.get(keys.meta(code));
      if (meta && meta.value && within(meta.value.createdAt)) return false;
      if (!meta || !roomKeys.includes(keys.state(code))) return true;
      const state = await store.get(keys.state(code));
      return !(state && state.value && within(state.value.updatedAt));
    }));
    for (let k = 0; k < picked.length; k++) {
      const code = picked[k];
      const roomKeys = rooms.get(code);
      if (!olds[k]) continue;
      // Tilstand først (så rummet straks er "væk"), spillere, meta til sidst
      // (så en afbrudt oprydning fortsætter næste gang).
      const ordered = roomKeys.slice().sort((a, b) => rank(a) - rank(b));
      for (const key of ordered) {
        if (deletes >= LIMITS.CLEANUP_DELETES) return deletes;
        await store.delete(key);
        deletes++;
      }
      if (metaCache) metaCache.delete(code);
    }
  } catch (err) {
    log('oprydning fejlede', err);
  }
  return deletes;
  function rank(key) {
    if (key.endsWith('/state')) return 0;
    if (key.endsWith('/meta')) return 2;
    return 1;
  }
}

// ----------------------------------------------------------------------------
// Indgangen
// ----------------------------------------------------------------------------

/**
 * @param {Request} request
 * @param {object} store   se lager-interfacet øverst
 * @param {{ now?: () => number, randomBytes?: (n:number) => Uint8Array, random?: () => number,
 *           waitUntil?: (p: Promise) => void, log?: (...a) => void, cleanupP?: number }} [opts]
 */
export async function handleApi(request, store, opts = {}) {
  const now = (opts.now || Date.now)();
  const rand = opts.randomBytes || randomBytes;
  const random = opts.random || Math.random;
  const log = opts.log || ((...a) => console.error(...a));
  const cleanupP = opts.cleanupP === undefined ? LIMITS.CLEANUP_P : opts.cleanupP;
  const pending = [];
  const ctx = {
    store,
    now,
    metaCache: opts.metaCache || metaCacheFor(store),
    rand,
    log,
    afterResponse(fn) {
      if (random() >= cleanupP) return;
      const p = Promise.resolve().then(fn).catch((e) => log('oprydning fejlede', e));
      if (opts.waitUntil) opts.waitUntil(p);
      else pending.push(p);
    },
  };

  let response;
  try {
    response = await route(ctx, request);
  } catch (err) {
    if (err instanceof HttpError && err.status === 405) {
      response = json(405, { error: err.code, message: err.message }, now, { allow: err.extra.allow });
    } else if (err instanceof HttpError) {
      response = json(err.status, { error: err.code, message: err.message, ...(err.extra || {}) }, now);
    } else {
      log('api-fejl', err);
      response = json(500, { error: 'server_error', message: 'Der skete en fejl på serveren.' }, now);
    }
  }
  if (pending.length) await Promise.all(pending);
  return response;
}

async function route(ctx, request) {
  let url;
  try {
    url = new URL(request.url, 'http://localhost');
  } catch {
    throw new HttpError(400, 'bad_url', 'Ugyldig adresse.');
  }
  const path = url.pathname.replace(/\/+$/, '');
  const method = request.method.toUpperCase();
  const allow = (methods) => {
    if (!methods.includes(method)) throw new HttpError(405, 'method_not_allowed', 'Metoden er ikke tilladt.', { allow: methods.join(', ') });
  };

  if (path === '/api/ping') {
    allow(['GET', 'HEAD']);
    return json(200, { ok: true }, ctx.now);
  }
  if (path === '/api/rooms') {
    allow(['POST']);
    return createRoom(ctx, request);
  }
  const m = /^\/api\/rooms\/([^/]+)(?:\/(join|in|inbox))?$/.exec(path);
  if (!m) throw new HttpError(404, 'not_found', 'Ukendt adresse.');
  let code;
  try {
    code = decodeURIComponent(m[1]).toUpperCase();
  } catch {
    code = '';
  }
  const sub = m[2];
  if (!sub) {
    allow(['GET', 'PUT']);
    if (!CODE_RE.test(code)) throw new HttpError(404, 'room_not_found', 'Rummet findes ikke.');
    return method === 'GET' ? getState(ctx, code, url) : putState(ctx, code, request);
  }
  allow(['POST']);
  if (!CODE_RE.test(code)) throw new HttpError(404, 'room_not_found', 'Rummet findes ikke.');
  if (sub === 'join') return join(ctx, code, request);
  if (sub === 'in') return putInputs(ctx, code, request);
  return inbox(ctx, code, request);
}

// ----------------------------------------------------------------------------
// Hukommelseslager (dev-server og tests). Etag = MD5 af indholdet i
// anførselstegn, præcis som Netlify Blobs (samme indhold → samme etag).
// Tæller operationer, så tests kan måle prisen pr. kald.
// ----------------------------------------------------------------------------

export function createMemoryStore() {
  const data = new Map(); // key → { text, etag }
  const ops = { get: 0, set: 0, list: 0, delete: 0 };
  const etagOf = (text) => `"${createHash('md5').update(text).digest('hex')}"`;
  return {
    ops,
    data,
    resetOps() {
      for (const k of Object.keys(ops)) ops[k] = 0;
    },
    async get(key) {
      ops.get++;
      const e = data.get(key);
      return e ? { value: JSON.parse(e.text), etag: e.etag } : null;
    },
    async set(key, value, cond = {}) {
      ops.set++;
      const cur = data.get(key);
      if (cond.ifNew && cur) return { modified: false };
      if (cond.ifMatch && (!cur || cur.etag !== cond.ifMatch)) return { modified: false };
      const text = JSON.stringify(value);
      const etag = etagOf(text);
      data.set(key, { text, etag });
      return { modified: true, etag };
    },
    async list(prefix) {
      ops.list++;
      const out = [];
      for (const [key, e] of data) if (key.startsWith(prefix)) out.push({ key, etag: e.etag });
      return out.sort((a, b) => (a.key < b.key ? -1 : 1));
    },
    async delete(key) {
      ops.delete++;
      data.delete(key);
    },
  };
}
