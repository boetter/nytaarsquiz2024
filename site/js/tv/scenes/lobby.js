// LOBBY — hovedperson: QR-billetten. Gæsterne popper ind som bordkort.
import { html, useMemo } from '../../vendor/preact-htm.js';
import { Button, Avatar } from '../../ui/kit.js';
import { cx, colorVar } from '../../lib/util.js';
import { plural } from '../../lib/format.js';
import { rngFrom } from '../../lib/rng.js';
import { qrSvg } from '../../vendor/qr.js';
import { LENGTHS } from '../../game/protocol.js';
import { CATEGORIES } from '../../../data/categories.js';
import { toast } from '../../game/lines.js';
import { MiniClock, CodeTiles, ToastLine } from '../ui.js';

function guestSize(n) {
  if (n <= 6) return 'xl';
  if (n <= 10) return 'lg';
  if (n <= 18) return 'md';
  return 'sm';
}

function PlaceCard({ p, i, size, onClick }) {
  const tilt = useMemo(() => (rngFrom('tilt:' + p.pid)() * 3 - 1.5).toFixed(2), [p.pid]);
  return html`<button type="button" class=${cx('tv-place', `tv-place--${size}`, p.away && 'is-away')}
    style=${{ '--pc': colorVar(p.color), '--tilt': tilt + 'deg', '--i': Math.min(i, 12) }}
    onClick=${onClick} title=${'Fjern ' + p.name + '?'}>
    <${Avatar} emoji=${p.avatar} color=${p.color} size=${size === 'sm' ? 'sm' : size === 'md' ? 'md' : 'lg'} class="tv-place-av" />
    <span class="tv-place-name">${p.name}</span>
  </button>`;
}

export function LobbyScene({ st, tv }) {
  const { rt } = tv;
  const players = st.players;
  const n = players.length;
  const size = guestSize(n);
  const qr = useMemo(() => (rt.online ? qrSvg(rt.joinUrl, { border: 0, ecc: 'M' }) : ''), [rt.joinUrl, rt.online]);
  const line = useMemo(() => toast('lobby', { state: st, seed: st.seed }), [n, st.seed]);
  const len = st.settings.length;
  const cats = st.settings.cats || [];

  return html`<div class="tv-lobby">
    <div class="tv-lobby-left">
      <div class="tv-logo">
        <span class="tv-logo-kicker">Nytårsquiz</span>
        <span class="tv-logo-year">2026</span>
        <span class="tv-logo-sub">Året, der gik – på den sjove måde</span>
      </div>
      ${rt.online
        ? html`<div class="tv-ticket">
            <div class="tv-ticket-qr" dangerouslySetInnerHTML=${{ __html: qr }}></div>
            <div class="tv-ticket-text">
              <span class="tv-ticket-kicker">Scan med mobilen</span>
              <span class="tv-ticket-or">– eller gå ind på</span>
              <span class="tv-ticket-url">${rt.displayUrl}</span>
              <span class="tv-ticket-or">og tast koden</span>
              <${CodeTiles} code=${rt.code} />
            </div>
          </div>`
        : html`<div class="tv-ticket tv-ticket--local">
            <div class="tv-ticket-text">
              <span class="tv-ticket-kicker">Uden mobiler i aften</span>
              <span class="tv-ticket-local">Spørgsmålene kommer på skærmen. I svarer i flok – højt – og værten trykker videre.</span>
              <span class="tv-ticket-or">Mellemrum = videre · 1, 2, 3 = vælg kategori</span>
            </div>
          </div>`}
    </div>

    <div class="tv-lobby-right">
      <div class="tv-guests-head">
        <div class="tv-guests-count">
          ${n ? html`<span class="tv-guests-num">${n}</span>` : null}
          <span class="tv-guests-label">${!n ? 'Venter på gæsterne …' : n === 1 ? 'spiller er klar' : 'spillere er klar'}</span>
        </div>
        <${MiniClock} />
      </div>
      <div class=${cx('tv-guests', `tv-guests--${size}`, !n && 'is-empty')}>
        ${n
          ? players.map((p, i) => html`<${PlaceCard} key=${p.pid} p=${p} i=${i} size=${size} onClick=${() => tv.open({ kind: 'kick', pid: p.pid, name: p.name })} />`)
          : html`<div class="tv-guests-empty">
              <span class="tv-guests-empty-icon" aria-hidden="true">📱</span>
              <span>${rt.online ? 'Scan koden – eller start uden mobiler.' : 'Værten styrer showet i aften.'}</span>
            </div>`}
      </div>
      ${n <= 18 ? html`<${ToastLine} text=${line} class="tv-lobby-toast" />` : null}
    </div>

    <div class="tv-lobby-bottom">
      <div class="tv-lengths" role="radiogroup" aria-label="Spillængde">
        ${Object.keys(LENGTHS).map((id) => {
          const L = LENGTHS[id];
          return html`<button type="button" key=${id} role="radio" aria-checked=${len === id ? 'true' : 'false'}
            class=${cx('tv-len', len === id && 'is-on')} onClick=${() => tv.command('length', id)}>
            <span class="tv-len-name">${L.label}</span>
            <span class="tv-len-blurb">${shortBlurb(L.blurb)}</span>
          </button>`;
        })}
      </div>
      <button type="button" class="tv-catsbtn" onClick=${() => tv.open({ kind: 'cats' })}>
        <span class="tv-catsbtn-emojis" aria-hidden="true">${CATEGORIES.filter((c) => cats.indexOf(c.id) !== -1).slice(0, 3).map((c) => c.emoji).join('')}</span>
        <span>Kategorier · ${cats.length}/${CATEGORIES.length}</span>
      </button>
      <div class="tv-lobby-small">
        <button type="button" class=${cx('tv-ghost', !tv.unlocked && !tv.muted && 'is-hint')} onClick=${() => tv.toggleMute()} title="Lyd (M)" aria-label=${tv.muted ? 'Lyd fra – tænd lyden' : 'Lyd'}>
          <span class="tv-ghost-icon" aria-hidden="true">${tv.muted ? '🔇' : '🔈'}</span>${!tv.unlocked && !tv.muted ? html`<span>Klik for lyd</span>` : null}
        </button>
        <button type="button" class="tv-ghost" onClick=${() => tv.fullscreen()} title="Fuld skærm (F)" aria-label="Fuld skærm"><span class="tv-ghost-icon" aria-hidden="true">⛶</span></button>
        ${rt.online ? html`<button type="button" class="tv-ghost" onClick=${() => tv.open({ kind: 'remote' })} title="Fjernbetjening til din mobil" aria-label="Fjernbetjening"><span class="tv-ghost-icon" aria-hidden="true">📱</span></button>` : null}
      </div>
      <div class="tv-start">
        <${Button} variant="gold" size="lg" icon=${n ? '🎆' : '🎙️'} class="tv-start-btn" onClick=${() => tv.command('start')}>
          ${n ? 'Start showet' : 'Start uden mobiler'}
        <//>
        <span class="tv-start-hint"><kbd>Mellemrum</kbd></span>
      </div>
    </div>
  </div>`;
}

