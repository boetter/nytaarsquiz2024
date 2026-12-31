// ============================================================================
// STORSKÆRMENS APP: vælger scene ud fra fasen, skifter med et kvikt "papir-klip",
// og står for værtens betjening (taster + bjælke), lyd, fyrværkeri, Wake Lock og tilstande.
// Hver scene er en ren funktion af (PublicState, engine.view(), tv-kontekst).
// ============================================================================

import { html, useState, useEffect, useMemo, useRef } from '../vendor/preact-htm.js';
import { makeCtx, revealMsOf } from '../ui/shells.js';
import { Button } from '../ui/kit.js';
import { cx } from '../lib/util.js';
import { sound } from '../fx/sound.js';
import { questionById } from '../game/bank.js';
import { viewMark } from '../game/protocol.js';
import { LobbyScene, CatsDialog, RemoteDialog } from './scenes/lobby.js';
import { IntroScene } from './scenes/intro.js';
import { VoteScene } from './scenes/vote.js';
import { RoundScene } from './scenes/round.js';
import { AskScene, RevealScene } from './scenes/play.js';
import { ScoresScene } from './scenes/scores.js';
import { WagerScene } from './scenes/wager.js';
import { AwardsScene } from './scenes/awards.js';
import { PodiumScene } from './scenes/podium.js';
import { PauseScene } from './scenes/pause.js';
import { inProgress } from './runtime.js';
import { hexOf } from './ui.js';

const SCENES = {
  lobby: LobbyScene, intro: IntroScene, vote: VoteScene, round: RoundScene, ask: AskScene,
  reveal: RevealScene, scores: ScoresScene, wager: WagerScene, awards: AwardsScene, podium: PodiumScene, pause: PauseScene,
};
const FX_PHASES = ['lobby', 'reveal', 'scores', 'awards', 'podium'];
const SHOW_LEVEL = { lobby: 1, intro: 1, podium: 1, pause: 1 };
const CANNOT_PAUSE = ['lobby', 'awards', 'podium', 'pause'];
const PHASE_SOUND = { intro: 'fanfare', vote: 'whoosh', round: 'whoosh', ask: 'whoosh', scores: 'whoosh', wager: 'drum', awards: 'fanfare', lobby: 'pop' };
const VIEW_EVENTS = { answer: 1, vote: 1, wager: 1, joker: 1, tiebreak: 1 };

/** Så længe efter et sceneskift ignoreres "Videre" (ms). */
const NEXT_GUARD_MS = 500;

function sceneKey(st) {
  return st.game + ':' + st.phase + ':' + st.step;
}

/** Gammel scene glider ud, ny popper ind (300–500 ms). */
function SceneSwitch({ k, children }) {
  const last = useRef({ k, node: children });
  const [leaving, setLeaving] = useState(null);
  if (last.current.k !== k) {
    const old = last.current;
    last.current = { k, node: children };
    // sættes i en effekt herunder (ikke under tegningen)
    last.current.pending = old;
  } else {
    last.current.node = children;
  }
  useEffect(() => {
    const old = last.current.pending;
    if (!old) return undefined;
    last.current.pending = null;
    setLeaving(old);
    const id = setTimeout(() => setLeaving((x) => (x === old ? null : x)), 460);
    return () => clearTimeout(id);
  }, [k]);
  const pend = last.current.pending;
  const out = pend || leaving;
  return html`<div class="tv-scenes">
    ${out && out.k !== k ? html`<div key=${'s:' + out.k} class="tv-scene is-leaving" aria-hidden="true">${out.node}</div>` : null}
    <div key=${'s:' + k} class="tv-scene is-current" data-scene=${k}>${children}</div>
  </div>`;
}

