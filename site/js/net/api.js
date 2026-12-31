// ============================================================================
// KLIENTENS NETVÆRKSLAG — bruges af storskærmen og mobilerne (og af Node i tests).
//
//   import { api, clock, newIdentity, createInputSender, createStatePoller, createHostLink } from './net/api.js';
//
// Robusthed er hele pointen: et svar fra en mobil må ALDRIG gå tabt eller blive
// overskrevet af en ældre skrivning. Derfor:
//  • Mobilen holder HELE sit PlayerInputs-objekt lokalt og skriver altid det hele.
//  • Højst én skrivning i luften ad gangen; nyere tilstand sendes straks efter.
//  • Hver skrivning bærer et stigende tal (n for mobilen, v for værten). Serveren
//    afviser tal, der ikke er nyere end det gemte (409 stale), og skriver med
//    compare-and-swap. En forsinket, opgivet forespørgsel kan altså ikke vinde.
//  • Fejl → nyt forsøg med stigende ventetid (300 ms → 5 s), til det lykkes.
//
// Browserkrav: iOS Safari 15.4 — ingen top-level await, ingen AbortSignal.timeout.
// ============================================================================

const DEFAULT_TIMEOUT = 8000;
const BACKOFF_MIN = 300;
const BACKOFF_MAX = 5000;
const HEARTBEAT_MS = 20000;
const MAX_TIMER = 2147483647; // setTimeout løber over ved større værdier
const OFFLINE_AFTER = 3; // så mange fejl i træk → 'offline' i stedet for 'retrying'
const SLEEP_SLACK = 100; // så meget må de to ure være uenige om en rundtur (se clock.sample)

export class ApiError extends Error {
  /**
   * @param {number} status  HTTP-status (0 = netværksfejl/timeout)
   * @param {string} code    serverens fejlkode, eller 'network' | 'timeout' | 'bad_response' | 'stopped'
   * @param {string} [message]
   * @param {object} [data]  hele fejlsvaret fra serveren
   */
  constructor(status, code, message, data) {
    super(message || code);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.data = data || null;
  }
}

const perfNow =
  typeof performance !== 'undefined' && performance && typeof performance.now === 'function'
    ? () => performance.now()
    : () => Date.now();

function backoffDelay(failures) {
  const base = Math.min(BACKOFF_MAX, BACKOFF_MIN * Math.pow(2, Math.max(0, failures - 1)));
  return Math.round(base * (0.8 + Math.random() * 0.4));
}

function isGone(err) {
  return err && (err.status === 403 || err.status === 404);
}

