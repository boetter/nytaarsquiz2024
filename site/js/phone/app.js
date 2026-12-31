// ============================================================================
// MOBILENS NET-DRIVLAG (spil.html): identitet pr. rum, polling, afsendelse, ur,
// Wake Lock, tilbage-knap og alt det andet, der ikke hører til i visningslaget.
//
//   ?k=KODE        forudfyld rumkoden (har mobilen allerede en identitet i rummet: direkte ind)
//   &h=<hostKey>   gør mobilen til fjernbetjening (gemmes og fjernes straks fra adresselinjen)
// ============================================================================

import { html, render, useState, useEffect, useRef, useMemo } from '../vendor/preact-htm.js';
import { api, clock, newIdentity, createInputSender, createStatePoller } from '../net/api.js';
import { getJSON, setJSON } from '../lib/storage.js';
import { STORE, viewMark, liveMark } from '../game/protocol.js';
import { BANK_ID } from '../game/bank.js';
import { PhoneGame } from './game.js';
import { JoinScreen, cleanCode } from './screens/join.js';
import { makeCelebrate } from './celebrate.js';

const BANK_FLAG = 'nq26.bankReload';
const FX_KEEP = 8;
// Lobby og podie kan stå længe uden at noget sker (gæsterne er ikke kommet; festen er gået videre).
// Så spørger mobilen sjældnere, og skærmen får lov at slukke — en sovende mobil koster ingen kald.
const QUIET_SLOW = 3 * 60 * 1000;   // efter så længe uden ændringer: halvt tempo
const QUIET_SLEEP = 10 * 60 * 1000; // … og efter så længe holdes skærmen ikke længere vågen

// ---------------------------------------------------------------------------
// Lager
// ---------------------------------------------------------------------------
function loadPlayers() {
  const all = getJSON(STORE.PLAYER, {});
  return all && typeof all === 'object' ? all : {};
}
function loadIdentity(code) {
  if (!code) return null;
  const all = loadPlayers();
  return all[code] && typeof all[code] === 'object' ? all[code] : null;
}
function saveIdentity(code, patch) {
  const all = loadPlayers();
  const next = Object.assign({}, all[code] || {}, patch);
  all[code] = next;
  // Ryd gamle rum (højst 12 gemt).
  const codes = Object.keys(all);
  if (codes.length > 12) {
    codes
      .sort((a, b) => (all[a].at || 0) - (all[b].at || 0))
      .slice(0, codes.length - 12)
      .forEach((c) => {
        if (c !== code) delete all[c];
      });
  }
  setJSON(STORE.PLAYER, all);
  return next;
}
function forgetIdentity(code) {
  const all = loadPlayers();
  if (all[code]) {
    // Behold hostKey (fjernbetjeningen), glem spilleren.
    const keep = all[code].hostKey ? { hostKey: all[code].hostKey, at: all[code].at } : null;
    if (keep) all[code] = keep;
    else delete all[code];
    setJSON(STORE.PLAYER, all);
  }
}

/**
 * Identiteten til et join-kald. Har mobilen ingen i rummet, vælger den selv én og gemmer den
 * som "pend", FØR den spørger serveren: bliver svaret væk (eller siden genindlæst), bruger
 * næste forsøg den samme, og serveren genkender spilleren i stedet for at oprette en dublet.
 */
