// PAUSE — hovedperson: stillingen, der venter. Koden bliver stående, så mobilerne kan finde ind igen.
import { html, useMemo } from '../../vendor/preact-htm.js';
import { Avatar, Button } from '../../ui/kit.js';
import { cx, colorVar } from '../../lib/util.js';
import { num } from '../../lib/format.js';
import { qrSvg } from '../../vendor/qr.js';
import { MiniClock, CodeTiles } from '../ui.js';

/** Antal kolonner og størrelse, så op til 30 spillere kan stå der. */
function boardFor(n) {
  if (n <= 5) return { cols: 1, size: 'lg' };
  if (n <= 10) return { cols: 2, size: 'lg' };
  if (n <= 16) return { cols: 2, size: 'md' };
  return { cols: 3, size: 'sm' };
}

/** "63 af 252 spørgsmål" – eller hvor langt et kortere spil er nået. */
export function progressText(st) {
  const p = st.pause || {};
  const r = st.round;
  if (p.of) return `${num(p.done)} af ${num(p.of)} spørgsmål er spillet`;
  if (r && r.final) return 'Kun Midnatsfinalen mangler';
  return r && r.no ? `Runde ${r.no} af ${r.of}` : 'I er lige begyndt';
}

export function PauseScene({ st, tv }) {
  const { rt } = tv;
  const players = st.players;
  const n = players.length;
  const board = boardFor(n);
  const qr = useMemo(() => (rt.online ? qrSvg(rt.joinUrl, { border: 0, ecc: 'M' }) : ''), [rt.joinUrl, rt.online]);
  const p = st.pause || { done: 0, of: null };
  const lost = rt.saved === false;
  return html`<div class="tv-lobby tv-pause">
    <header class="tv-lobby-head">
      <${MiniClock} />
      <h1 class="tv-pause-title"><span aria-hidden="true">⏸</span> Pause</h1>
    </header>
    ${rt.online
      ? html`<div class="tv-ticket">
          <h2 class="tv-ticket-kicker">Kom ind igen</h2>
          <p>Scan koden igen. På en ny mobil skriver du <b>samme navn</b>, så følger pointene med.</p>
          <div class="tv-ticket-qr" dangerouslySetInnerHTML=${{ __html: qr }}></div>
          <${CodeTiles} code=${rt.code} />
        </div>`
      : html`<div class="tv-ticket tv-ticket--local">
          <span class="tv-ticket-kicker">Uden mobiler</span>
          <p>Spørgsmålene fortsætter dér, hvor I slap.</p>
        </div>`}
    <div class="tv-lobby-right">
      <h2 class="tv-guests-count"><span class="tv-guests-label">${progressText(st)}</span></h2>
      ${p.of ? html`<div class="tv-pause-bar" aria-hidden="true"><span style=${{ width: Math.min(100, (p.done / p.of) * 100) + '%' }}></span></div>` : null}
      ${n
        ? html`<ol class=${cx('tv-pboard', `tv-pboard--${board.size}`)} style=${{ '--cols': board.cols, '--rows': Math.ceil(n / board.cols) }}>
            ${players.map((x) => html`<li key=${x.pid} class=${cx('tv-prow', x.away && 'is-away')} style=${{ '--pc': colorVar(x.color) }}>
              <span class="tv-prow-rank">${x.rank}</span>
              <${Avatar} emoji=${x.avatar} color=${x.color} size=${board.size === 'lg' ? 'md' : board.size === 'md' ? 'sm' : 'xs'} />
              <span class="tv-prow-name">${x.name}</span>
              <span class="tv-prow-score">${num(x.score)}</span>
            </li>`)}
          </ol>`
        : html`<div class="tv-pboard is-empty">Ingen mobiler med i dette spil.</div>`}
    </div>
    <p class=${cx('tv-pause-note', lost && 'is-bad')} role="status">
      ${lost
        ? 'Spillet kunne ikke gemmes på denne computer. Lad siden stå åben, til I er færdige.'
        : 'Spillet er gemt. Luk bare siden, og åbn den igen på samme computer.'}
    </p>
    <${Button} variant="gold" size="lg" icon="▶" class="tv-start-btn" onClick=${() => tv.next()}>
      Fortsæt spillet
    <//>
  </div>`;
}
