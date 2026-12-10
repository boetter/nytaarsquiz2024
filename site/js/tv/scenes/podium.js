// PODIE — hovedperson: vinderen. Nr. 3 → 2 → 1 med stigende fyrværkeri, så "Godt nytår!".
import { html, useEffect, useMemo } from '../../vendor/preact-htm.js';
import { Avatar, Button, FitText } from '../../ui/kit.js';
import { cx, colorVar } from '../../lib/util.js';
import { num } from '../../lib/format.js';
import { toast } from '../../game/lines.js';
import { useSince, stepOf, useOnStep, hexOf, ToastLine, MiniClock } from '../ui.js';

const RAIN = ['#FF4F6D', '#FFC53D', '#39C6FF', '#2EDFA3', '#B872FF', '#FF8A3D', '#FF6FCF', '#FFE08F'];

/** Tidslinjen afhænger af, hvor mange der er på podiet. */
function marksFor(k) {
  if (k >= 3) return { m: [1200, 3400, 5800, 6800, 11000], at: [0, 1, 3] }; // nr3, nr2, trommehvirvel, nr1, godt nytår
  if (k === 2) return { m: [-1, 1400, 3600, 4600, 8600], at: [1, 3] };
  if (k === 1) return { m: [-1, -1, 1000, 2000, 6000], at: [3] };
  return { m: [-1, -1, -1, -1, 400], at: [] };
}

function Stool({ p, place, open }) {
  return html`<div class=${cx('tv-stool', `tv-stool--${place}`, open && 'is-open')} style=${p ? { '--pc': colorVar(p.color) } : null}>
    <div class="tv-stool-top">
      ${p && open
        ? html`<div class="tv-stool-who">
            <${Avatar} emoji=${p.avatar} color=${p.color} size="xl" class="tv-stool-av" />
            ${place === 1 ? html`<span class="tv-stool-crown" aria-hidden="true">👑</span>` : null}
            <span class="tv-stool-name">${p.name}</span>
            <span class="tv-stool-score">${num(p.score)} point</span>
          </div>`
        : p ? html`<div class="tv-stool-who is-hidden"><span class="tv-stool-q">?</span></div>` : null}
    </div>
    <div class="tv-stool-block"><span class="tv-stool-no">${place}</span></div>
  </div>`;
}