function pendingIdentity(code, fresh) {
  const prior = loadIdentity(code) || {};
  if (!fresh && prior.pid && prior.secret) return { pid: prior.pid, secret: prior.secret };
  const pend = prior.pend && prior.pend.pid && prior.pend.secret ? prior.pend : newIdentity();
  saveIdentity(code, { pend, at: Date.now() });
  return { pid: pend.pid, secret: pend.secret };
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function setUrl(code) {
  try {
    const u = new URL(location.href);
    u.searchParams.delete('h');
    if (code) u.searchParams.set('k', code);
    else u.searchParams.delete('k');
    history.replaceState(history.state, '', u.pathname + (u.searchParams.toString() ? '?' + u.searchParams.toString() : '') + u.hash);
  } catch (e) {
    /* ignorér */
  }
}

function joinError(e) {
  if (!e) return 'Noget gik galt. Prøv igen.';
  if (e.code === 'room_not_found') return 'Den kode kender vi ikke – tjek skærmen.';
  if (e.code === 'room_full') return 'Rummet er fuldt – der er allerede 30 med. Del en mobil med sidemanden!';
  if (e.code === 'bad_name') return 'Skriv et navn – det skal stå på skærmen.';
  if (e.status === 0) return 'Intet net – tjek wifi eller mobildata, og prøv igen.';
  if (e.status >= 500) return 'Serveren hikker. Prøv igen om et øjeblik.';
  return 'Det gik ikke. Prøv igen.';
}

// ---------------------------------------------------------------------------
// Små browser-hjælpere
// ---------------------------------------------------------------------------
/** Hold skærmen vågen, hvor det findes (genanskaffes, når fanen bliver synlig igen). */
function useWakeLock(on) {
  useEffect(() => {
    if (!on || typeof navigator === 'undefined' || !navigator.wakeLock) return undefined;
    let lock = null;
    let dead = false;
    const get = () => {
      if (dead || document.visibilityState !== 'visible') return;
      navigator.wakeLock.request('screen').then(
        (l) => {
          if (dead) l.release().catch(() => {});
          else lock = l;
        },
        () => {},
      );
    };
    const vis = () => {
      if (document.visibilityState === 'visible') get();
    };
    get();
    document.addEventListener('visibilitychange', vis);
    return () => {
      dead = true;
      document.removeEventListener('visibilitychange', vis);
      if (lock) lock.release().catch(() => {});
    };
  }, [on]);
}

/** Tilbage-knappen må ikke smide en ud ved et uheld: første tryk giver en besked, andet går tilbage. */
function useBackGuard(on, toast) {
  useEffect(() => {
    if (!on) return undefined;
    let last = 0;
    let leaving = false;
    try {
      if (!history.state || !history.state.nqGuard) history.pushState({ nqGuard: 1 }, '');
    } catch (e) {
      return undefined;
    }
    const pop = () => {
      if (leaving) return;
      const t = Date.now();
      if (t - last < 3000) {
        leaving = true;
        history.back();
        return;
      }
      last = t;
      history.pushState({ nqGuard: 1 }, '');
      toast('Tryk tilbage én gang til for at forlade spillet.');
    };
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, [on]);
}

// ---------------------------------------------------------------------------
// Spillet (efter "Jeg er med!")
// ---------------------------------------------------------------------------
function GameConn({ code, ident, onLeave, onIdentity, toast }) {
  const [state, setState] = useState(null);
  const [sent, setSent] = useState(() => Object.assign({}, ident.in || {}));
  const [pollStatus, setPollStatus] = useState('ok');
  const [sendStatus, setSendStatus] = useState('ok');
  const [removed, setRemoved] = useState(false);
  const [bankMismatch, setBankMismatch] = useState(false);
  const sentRef = useRef(sent);
  sentRef.current = sent;
  const stateRef = useRef(null);
  const senderRef = useRef(null);
  const pollerRef = useRef(null);
  const wasIn = useRef(false);
  const gameRef = useRef(ident.game || null);
  const rejoining = useRef(false);
  const pausedRef = useRef(!!ident.paused);
  const kickTimers = useRef([]);
  const liveRef = useRef({ mark: '', at: Date.now() }); // sidst, der skete noget (se liveMark)
  const [live, setLive] = useState(0);
  const [dozing, setDozing] = useState(false);
  const celebrate = useMemo(makeCelebrate, []);

  // Skærmen holdes vågen, mens der spilles — men ikke i en lobby eller på et podie, hvor intet
  // har rørt sig længe. Vågner mobilen igen, hentes tilstanden straks (se onWake i net/api.js).
  useEffect(() => {
    setDozing(false);
    const ph = stateRef.current ? stateRef.current.phase : null;
    if (ph === 'pause') {
      setDozing(true); // en pause kan vare længe: lad skærmen slukke
      return undefined;
    }
    if (ph !== 'lobby' && ph !== 'podium') return undefined;
    const t = setTimeout(() => setDozing(true), QUIET_SLEEP);
    return () => clearTimeout(t);
  }, [live]);
  useWakeLock(!dozing);
  useBackGuard(true, toast);

  // Forbindelsen: én sender + én poller pr. identitet.
  useEffect(() => {
    const sender = createInputSender({
      code,
      pid: ident.pid,
      secret: ident.secret,
      initial: ident.in || {},
      onStatus: setSendStatus,
    });
    senderRef.current = sender;
    const poller = createStatePoller({
      code,
      onState: (st) => {
        stateRef.current = st;
        const mark = liveMark(st);
        if (mark !== liveRef.current.mark) {
          liveRef.current = { mark, at: Date.now() };
          setLive((x) => x + 1);
        }
        setState(st);
      },
      interval: pollInterval,
      onStatus: setPollStatus,
    });
    pollerRef.current = poller;
    clock.sync(api, 2).catch(() => {});
    return () => {
      sender.stop();
      poller.stop();
      kickTimers.current.forEach(clearTimeout);
    };
  }, [code, ident.pid]);

  /** Hvor længe til næste poll: kun så tit, som noget kan ændre sig. */
  function pollInterval(st) {
    if (!st) return 2000;
    const now = clock.now();
    const s = sentRef.current || {};
    const until = typeof st.until === 'number' ? st.until : null;
    const quiet = Date.now() - liveRef.current.at > QUIET_SLOW;
    let base;
    switch (st.phase) {
      case 'lobby':
        // Optakten varer 9 s, så selv i halvt tempo er mobilen med, før første afstemning.
        base = quiet ? 4000 : 2000;
        break;
      case 'ask': {
        const answered = s.ans && st.ask && s.ans.step === st.ask.step;
        // Har jeg ikke svaret, sker der intet før deadline (eller værten trykker videre).
        base = answered ? 1000 : 4000;
        break;
      }
      case 'vote':
        base = s.vote && st.vote && s.vote.step === st.vote.step ? 1000 : 1500;
        break;
      case 'wager':
        base = s.wager && st.wager && s.wager.step === st.wager.step ? 1000 : 2000;
        break;
      case 'podium':
      case 'pause':
        base = quiet ? 8000 : 3000;
        break;
      default:
        // Før et spørgsmål (runde, afsløring) skal mobilen nå at se det inden for optakten (4 s).
        base = 2500;
    }
    if (until === null) return base;
    const d = until + 150 - now;
    if (d <= 0) return 600; // deadline passeret, men skærmen har ikke skrevet endnu
    return Math.min(base, d);
  }

  // Reagér på ny tilstand: bank, nyt spil, fjernet af værten.
  useEffect(() => {
    if (!state) return;
    if (state.bank && state.bank !== BANK_ID) {
      let flagged = null;
      try {
        flagged = sessionStorage.getItem(BANK_FLAG);
      } catch (e) {
        flagged = state.bank;
      }
      if (flagged !== state.bank) {
        try {
          sessionStorage.setItem(BANK_FLAG, state.bank);
        } catch (e) {
          /* ignorér */
        }
        location.reload();
        return;
      }
      setBankMismatch(true);
    } else if (bankMismatch) setBankMismatch(false);

    if (state.game !== gameRef.current) {
      const first = gameRef.current === null;
      gameRef.current = state.game;
      if (!first) {
        // Nyt spil i samme rum: jokeren (rundenummer) må ikke hænge ved fra sidste spil.
        update({ joker: { round: 0 } });
        wasIn.current = false;
        setRemoved(false);
      }
      onIdentity({ game: state.game });
    }
    // Er rummet ryddet væk næste gang (en lang pause), skal mobilen vide, at spillet kommer igen.
    const paused = state.phase === 'pause';
    if (pausedRef.current !== paused) {
      pausedRef.current = paused;
      onIdentity({ paused });
    }
    const inList = state.players.some((p) => p.pid === ident.pid);
    if (inList) {
      wasIn.current = true;
      if (removed) setRemoved(false);
    } else if (wasIn.current && !removed) setRemoved(true);
  }, [state]);

  // Senderen siger "gone" (spillerdokumentet er væk): prøv at komme ind igen med samme identitet.
  useEffect(() => {
    if (sendStatus !== 'gone' || rejoining.current) return;
    rejoining.current = true;
    api.join(code, { name: ident.name, avatar: ident.avatar, pid: ident.pid, secret: ident.secret }).then(
      (r) => {
        rejoining.current = false;
        if (r.pid !== ident.pid) onIdentity({ pid: r.pid, secret: r.secret, in: {} }, true);
        else senderRef.current && senderRef.current.set({});
      },
      (e) => {
        rejoining.current = false;
        if (e && e.code === 'room_not_found') setPollStatus('gone');
      },
    );
  }, [sendStatus]);

  function update(patch) {
    const next = Object.assign({}, sentRef.current, patch);
    sentRef.current = next;
    setSent(next);
    if (senderRef.current) senderRef.current.set(patch);
    onIdentity({ in: next });
  }

  function kickSoon(list) {
    list.forEach((ms) => kickTimers.current.push(setTimeout(() => pollerRef.current && pollerRef.current.kick(), ms)));
  }

  const actions = {
    answer(value, t, step) {
      const st = stateRef.current;
      const s = typeof step === 'number' ? step : st && st.ask ? st.ask.step : null;
      if (s === null) return;
      const prev = sentRef.current.ans;
      if (prev && prev.step === s) return; // dobbelt-tryk: kun ét svar pr. spørgsmål
      update({ ans: { step: s, value, t: typeof t === 'number' ? Math.round(t) : null } });
    },
    vote(cat) {
      const st = stateRef.current;
      if (!st || !st.vote || st.vote.winner) return;
      update({ vote: { step: st.vote.step, cat } });
    },
    joker(on) {
      const st = stateRef.current;
      if (!st || st.phase !== 'round' || !st.round) return;
      update({ joker: { round: on ? st.round.no : 0 } });
    },
    wager(amount, step) {
      const st = stateRef.current;
      const s = typeof step === 'number' ? step : st && st.wager ? st.wager.step : null;
      if (s === null) return;
      update({ wager: { step: s, amount: Math.max(0, Math.round(amount)) } });
    },
    fx(kind, e) {
      const item = { id: uid(), kind };
      if (e) item.e = e;
      const list = (sentRef.current.fx || []).concat([item]).slice(-FX_KEEP);
      update({ fx: list });
    },
    control(cmd, arg) {
      if (!ident.hostKey) return;
      const c = { id: uid(), cmd, key: ident.hostKey };
      // "Videre" gælder den fase, mobilen viser lige nu: mobilen er altid lidt bagud, og motoren
      // ignorerer et tryk, der hører til en fase, showet allerede har forladt (dobbelttryk).
      const seen = stateRef.current;
      if (cmd === 'next' && arg === undefined && seen) c.arg = { mark: viewMark(seen) };
      else if (arg !== undefined) c.arg = arg;
      update({ ctl: c });
      kickSoon([700, 1500, 2600]);
    },
    rejoin() {
      // Fjernet af værten: kom ind igen som en ny spiller (ny identitet, valgt her — se pendingIdentity).
      const id = pendingIdentity(code, true);
      api.join(code, { name: ident.name, avatar: ident.avatar, pid: id.pid, secret: id.secret }).then(
        (r) => {
          wasIn.current = false;
          setRemoved(false);
          onIdentity({ pid: r.pid, secret: r.secret, pend: null, in: {} }, true);
        },
        (e) => toast(joinError(e)),
      );
    },
    leave() {
      onLeave();
    },
  };

  const status = pollStatus === 'gone' ? 'gone' : [pollStatus, sendStatus].indexOf('offline') !== -1 ? 'offline' : [pollStatus, sendStatus].indexOf('retrying') !== -1 ? 'retrying' : 'ok';
  const me = { pid: ident.pid, name: ident.name, avatar: ident.avatar };
  if (ident.hostKey) me.hostKey = ident.hostKey;
  const local = { now: clock.now, status, sent, solo: false, demo: false, removed, bankMismatch, celebrate, paused: pausedRef.current };
  return html`<${PhoneGame} state=${state} me=${me} actions=${actions} local=${local} />`;
}

// ---------------------------------------------------------------------------
// Roden: kom ind ↔ spillet
// ---------------------------------------------------------------------------
function PhoneApp({ code0 }) {
  const profile = getJSON(STORE.PROFILE, {}) || {};
  const [code, setCode] = useState(code0);
  const [ident, setIdent] = useState(() => {
    const id = loadIdentity(code0);
    return id && id.pid && id.secret ? id : null;
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [toastMsg, setToastMsg] = useState('');
  const toastTimer = useRef(0);
  const [conn, setConn] = useState(0); // ny forbindelse ved ny identitet

  const toast = (m) => {
    setToastMsg(m);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(''), 3200);
  };

  const join = (o) => {
    setBusy(true);
    setError(null);
    const prior = loadIdentity(o.code) || {};
    const me = pendingIdentity(o.code, false);
    api.join(o.code, { name: o.name, avatar: o.avatar, pid: me.pid, secret: me.secret }).then(
      (r) => {
        setBusy(false);
        setJSON(STORE.PROFILE, { name: o.name, avatar: o.avatar });
        // Kendte serveren mig i forvejen (samme spiller i samme rum), gælder mine gemte svar stadig.
        const known = r.rejoined === true && r.pid === prior.pid;
        const patch = { pid: r.pid, secret: r.secret, pend: null, name: o.name, avatar: o.avatar, at: Date.now(), in: known ? prior.in || {} : {} };
        if (!known) patch.game = null;
        const id = saveIdentity(o.code, patch);
        setUrl(o.code);
        setCode(o.code);
        setIdent(id);
        setConn((x) => x + 1);
      },
      (e) => {
        setBusy(false);
        setError(joinError(e));
      },
    );
  };

  if (!ident) {
    const prior = loadIdentity(code) || {};
    return html`<div class="k-phone-root">
      <${JoinScreen} code=${code} name=${prior.name || profile.name || ''} avatar=${prior.avatar || profile.avatar || ''}
        busy=${busy} error=${error} onSubmit=${join} onEdit=${() => error && setError(null)} />
    </div>`;
  }

  const onIdentity = (patch, reconnect) => {
    const id = saveIdentity(code, Object.assign({ at: Date.now() }, patch));
    if (reconnect) {
      setIdent(id);
      setConn((x) => x + 1);
    }
  };
  const onLeave = () => {
    // En spiller i et spil på pause skal kunne komme tilbage til sine point.
    if (!(loadIdentity(code) || {}).paused) forgetIdentity(code);
    setUrl('');
    setCode('');
    setIdent(null);
  };

  return html`<div class="k-phone-root">
    <${GameConn} key=${code + ':' + ident.pid + ':' + conn} code=${code} ident=${ident}
      onLeave=${onLeave} onIdentity=${onIdentity} toast=${toast} />
    ${toastMsg ? html`<div class="ph-toast" role="status">${toastMsg}</div>` : null}
  </div>`;
}

/** Start mobilen i `host` ud fra adressens parametre. */
export function startPhone(host, params) {
  document.documentElement.classList.add('is-phone');
  const code = cleanCode(params.get('k') || '');
  const h = params.get('h');
  if (code && h) {
    saveIdentity(code, { hostKey: h, at: Date.now() });
  }
  if (h) setUrl(code);
  // Lyd/haptik kræver en brugergestus; vi bruger kun haptik på mobilen (lyden spiller på storskærmen).
  render(html`<${PhoneApp} code0=${code} />`, host);
}