function isOnline() {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

/** Lyt på 'online' og 'visibilitychange' (kun i browseren). Returnerer afmelding. */
function onWake(fn) {
  const offs = [];
  if (typeof window !== 'undefined' && window.addEventListener) {
    const online = () => fn('online');
    window.addEventListener('online', online);
    offs.push(() => window.removeEventListener('online', online));
  }
  if (typeof document !== 'undefined' && document.addEventListener) {
    const vis = () => {
      if (document.visibilityState === 'visible') fn('visible');
    };
    document.addEventListener('visibilitychange', vis);
    offs.push(() => document.removeEventListener('visibilitychange', vis));
  }
  return () => offs.forEach((off) => off());
}

/** Kalder onStatus kun ved ændringer. */
function statusReporter(onStatus) {
  let last = null;
  return function report(s) {
    if (s === last) return;
    last = s;
    if (onStatus) {
      try {
        onStatus(s);
      } catch (e) {
        setTimeout(() => {
          throw e;
        });
      }
    }
  };
}

function failStatus(failures) {
  return !isOnline() || failures >= OFFLINE_AFTER ? 'offline' : 'retrying';
}

// ----------------------------------------------------------------------------
// Uret: server-tid = lokalt ur + forskydning
// ----------------------------------------------------------------------------

/**
 * Hvert svar fra serveren har `now` (server-ms). Forskydningen estimeres som
 * now − (lokal tid midt i rundturen). Den måling med kortest rundtur er den
 * mest præcise; ældre målinger glemmes efterhånden (urene kan drive), og små
 * ændringer glides ind, så clock.now() ikke hopper baglæns.
 */
export function createClock() {
  const WINDOW_MS = 5 * 60 * 1000;
  let samples = []; // { offset, rtt, at }
  let target = 0; // bedste estimat
  let applied = 0; // det, clock.now() bruger (glides mod target)
  let appliedAt = 0;
  let has = false;

  function current() {
    // Glid mod target med højst 50 ms pr. sekund; store spring (> 1 s) tages straks.
    if (!has) return 0;
    const t = perfNow();
    const diff = target - applied;
    if (Math.abs(diff) > 1000) applied = target;
    else {
      const step = ((t - appliedAt) / 1000) * 50;
      applied = Math.abs(diff) <= step ? target : applied + Math.sign(diff) * step;
    }
    appliedAt = t;
    return applied;
  }

  const clock = {
    /** Server-tid i ms. */
    now() {
      return Date.now() + current();
    },
    /** Nuværende forskydning (server − lokal) i ms. */
    get offset() {
      return current();
    },
    /** Rundturstid for den måling, estimatet bygger på (ms), eller null. */
    get rtt() {
      return has ? best().rtt : null;
    },
    get synced() {
      return has;
    },
    /**
     * Registrér en måling. t0/t1 = perfNow() før/efter kaldet, serverNow = svarets `now`,
     * w0/w1 = Date.now() på de samme to tidspunkter (valgfri; uden dem bruges Date.now() nu).
     * Bruges af createApi; kan kaldes direkte i tests.
     *
     * Rundturen måles med perfNow (monotont), men forskydningen gælder væguret. Sov telefonen
     * midt i kaldet, står perfNow stille på mange enheder, mens væguret går videre: målingen
     * ligner så en lynhurtig rundtur med mange sekunders forskydning — og ville vinde som
     * "den bedste" i flere minutter. Er de to ure uenige om rundturen, kasseres målingen.
     */
    sample(t0, t1, serverNow, w0, w1) {
      if (typeof serverNow !== 'number' || !isFinite(serverNow)) return;
      const rtt = Math.max(0, t1 - t0);
      const walled = typeof w0 === 'number' && typeof w1 === 'number';
      if (walled && Math.abs(w1 - w0 - rtt) > SLEEP_SLACK) return;
      const localMid = (walled ? w1 : Date.now()) - rtt / 2; // Date.now() ≈ t1
      const at = perfNow();
      samples.push({ offset: serverNow - localMid, rtt, at });
      samples = samples.filter((s) => at - s.at < WINDOW_MS).slice(-30);
      target = best().offset;
      if (!has) {
        has = true;
        applied = target;
        appliedAt = at;
      }
    },
    /** Mål forskydningen n gange i træk (ping). Returnerer forskydningen. */
    sync(a, n) {
      const theApi = a || api;
      const count = n || 5;
      let i = 0;
      const next = () =>
        i++ < count
          ? theApi.ping().then(next, next)
          : Promise.resolve(clock.offset);
      return next();
    },
    /** Glem alle målinger (tests). */
    reset() {
      samples = [];
      has = false;
      target = applied = 0;
    },
  };
  function best() {
    let b = samples[0];
    for (const s of samples) if (s.rtt < b.rtt) b = s;
    return b;
  }
  return clock;
}

export const clock = createClock();

// ----------------------------------------------------------------------------
// API-kald
// ----------------------------------------------------------------------------

/**
 * @param {{ base?: string, fetch?: typeof fetch, timeout?: number, clock?: ReturnType<typeof createClock> }} [opts]
 */
export function createApi(opts) {
  const o = opts || {};
  const base = (o.base || '').replace(/\/+$/, '');
  const timeout = o.timeout || DEFAULT_TIMEOUT;
  const theClock = o.clock || clock;
  // globalThis.fetch skal kaldes som metode (ellers "Illegal invocation" i nogle browsere).
  const doFetch = o.fetch ? (u, i) => o.fetch(u, i) : (u, i) => globalThis.fetch(u, i);

  function request(method, path, body, headers, ms) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      if (ctrl) ctrl.abort();
    }, ms || timeout);
    const h = { accept: 'application/json' };
    if (body !== undefined) h['content-type'] = 'application/json';
    if (headers) for (const k in headers) h[k] = headers[k];
    const t0 = perfNow();
    const w0 = Date.now();
    let status = 0;
    const work = doFetch(base + path, {
      method,
      headers: h,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
      credentials: 'same-origin',
      signal: ctrl ? ctrl.signal : undefined,
    })
      .then((res) => {
        status = res.status;
        return res.text();
      })
      .then(
        (text) => {
          const t1 = perfNow();
          const w1 = Date.now();
          let data = null;
          try {
            data = text ? JSON.parse(text) : null;
          } catch (e) {
            data = null;
          }
          if (data && typeof data.now === 'number') theClock.sample(t0, t1, data.now, w0, w1);
          if (status < 200 || status >= 300) {
            throw new ApiError(status, (data && data.error) || 'http_' + status, data && data.message, data);
          }
          if (!data || typeof data !== 'object') throw new ApiError(status, 'bad_response', 'Uventet svar fra serveren.');
          return data;
        },
        (err) => {
          if (err instanceof ApiError) throw err;
          throw new ApiError(0, 'network', 'Netværksfejl: ' + (err && err.message));
        },
      )
      .catch((err) => {
        if (timedOut) throw new ApiError(0, 'timeout', 'Serveren svarede ikke i tide.');
        if (err instanceof ApiError) throw err;
        throw new ApiError(0, 'network', 'Netværksfejl: ' + (err && err.message));
      });
    // Timeout skal også gælde, hvis fetch ikke kan afbrydes.
    const guard = new Promise((_, reject) => {
      const t = setTimeout(() => reject(new ApiError(0, 'timeout', 'Serveren svarede ikke i tide.')), (ms || timeout) + 250);
      work.then(() => clearTimeout(t), () => clearTimeout(t));
    });
    return Promise.race([work, guard]).then(
      (v) => {
        clearTimeout(timer);
        return v;
      },
      (e) => {
        clearTimeout(timer);
        throw e;
      },
    );
  }

  const enc = (code) => encodeURIComponent(String(code).toUpperCase());

  return {
    base,
    request,
    /** → { ok, now } */
    ping() {
      return request('GET', '/api/ping', undefined, undefined, 5000);
    },
    /** → { code, hostKey } */
    createRoom() {
      return request('POST', '/api/rooms', {});
    },
    /** Genåbn et gemt spils rum, som serveren har ryddet væk. → { code, hostKey }   (409, hvis koden er taget) */
    reopenRoom(code, hostKey) {
      return request('POST', '/api/rooms', { code, hostKey });
    },
    /** → { v, state } | { v, same: true } */
    getState(code, v) {
      const q = typeof v === 'number' ? '?v=' + v : '';
      return request('GET', '/api/rooms/' + enc(code) + q);
    },
    /** → { v }   (409 stale med data.v = gemt version) */
    putState(code, hostKey, v, state) {
      return request('PUT', '/api/rooms/' + enc(code), { v, state }, { 'x-host-key': hostKey });
    },
    /**
     * → { pid, secret, rejoined? }. Send altid en identitet med (newIdentity() før første forsøg):
     * så er kaldet idempotent, og et gentaget forsøg giver aldrig en ekstra spiller.
     * rejoined = true: spilleren fandtes allerede (dens gemte `in` er bevaret).
     */
    join(code, p) {
      const body = { name: p.name, avatar: p.avatar };
      if (p.pid && p.secret) {
        body.pid = p.pid;
        body.secret = p.secret;
      }
      return request('POST', '/api/rooms/' + enc(code) + '/join', body);
    },
    /** Skriv HELE PlayerInputs. → { ok: true }   (409 stale med data.n) */
    sendInputs(code, p) {
      const body = { pid: p.pid, secret: p.secret, in: p.in };
      if (typeof p.n === 'number') body.n = p.n;
      return request('POST', '/api/rooms/' + enc(code) + '/in', body);
    },
    /** → { players: { pid: PlayerDoc }, etags: { pid: etag }, gone: [pid] } */
    inbox(code, hostKey, known) {
      return request('POST', '/api/rooms/' + enc(code) + '/inbox', { known: known || {} }, { 'x-host-key': hostKey });
    },
  };
}