/** "hele året – ca. 75 min." → "ca. 75 min." (plads i bundrækken). */
function shortBlurb(b) {
  const m = /ca\.\s*\d+\s*min\.?/.exec(b || '');
  return m ? m[0] : b;
}

/** Dialogindhold: vælg kategorier (mindst 3). */
export function CatsDialog({ st, tv }) {
  const on = st.settings.cats || [];
  const toggle = (id) => {
    const has = on.indexOf(id) !== -1;
    if (has && on.length <= 3) return;
    const next = has ? on.filter((c) => c !== id) : on.concat([id]);
    tv.command('cats', next);
  };
  return html`<div class="tv-dlg-cats">
    <h2 class="tv-dlg-title">Hvilke kategorier skal med?</h2>
    <p class="tv-dlg-sub">Mindst tre. ${plural(on.length, 'kategori', 'kategorier')} valgt.</p>
    <div class="tv-catgrid">
      ${CATEGORIES.map((c) => {
        const isOn = on.indexOf(c.id) !== -1;
        return html`<button type="button" key=${c.id} class=${cx('tv-catopt', isOn && 'is-on')} style=${{ '--cc': colorVar(c.color) }}
          aria-pressed=${isOn ? 'true' : 'false'} onClick=${() => toggle(c.id)}>
          <span class="tv-catopt-emoji" aria-hidden="true">${c.emoji}</span>
          <span class="tv-catopt-name">${c.name}</span>
          <span class="tv-catopt-check" aria-hidden="true">${isOn ? '✓' : ''}</span>
        </button>`;
      })}
    </div>
  </div>`;
}

/** Dialogindhold: fjernbetjeningens QR (hostKey vises først her). */
export function RemoteDialog({ tv }) {
  const svg = useMemo(() => qrSvg(tv.rt.remoteUrl, { border: 0, ecc: 'M' }), [tv.rt.remoteUrl]);
  return html`<div class="tv-dlg-remote">
    <div class="tv-dlg-remote-qr" dangerouslySetInnerHTML=${{ __html: svg }}></div>
    <div class="tv-dlg-remote-text">
      <h2 class="tv-dlg-title">Fjernbetjening</h2>
      <p class="tv-dlg-sub">Scan med <b>din egen</b> mobil – så kan du starte og skifte scene derfra. Vis den ikke til gæsterne.</p>
    </div>
  </div>`;
}