export function PodiumScene({ st, view, tv }) {
  const el = useSince(tv.now, st.at, 120);
  const byPid = useMemo(() => {
    const m = {};
    st.players.forEach((p) => {
      m[p.pid] = p;
    });
    return m;
  }, [st.players]);
  const pod = (st.podium || []).map((pid) => byPid[pid]).filter(Boolean);
  const k = pod.length;
  const T = marksFor(k);
  const step = stepOf(el, T.m.map((x) => (x < 0 ? 1e12 : x)));
  const open3 = step >= 0 && T.m[0] >= 0;
  const open2 = step >= 1 && T.m[1] >= 0;
  const open1 = step >= 3;
  const done = step >= 4;
  const winner = pod[0];
  // Slutstillingen i siden må ikke røbe podiet: de tre øverste rækker står som "?" til deres skammel åbner.
  const podAt = {};
  pod.forEach((p, i) => {
    podAt[p.pid] = i;
  });
  const opened = [open1, open2, open3];

  // Fyrværkeri: ved montering midt i scenen (genindlæsning/demo) sættes himlen straks rigtigt — uden lyd.
  useEffect(() => {
    tv.back.show(open1 || !k ? 3 : 1);
  }, []);
  useOnStep(step, (s) => {
    if (T.m[s] < 0) return;
    if (s === 0 && pod[2]) {
      tv.sfx('drum');
      tv.back.burst({ x: 0.72, y: 0.3, color: hexOf(pod[2].color), size: 0.9 });
    } else if (s === 1 && pod[1]) {
      tv.sfx('drum');
      tv.back.burst({ x: 0.22, y: 0.28, color: hexOf(pod[1].color), size: 1.2 });
      tv.back.show(2);
    } else if (s === 2) {
      for (let i = 0; i < 4; i += 1) setTimeout(() => tv.sfx('drum', { volume: 0.5 + i * 0.12 }), i * 220);
    } else if (s === 3) {
      tv.sfx('fanfare');
      setTimeout(() => tv.sfx('horn'), 700);
      tv.back.show(3);
      tv.front.rain({ colors: RAIN, ms: 6000 });
      tv.front.confetti({ x: 0.5, y: 0.12, count: 160, power: 1.2 });
      if (winner) tv.back.burst({ x: 0.4, y: 0.25, color: [hexOf(winner.color), '#FFC53D'], size: 1.8, shape: 'double' });
    } else if (s === 4 && !k) {
      tv.sfx('fanfare');
      tv.back.show(3);
      tv.front.rain({ colors: RAIN, ms: 6000 });
    }
  });
  const line = useMemo(() => toast('podium', { state: st, view, seed: st.seed }), [st.seed]);
  const n = st.players.length;
  const buttons = html`<div class="tv-podium-actions">
    <${Button} variant="gold" size="lg" icon="🔁" onClick=${() => tv.command('again')}>Én gang til<//>
    <${Button} variant="paper" size="lg" onClick=${() => tv.rt.finish()}>Afslut<//>
  </div>`;

  if (!k) {
    return html`<div class="tv-podium tv-podium--empty">
      <${MiniClock} class="tv-podium-clock" />
      <div class=${cx('tv-newyear', done && 'is-in')}>
        <span class="tv-newyear-text">Godt nytår!</span>
        <${ToastLine} text=${line} />
        ${buttons}
      </div>
    </div>`;
  }

  return html`<div class=${cx('tv-podium', n > 3 && 'has-list')}>
    <div class="tv-podium-main">
      <div class="tv-podium-head">
        ${done
          ? html`<div class="tv-podium-ny" key="ny">
              <span class="tv-newyear-text">Godt nytår!</span>
            </div>`
          : open1
            ? html`<div class="tv-podium-champ" key="champ">
                <span class="tv-kicker tv-kicker--gold">Årets quizmester 2026</span>
                <${FitText} as="h1" max=${8.4} min=${4} class="tv-podium-name">${winner.name}<//>
              </div>`
            : html`<div class="tv-podium-wait" key="wait">
                <span class="tv-kicker">Slutstillingen</span>
                <h1 class="tv-title">${step >= 2 ? 'Og vinderen er …' : 'Hvem står øverst?'}</h1>
              </div>`}
      </div>
      <div class="tv-stools">
        ${k >= 2 ? html`<${Stool} p=${pod[1]} place=${2} open=${open2} />` : null}
        <${Stool} p=${pod[0]} place=${1} open=${open1} />
        ${k >= 3 ? html`<${Stool} p=${pod[2]} place=${3} open=${open3} />` : null}
      </div>
      <div class=${cx('tv-podium-foot', done && 'is-in')}>
        ${done ? html`<${ToastLine} text=${line} />` : null}
        ${done ? buttons : null}
      </div>
    </div>
    ${n > 3
      ? html`<aside class=${cx('tv-final-list', n > 16 && 'is-dense', n > 24 && 'is-tight')}>
          <span class="tv-final-list-title">Slutstillingen</span>
          ${st.players.map((p, i) => {
            const at = podAt[p.pid];
            const top = at !== undefined;
            const hidden = top && !opened[at];
            return html`<div key=${p.pid} class=${cx('tv-fl-row', top && 'is-top', hidden ? 'is-hidden' : top && 'is-shown')} style=${{ '--i': i }}>
              <span class="tv-fl-rank">${p.rank}</span>
              ${hidden
                ? html`<span class="tv-fl-q" aria-hidden="true">?</span>`
                : html`<${Avatar} emoji=${p.avatar} color=${p.color} size="xs" />`}
              <span class="tv-fl-name">${hidden ? '· · ·' : p.name}</span>
              <span class="tv-fl-score">${hidden ? '' : num(p.score)}</span>
            </div>`;
          })}
        </aside>`
      : null}
  </div>`;
}