export const api = createApi();

/**
 * En ny spilleridentitet { pid, secret }, som mobilen selv vælger FØR sit første join-kald og
 * gemmer, til serveren har svaret. Bliver svaret væk, prøver den igen med den samme — og er
 * stadig én spiller. pid: 10 tegn [a-z0-9]; secret: 32 tegn [A-Za-z0-9_-] (192 tilfældige bit).
 */
export function newIdentity() {
  const bytes = new Uint8Array(42);
  const c = typeof crypto !== 'undefined' && crypto && crypto.getRandomValues ? crypto : null;
  if (c) c.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const url = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let pid = '';
  let secret = '';
  for (let i = 0; i < 10; i++) pid += abc[bytes[i] % abc.length];
  for (let i = 10; i < 42; i++) secret += url[bytes[i] % url.length];
  return { pid, secret };
}

// ----------------------------------------------------------------------------
// Mobilen: send PlayerInputs
// ----------------------------------------------------------------------------

/**
 * @param {{ code: string, pid: string, secret: string, api?: object, onStatus?: (s: string) => void,
 *           initial?: object, heartbeat?: number }} o
 */
export function createInputSender(o) {
  const a = o.api || api;
  const report = statusReporter(o.onStatus);
  const heartbeatMs = o.heartbeat || HEARTBEAT_MS;
  let inputs = Object.assign({}, o.initial || {});
  let rev = 0; // stiger ved hver set()
  let savedRev = -1; // seneste rev, serveren har bekræftet
  let lastN = 0;
  let inFlight = false;
  let failures = 0;
  let retryTimer = null;
  let beatTimer = null;
  let stopped = false;
  let gone = null;
  let waiters = [];

  function nextN() {
    lastN = Math.max(Date.now(), lastN + 1);
    return lastN;
  }

  function settle() {
    if (savedRev !== rev || inFlight) return;
    const w = waiters;
    waiters = [];
    w.forEach((x) => x.resolve(true));
  }

  function failWaiters(err) {
    const w = waiters;
    waiters = [];
    w.forEach((x) => x.reject(err));
  }

  function armHeartbeat() {
    clearTimeout(beatTimer);
    if (stopped) return;
    beatTimer = setTimeout(() => {
      if (!inFlight && !retryTimer && !gone) send();
    }, heartbeatMs);
  }

  function schedule() {
    if (stopped || gone || inFlight || retryTimer) return;
    // Saml synkrone set()-kald i én skrivning.
    inFlight = true;
    Promise.resolve().then(() => {
      inFlight = false;
      send();
    });
  }

  function send() {
    if (stopped || inFlight || gone) return;
    clearTimeout(retryTimer);
    retryTimer = null;
    inFlight = true;
    const sendingRev = rev;
    a.sendInputs(o.code, { pid: o.pid, secret: o.secret, in: inputs, n: nextN() }).then(
      () => {
        inFlight = false;
        failures = 0;
        if (sendingRev > savedRev) savedRev = sendingRev;
        report('ok');
        armHeartbeat();
        if (rev !== savedRev) send();
        else settle();
      },
      (err) => {
        inFlight = false;
        if (stopped) return;
        if (err && err.status === 409 && err.code === 'stale') {
          // En nyere skrivning fra denne spiller er gemt (fx fra en tidligere fane,
          // eller uret er stillet tilbage): spring forbi dens n og send igen straks.
          const n = err.data && typeof err.data.n === 'number' ? err.data.n : 0;
          if (n >= lastN) lastN = n;
          send();
          return;
        }
        if (isGone(err)) {
          gone = err;
          report('gone');
          failWaiters(err);
          return;
        }
        failures++;
        report(failStatus(failures));
        retryTimer = setTimeout(() => {
          retryTimer = null;
          send();
        }, backoffDelay(failures));
      },
    );
  }

  const offWake = onWake(() => {
    // Nettet er tilbage / mobilen er vækket: prøv straks i stedet for at vente — og giv lyd fra
    // sig med det samme, også uden nyt at sende (storskærmen ser, at mobilen er vågen igen).
    if (stopped || gone || inFlight) return;
    send();
  });

  armHeartbeat();

  return {
    /** Flet (øverste niveau) ind i inputs og planlæg en skrivning. */
    set(partial) {
      if (stopped) return;
      inputs = Object.assign({}, inputs, partial || {});
      rev++;
      if (gone) {
        // Prøv igen — måske var det et blip. Appen bør dog genindtræde ved 'gone'.
        gone = null;
        failures = 0;
      }
      if (retryTimer) return; // næste forsøg sender det nyeste
      schedule();
    },
    /** Kopi af det fulde inputs-objekt. */
    get() {
      return Object.assign({}, inputs);
    },
    /** Løser (true), når alt, hvad der er sat, er gemt på serveren. */
    flush() {
      if (stopped) return Promise.reject(new ApiError(0, 'stopped', 'Senderen er stoppet.'));
      if (gone) return Promise.reject(gone);
      if (savedRev === rev && !inFlight) return Promise.resolve(true);
      return new Promise((resolve, reject) => {
        waiters.push({ resolve, reject });
        if (!inFlight && retryTimer) send();
        else if (!inFlight) schedule();
      });
    },
    /** Er alt gemt? */
    get pending() {
      return savedRev !== rev || inFlight;
    },
    stop() {
      stopped = true;
      clearTimeout(retryTimer);
      clearTimeout(beatTimer);
      offWake();
      failWaiters(new ApiError(0, 'stopped', 'Senderen er stoppet.'));
    },
  };
}