function Dialog({ title, children, onClose, actions }) {
  const box = useRef(null);
  useEffect(() => {
    const opener = document.activeElement;
    const restore = opener?.matches(':focus-visible');
    box.current?.querySelector('button')?.focus();
    return () => { if (restore) opener.focus(); };
  }, []);
  const tab = (e) => {
    if (e.key !== 'Tab') return;
    const buttons = box.current.querySelectorAll('button:not(:disabled)');
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    if (e.target === (e.shiftKey ? first : last)) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    }
  };
  return html`<div class="tv-dlg-backdrop" onClick=${(e) => e.target === e.currentTarget && onClose()}>
    <div ref=${box} onKeyDown=${tab} class="tv-dlg" role="dialog" aria-modal="true" aria-label=${title || ''}>
      <button type="button" class="tv-dlg-x" aria-label="Luk" onClick=${onClose}>✕</button>
      ${children}
      ${actions ? html`<div class="tv-dlg-actions">${actions}</div>` : null}
    </div>
  </div>`;
}

export function App({ rt, back, front, error }) {
  const engine = rt.engine;
  const [st, setSt] = useState(() => engine.public());
  const [vTick, setVTick] = useState(0);
  const [dialog, setDialog] = useState(null);
  const [status, setStatus] = useState(rt.status);
  const [paused, setPaused] = useState(rt.paused);
  const [muted, setMuted] = useState(sound.muted);
  const [unlocked, setUnlocked] = useState(sound.unlocked);
  const [active, setActive] = useState(false);
  const stRef = useRef(st);
  stRef.current = st;
  const dlgRef = useRef(dialog);
  dlgRef.current = dialog;

  const rm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const tv = useMemo(() => {
    const sfx = (name, o) => {
      try {
        sound.play(name, o);
      } catch (e) {
        /* uden lyd */
      }
    };
    const t = {
      rt,
      now: rt.now,
      sfx,
      back,
      front,
      reducedMotion: rm,
      command: (c, a) => rt.command(c, a),
      // Svarformernes konfetti/brag går i den bageste himmel: aldrig oven på tekst, man læser.
      ctx: makeCtx({ surface: 'tv', sfx: (n) => sfx(n), fx: back, reducedMotion: rm }),
    };
    return t;
  }, []);
  tv.open = setDialog;
  tv.muted = muted;
  tv.unlocked = unlocked;
  tv.toggleMute = () => {
    sound.setMuted(!sound.muted);
    setMuted(sound.muted);
  };
  tv.fullscreen = () => {
    const d = document;
    try {
      if (d.fullscreenElement) d.exitFullscreen().catch(() => {});
      else if (d.documentElement.requestFullscreen) d.documentElement.requestFullscreen().catch(() => {});
    } catch (e) {
      /* ikke tilladt (fx headless) */
    }
  };

  // Motoren → tegning
  useEffect(() => {
    const off = engine.subscribe(() => setSt(engine.public()));
    setSt(engine.public());
    const offS = rt.onStatus(setStatus);
    const offP = rt.onPaused(setPaused);
    rt.start();
    return () => {
      off();
      offS();
      offP();
      rt.stop();
    };
  }, []);

  // Himlens lyde (dæmpet, varieret tonehøjde)
  useEffect(() => {
    const hook = (name, o) => {
      const size = (o && o.size) || 1;
      const play = () => tv.sfx(name, { volume: Math.min(0.55, 0.22 + 0.18 * size), pitch: 0.85 + Math.random() * 0.3 });
      const d = o && o.delay ? o.delay * 1000 : 0;
      if (d > 0) setTimeout(play, d);
      else play();
    };
    back.onSound = hook;
    front.onSound = hook;
  }, []);

  // Hændelser → lyd og effekter
  useEffect(
    () =>
      rt.onEvents((evs) => {
        const s = engine.public();
        const find = (pid) => s.players.find((p) => p.pid === pid);
        let dirty = false;
        evs.forEach((e) => {
          if (VIEW_EVENTS[e.type]) dirty = true;
          const p = e.pid ? find(e.pid) : null;
          switch (e.type) {
            case 'join':
              tv.sfx('join');
              if (p) back.rocket({ x: 0.12 + Math.random() * 0.76, y: 0.16 + Math.random() * 0.22, color: hexOf(p.color), label: p.name, size: 0.8 });
              break;
            case 'back':
              tv.sfx('pop', { volume: 0.3 });
              break;
            case 'fx':
              if (!p || FX_PHASES.indexOf(s.phase) === -1) break;
              if (e.kind === 'rocket') back.rocket({ x: 0.08 + Math.random() * 0.84, color: hexOf(p.color), label: p.name, size: 0.75 });
              else if (e.e) {
                // Hold reaktioner langs kanten, så QR-koden og facit bliver fri.
                const side = s.phase === 'reveal' || s.phase === 'lobby';
                const x = side ? (Math.random() < 0.5 ? 0.02 : 0.935) + Math.random() * 0.045 : 0.06 + Math.random() * 0.88;
                front.emoji({ x, emoji: e.e, size: side ? 1 : 1.3 });
              }
              break;
            case 'answer':
              tv.sfx('lock', { volume: 0.35, pitch: 0.9 + Math.random() * 0.3 });
              break;
            case 'vote':
              tv.sfx('pop', { volume: 0.4, pitch: 0.9 + Math.random() * 0.3 });
              break;
            case 'joker':
              if (e.on) tv.sfx('flip');
              break;
            case 'wager':
              tv.sfx('lock', { volume: 0.4 });
              break;
            case 'tiebreak':
              tv.sfx('drum');
              break;
            case 'phase':
              if (PHASE_SOUND[e.phase]) tv.sfx(PHASE_SOUND[e.phase], { volume: 0.7 });
              break;
            default:
              break;
          }
        });
        if (dirty) setVTick((x) => x + 1);
      }),
    [],
  );

  // Baggrundsfyrværkeri pr. fase (podiet styrer selv sit crescendo)
  useEffect(() => {
    if (st.phase !== 'podium') back.show(SHOW_LEVEL[st.phase] || 0);
  }, [st.phase, st.game]);

  // Lyd låses op ved første gestus; musen viser værtsbjælken
  useEffect(() => {
    let hideT = 0;
    const unlock = () => {
      sound.unlock();
      setTimeout(() => setUnlocked(sound.unlocked), 250);
    };
    const move = () => {
      setActive(true);
      clearTimeout(hideT);
      hideT = setTimeout(() => setActive(false), 3000);
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('mousemove', move);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('mousemove', move);
      clearTimeout(hideT);
    };
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle('tv-idle', !active);
  }, [active]);

  // Wake Lock (ikke i demo)
  useEffect(() => {
    if (rt.kind === 'demo' || !navigator.wakeLock) return undefined;
    let lock = null;
    const get = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock.request('screen').then((l) => { lock = l; }, () => {});
    };
    get();
    document.addEventListener('visibilitychange', get);
    return () => {
      document.removeEventListener('visibilitychange', get);
      if (lock) lock.release().catch(() => {});
    };
  }, []);

  // "Videre" gælder den scene, værten ser: ikke i det første halve sekund efter et sceneskift
  // (dobbelttryk, hoppende klikker), og altid med mærket for det viste (viewMark), så et tryk
  // aldrig rammer noget, der først lige er begyndt.
  const next = () => {
    const s = stRef.current;
    if (s.phase === 'lobby') rt.command('start');
    else if (s.phase !== 'podium' && rt.now() - s.at >= NEXT_GUARD_MS) rt.command('next', { mark: viewMark(s) });
  };
  tv.next = next;

  // Taster
  useEffect(() => {
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      sound.unlock();
      setTimeout(() => setUnlocked(sound.unlocked), 250);
      const key = e.key;
      if (dlgRef.current) {
        if (key === 'Escape') setDialog(null);
        return;
      }
      const s = stRef.current;
      // I lobbyen og i en pause skal tastaturet kunne aktivere en fokuseret knap.
      if ((s.phase === 'lobby' || s.phase === 'pause') && e.target.closest?.('button') && (key === ' ' || key === 'Enter')) return;
      if (key === ' ' || key === 'Enter' || key === 'ArrowRight') {
        e.preventDefault();
        if (!e.repeat) next();
      } else if (key === 'a' || key === 'A') rt.command('auto', !s.settings.auto);
      else if ((key === 'p' || key === 'P') && !e.repeat && s.phase !== 'pause') rt.command('pause');
      else if (key === 'm' || key === 'M') tv.toggleMute();
      else if (key === 'f' || key === 'F') tv.fullscreen();
      else if ((key === '1' || key === '2' || key === '3') && s.phase === 'vote' && s.vote && !s.vote.winner) {
        const id = s.vote.options[Number(key) - 1];
        if (id) rt.command('pick', id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const view = useMemo(() => engine.view(), [st, vTick]);
  const Scene = SCENES[st.phase] || LobbyScene;
  const scene = html`<${Scene} st=${st} view=${view} tv=${tv} />`;

  // "Tryk Mellemrum" i de faser, der venter på værten
  const el = rt.now() - st.at;
  let waitAfter = null;
  if (st.until === null) {
    if (st.phase === 'reveal') {
      const q = view.question || (st.reveal && questionById(st.reveal.id));
      waitAfter = (q ? revealMsOf(q) : 3000) + 3000;
    } else if (st.phase === 'scores' || st.phase === 'awards') waitAfter = 2600;
    else if (st.phase === 'intro' || st.phase === 'round' || st.phase === 'wager') waitAfter = 0;
  }
  const showWait = waitAfter !== null && el >= waitAfter;
  const [, force] = useState(0);
  useEffect(() => {
    if (waitAfter === null || showWait) return undefined;
    const id = setTimeout(() => force((x) => x + 1), Math.max(50, waitAfter - el + 30));
    return () => clearTimeout(id);
  }, [st, waitAfter, showWait]);

  const closeDlg = () => setDialog(null);
  let dlg = null;
  if (dialog && dialog.kind === 'kick') {
    dlg = html`<${Dialog} title="Fjern spiller" onClose=${closeDlg} actions=${html`
      <${Button} variant="danger" size="lg" onClick=${() => { rt.command('kick', dialog.pid); closeDlg(); }}>Fjern<//>
      <${Button} variant="paper" size="lg" onClick=${closeDlg}>Fortryd<//>`}>
      <h2 class="tv-dlg-title">Fjern ${dialog.name}?</h2>
      <p class="tv-dlg-sub">${dialog.name} ryger ud af rummet og kan ikke komme ind igen med samme mobil.</p>
    <//>`;
  } else if (dialog && dialog.kind === 'end') {
    dlg = html`<${Dialog} title="Afslut showet" onClose=${closeDlg} actions=${html`
      <${Button} variant="danger" size="lg" onClick=${() => { rt.command('end'); closeDlg(); }}>Afslut nu<//>
      <${Button} variant="paper" size="lg" onClick=${closeDlg}>Fortsæt showet<//>`}>
      <h2 class="tv-dlg-title">Afslut showet nu?</h2>
      <p class="tv-dlg-sub">Stillingen lige nu bliver slutresultatet, og vi går direkte til podiet.</p>
    <//>`;
  } else if (dialog && dialog.kind === 'cats') {
    dlg = html`<${Dialog} title="Kategorier" onClose=${closeDlg} actions=${html`<${Button} variant="gold" size="lg" onClick=${closeDlg}>Færdig<//>`}>
      <${CatsDialog} st=${st} tv=${tv} />
    <//>`;
  } else if (dialog && dialog.kind === 'remote') {
    dlg = html`<${Dialog} title="Fjernbetjening" onClose=${closeDlg} actions=${html`<${Button} variant="gold" size="lg" onClick=${closeDlg}>Luk<//>`}>
      <${RemoteDialog} tv=${tv} />
    <//>`;
  }

  const hostBtn = (label, key, onClick, on) => html`<button type="button" class=${cx('tv-hb-btn', on && 'is-on')}
    onClick=${(e) => { e.currentTarget.blur(); onClick(); }}>${label}${key ? html`<kbd>${key}</kbd>` : null}</button>`;

  return html`<div class=${cx('tv-app', `is-${st.phase}`, rm && 'is-rm')}>
    <div class="k-stage16x9 tv-stage">
      <${SceneSwitch} k=${sceneKey(st)}>${scene}<//>

      ${status !== 'ok' && status !== 'gone' ? html`<div class="tv-status" role="status"><span class="tv-status-dot"></span>Forbindelsen driller …</div>` : null}
      ${!unlocked && !muted && st.phase !== 'lobby' && st.phase !== 'pause' && (status === 'ok' || status === 'gone') ? html`<div class="tv-soundhint">🔈 Klik et sted for lyd</div>` : null}
      ${rt.kind === 'demo' ? html`<div class="tv-demotag">Demo</div>` : null}
      ${st.pausing ? html`<div class="tv-waithint" role="status">⏸ Pausen begynder efter facit</div>`
        : showWait ? html`<div class="tv-waithint">Tryk <kbd>Mellemrum</kbd> for at gå videre</div>` : null}
      ${error ? html`<div class="tv-demoerr">Demo: ${error}</div>` : null}

      <nav class=${cx('tv-hostbar', active && 'is-on')} aria-label="Værtens betjening">
        <span class="tv-hb-room">${rt.online ? 'Rum ' + rt.code : 'Uden mobiler'}</span>
        ${hostBtn(st.phase === 'lobby' ? '▶ Start' : st.phase === 'pause' ? '▶ Fortsæt' : '▶ Videre', 'Mellemrum', next)}
        ${CANNOT_PAUSE.includes(st.phase) ? null : hostBtn(st.pausing ? '⏸ Fortryd pause' : '⏸ Pause', 'P', () => rt.command('pause'), st.pausing)}
        ${hostBtn(st.settings.auto ? 'Auto: til' : 'Auto: fra', 'A', () => rt.command('auto', !st.settings.auto), st.settings.auto)}
        ${hostBtn(muted ? '🔇 Lyd' : '🔈 Lyd', 'M', tv.toggleMute, !muted)}
        ${hostBtn('⛶ Fuld skærm', 'F', tv.fullscreen)}
        ${st.phase !== 'lobby' && st.phase !== 'podium' ? hostBtn('Afslut', null, () => setDialog({ kind: 'end' })) : null}
      </nav>

      ${dlg}
      ${paused
        ? html`<div class="tv-dlg-backdrop is-solid"><div class="tv-dlg">
            <h2 class="tv-dlg-title">Showet kører i en anden fane</h2>
            <p class="tv-dlg-sub">Rum ${rt.code} er åbnet et andet sted, så denne fane holder pause for ikke at forstyrre.</p>
            <div class="tv-dlg-actions"><${Button} variant="gold" size="lg" onClick=${() => rt.takeBack()}>Tag showet hertil<//></div>
          </div></div>`
        : status === 'gone'
          ? html`<div class="tv-dlg-backdrop is-solid"><div class="tv-dlg">
              <h2 class="tv-dlg-title">${inProgress(st.phase) ? 'Rummet er lukket' : 'Rummet findes ikke længere'}</h2>
              <p class="tv-dlg-sub">${inProgress(st.phase)
                ? 'Serveren har ryddet rum ' + rt.code + ' væk, men spillet og pointene er gemt her. Åbn rummet igen med samme kode.'
                : 'Rum ' + rt.code + ' er udløbet på serveren. Start et nyt rum – gæsterne scanner bare den nye kode.'}</p>
              <div class="tv-dlg-actions"><${Button} variant="gold" size="lg" onClick=${() => (inProgress(st.phase) ? rt.reopen() : rt.newRoom())}>${inProgress(st.phase) ? 'Åbn rummet igen' : 'Nyt rum'}<//></div>
            </div></div>`
          : null}
    </div>
  </div>`;
}