// ----------------------------------------------------------------------------
// Mobilen: poll PublicState
// ----------------------------------------------------------------------------

/**
 * @param {{ code: string, onState: (state: object, v: number) => void,
 *           interval?: (state: object|null) => number|null, api?: object,
 *           onStatus?: (s: string) => void }} o
 *   interval(state) kaldes efter hvert svar og returnerer ms til næste poll.
 *   null eller Infinity = poll ikke af sig selv (fx mens man svarer); vent på kick().
 */
export function createStatePoller(o) {
  const a = o.api || api;
  const report = statusReporter(o.onStatus);
  const interval = o.interval || (() => 1500);
  let v = null;
  let state = null;
  let timer = null;
  let inFlight = false;
  let again = false;
  let failures = 0;
  let stopped = false;

  function plan(ms) {
    clearTimeout(timer);
    timer = null;
    if (stopped || ms === null || ms === undefined || !isFinite(ms)) return;
    timer = setTimeout(poll, Math.min(MAX_TIMER, Math.max(250, ms)));
  }

  function poll() {
    if (stopped) return;
    if (inFlight) {
      again = true;
      return;
    }
    clearTimeout(timer);
    timer = null;
    inFlight = true;
    a.getState(o.code, v === null ? undefined : v).then(
      (res) => {
        inFlight = false;
        if (stopped) return;
        failures = 0;
        report('ok');
        if (!res.same) {
          v = res.v;
          state = res.state;
          try {
            o.onState(state, v);
          } catch (e) {
            setTimeout(() => {
              throw e;
            });
          }
        }
        if (again) {
          again = false;
          poll();
          return;
        }
        let ms;
        try {
          ms = interval(state);
        } catch (e) {
          ms = 1500;
        }
        plan(ms);
      },
      (err) => {
        inFlight = false;
        if (stopped) return;
        if (err && err.status === 404) {
          report('gone');
          // Rummet findes ikke (mere). Kig forbi sjældent, hvis det dukker op igen.
          plan(15000);
          return;
        }
        failures++;
        report(failStatus(failures));
        again = false;
        plan(backoffDelay(failures));
      },
    );
  }

  const offWake = onWake(() => poll());
  poll();

  return {
    /** Poll nu. */
    kick() {
      poll();
    },
    /** Seneste tilstand og version. */
    get state() {
      return state;
    },
    get v() {
      return v;
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      offWake();
    },
  };
}

// ----------------------------------------------------------------------------
// Storskærmen: skriv PublicState + hent spillernes inputs
// ----------------------------------------------------------------------------

/**
 * Storskærmens forbindelse: skriver PublicState og henter spillernes inputs (inbox).
 *
 * @param {{ code: string, hostKey: string,
 *           onPlayers: (changed: Object<string, object>, gone: string[], meta: { sentAt: number, receivedAt: number }) => void,
 *           interval?: () => number|null, api?: object, clock?: object, onStatus?: (s: string) => void, v?: number }} o
 *   interval() → ms til næste inbox-hentning (standard 1000; null/Infinity = kun ved kick()).
 *
 * onPlayers(changed, gone, meta) kaldes efter HVERT vellykket inbox-svar — også når intet
 * er ændret (changed = {}, gone = []):
 *   changed  pid → PlayerDoc for de dokumenter, der er nye eller ændret siden sidst
 *   gone     pid'er, der ikke findes længere
 *   meta     { sentAt, receivedAt } i server-ms (via clock): hvornår forespørgslen blev
 *            SENDT, og hvornår svaret kom. Serveren læser spillerdokumenterne (med stærk
 *            konsistens) EFTER sentAt, så alt, hvad der var gemt på serveren før sentAt,
 *            er med i dette svar. Lukkeregel for motoren: når et svar har
 *            meta.sentAt > endsAt + GRACE, er alle svar, der nåede frem i tide, kommet med.
 *            (sentAt er et estimat; usikkerheden er højst ca. en halv rundtur — GRACE dækker.)
 *   `clock` skal være det ur, api'et måler med (standard: det fælles `clock`).
 *
 * Returnerer { publish(state) → Promise<v|null>, kick(), players(), v, stop() }:
 *   publish  skriver PublicState; hurtige kald samles (kun den nyeste sendes), prøver igen ved
 *            fejl, v vokser altid. Løftet løser med den gemte version (afvises aldrig; null ved stop).
 *   kick     hent inbox NU. Er en hentning allerede i luften, hentes der straks igen bagefter,
 *            så der altid kommer et svar, hvis forespørgsel er sendt EFTER kick().
 *   players  alle kendte spillerdokumenter (pid → PlayerDoc).
 *   v        senest gemte version.
 */
export function createHostLink(o) {
  const a = o.api || api;
  const theClock = o.clock || clock;
  const report = statusReporter(o.onStatus);
  const interval = o.interval || (() => 1000);
  let stopped = false;

  // Status = den værste af de to kanaler.
  const chan = { pub: 'ok', inbox: 'ok' };
  const RANK = { ok: 0, retrying: 1, offline: 2, gone: 3 };
  function setChan(name, s) {
    chan[name] = s;
    report(RANK[chan.pub] >= RANK[chan.inbox] ? chan.pub : chan.inbox);
  }

  // --- publish ---------------------------------------------------------------
  let v = o.v || 0; // sidst brugte version
  let savedV = 0;
  let pending = null; // nyeste ikke-sendte tilstand
  let pendingSeq = 0;
  let savedSeq = 0;
  let pubInFlight = false;
  let pubScheduled = false;
  let pubFailures = 0;
  let pubTimer = null;
  let pubWaiters = []; // { seq, resolve }

  function resolvePubWaiters() {
    const keep = [];
    pubWaiters.forEach((w) => (w.seq <= savedSeq ? w.resolve(savedV) : keep.push(w)));
    pubWaiters = keep;
  }

  function pubSend() {
    pubScheduled = false;
    if (stopped || pubInFlight || !pending) return;
    clearTimeout(pubTimer);
    pubTimer = null;
    const st = pending.state;
    const seq = pending.seq;
    pending = null;
    v += 1;
    const myV = v;
    pubInFlight = true;
    a.putState(o.code, o.hostKey, myV, st).then(
      () => {
        pubInFlight = false;
        pubFailures = 0;
        savedV = myV;
        savedSeq = Math.max(savedSeq, seq);
        setChan('pub', 'ok');
        resolvePubWaiters();
        if (pending) pubSend();
      },
      (err) => {
        pubInFlight = false;
        if (stopped) return;
        // Sendes igen, medmindre der allerede er en nyere tilstand i kø.
        if (!pending) pending = { state: st, seq };
        if (err && err.status === 409 && err.code === 'stale') {
          // Serveren har en nyere version (fx efter genindlæsning): spring forbi.
          const sv = err.data && typeof err.data.v === 'number' ? err.data.v : v;
          if (sv > v) v = sv;
          pubSend();
          return;
        }
        if (isGone(err)) {
          setChan('pub', 'gone');
          return; // prøv igen ved næste publish()
        }
        pubFailures++;
        setChan('pub', failStatus(pubFailures));
        pubTimer = setTimeout(() => {
          pubTimer = null;
          pubSend();
        }, backoffDelay(pubFailures));
      },
    );
  }

  // --- inbox -----------------------------------------------------------------
  const known = {}; // pid → etag
  const players = {}; // pid → PlayerDoc
  let inboxTimer = null;
  let inboxInFlight = false;
  let inboxFailures = 0;

  let inboxAgain = false;

  function inboxPoll() {
    if (stopped) return;
    if (inboxInFlight) {
      inboxAgain = true;
      return;
    }
    clearTimeout(inboxTimer);
    inboxTimer = null;
    inboxInFlight = true;
    const sentAt = theClock.now();
    a.inbox(o.code, o.hostKey, known).then(
      (res) => {
        inboxInFlight = false;
        if (stopped) return;
        const receivedAt = theClock.now();
        inboxFailures = 0;
        setChan('inbox', 'ok');
        const changed = res.players || {};
        const gone = (res.gone || []).filter((pid) => pid in known);
        for (const pid in changed) {
          players[pid] = changed[pid];
          known[pid] = (res.etags && res.etags[pid]) || '';
        }
        gone.forEach((pid) => {
          delete known[pid];
          delete players[pid];
        });
        try {
          o.onPlayers(changed, gone, { sentAt, receivedAt });
        } catch (e) {
          setTimeout(() => {
            throw e;
          });
        }
        if (inboxAgain) {
          inboxAgain = false;
          inboxPoll();
          return;
        }
        let ms;
        try {
          ms = interval();
        } catch (e) {
          ms = 1000;
        }
        // null/Infinity = hent kun ved kick() (pause)
        if (ms === null || (typeof ms === 'number' && !isFinite(ms))) return;
        inboxTimer = setTimeout(inboxPoll, Math.min(MAX_TIMER, Math.max(250, ms || 1000)));
      },
      (err) => {
        inboxInFlight = false;
        if (stopped) return;
        inboxFailures++;
        setChan('inbox', isGone(err) ? 'gone' : failStatus(inboxFailures));
        // Et ventende kick() venter på næste forsøg (efter ventetiden), ikke på et nyt kald nu.
        inboxAgain = false;
        inboxTimer = setTimeout(inboxPoll, isGone(err) ? 15000 : backoffDelay(inboxFailures));
      },
    );
  }

  const offWake = onWake(() => {
    inboxPoll();
    if (pending && !pubInFlight) pubSend();
  });
  inboxPoll();

  return {
    /**
     * Skriv PublicState. Hurtige kald samles: kun den nyeste sendes.
     * Returnerer et løfte, der løser med den gemte version, når denne (eller en
     * nyere) tilstand er gemt. Løftet afvises aldrig.
     */
    publish(state) {
      if (stopped) return Promise.resolve(null);
      pendingSeq++;
      pending = { state, seq: pendingSeq };
      const p = new Promise((resolve) => pubWaiters.push({ seq: pendingSeq, resolve }));
      if (chan.pub === 'gone') setChan('pub', 'retrying');
      if (!pubInFlight && !pubScheduled && !pubTimer) {
        pubScheduled = true;
        Promise.resolve().then(pubSend);
      }
      return p;
    },
    /** Hent inbox nu (og igen straks bagefter, hvis en hentning allerede er i luften). */
    kick() {
      inboxPoll();
    },
    /** Alle kendte spillerdokumenter (pid → PlayerDoc). */
    players() {
      return Object.assign({}, players);
    },
    get v() {
      return savedV;
    },
    stop() {
      stopped = true;
      clearTimeout(pubTimer);
      clearTimeout(inboxTimer);
      offWake();
      pubWaiters.forEach((w) => w.resolve(null));
      pubWaiters = [];
    },
  };
}
