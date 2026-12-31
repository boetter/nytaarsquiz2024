// LOBBY — hovedperson: QR-billetten. Gæsterne popper ind som bordkort.
import { html, useMemo, useState } from '../../vendor/preact-htm.js';
import { Button, Avatar } from '../../ui/kit.js';
import { cx, colorVar } from '../../lib/util.js';
import { plural } from '../../lib/format.js';
import { qrSvg } from '../../vendor/qr.js';
import { LENGTHS } from '../../game/protocol.js';
import { QUESTIONS } from '../../game/bank.js';
import { availableLengths, themeQuestions, themeText } from '../../game/lengths.js';
import { CATEGORIES, CATEGORY_GROUPS, CATEGORY_BY_ID } from '../../../data/categories.js';
import { toast } from '../../game/lines.js';
import { MiniClock, CodeTiles, ToastLine } from '../ui.js';

function guestSize(n) {
  if (n <= 6) return 'xl';
  if (n <= 10) return 'lg';
  if (n <= 18) return 'md';
  return 'sm';
}

function PlaceCard({ p, i, size, onClick }) {
  return html`<button type="button" class=${cx('tv-place', `tv-place--${size}`, p.away && 'is-away')}
    style=${{ '--pc': colorVar(p.color), '--i': Math.min(i, 12) }}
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

  const theme = cats.length === 1 && CATEGORY_BY_ID[cats[0]];
  const preset = CATEGORY_GROUPS.find((g) => g.cats.length === cats.length && g.cats.every((id) => cats.includes(id)));
  const lengths = useMemo(() => availableLengths(QUESTIONS, cats), [cats.join(',')]);

  return html`<div class="tv-lobby">
    <header class="tv-lobby-head">
      <${MiniClock} />
      <h1 class="k-logo"><span>Nytårsquiz</span> <span class="k-year">2026</span></h1>
      <div class="tv-lobby-small">
        <button type="button" class=${cx('tv-ghost', !tv.unlocked && !tv.muted && 'is-hint')} onClick=${() => tv.toggleMute()} title="Lyd (M)" aria-label=${tv.muted ? 'Lyd fra – tænd lyden' : 'Lyd'}>
          <span class="tv-ghost-icon" aria-hidden="true">${tv.muted ? '🔇' : '🔈'}</span>
        </button>
        <button type="button" class="tv-ghost" onClick=${() => tv.fullscreen()} title="Fuld skærm (F)" aria-label="Fuld skærm"><span class="tv-ghost-icon" aria-hidden="true">⛶</span></button>
        ${rt.online ? html`<button type="button" class="tv-ghost" onClick=${() => tv.open({ kind: 'remote' })} title="Fjernbetjening til din mobil" aria-label="Fjernbetjening"><span class="tv-ghost-icon" aria-hidden="true">📱</span></button>` : null}
      </div>
    </header>
    ${rt.online
      ? html`<div class="tv-ticket">
          <h2 class="tv-ticket-kicker">Spil med nu!</h2>
          <p>Scan med mobilen, eller tast koden på <b class="tv-ticket-url">${rt.displayUrl}</b></p>
          <div class="tv-ticket-qr" dangerouslySetInnerHTML=${{ __html: qr }}></div>
          <${CodeTiles} code=${rt.code} />
        </div>`
      : html`<div class="tv-ticket tv-ticket--local">
          <span class="tv-ticket-kicker">Uden mobiler i aften</span>
          <p>Spørgsmålene kommer på skærmen. I svarer højt i flok, og værten trykker videre.</p>
          <p>Mellemrum = videre · 1, 2, 3 = vælg kategori</p>
        </div>`}

    <div class="tv-lobby-right">
      <h2 class="tv-guests-count">
        ${n ? html`<span class="tv-guests-num">${n}</span>` : null}
        <span class="tv-guests-label">${!n ? 'Venter på gæsterne …' : n === 1 ? 'spiller er klar' : 'spillere er klar'}</span>
      </h2>
      <div class=${cx('tv-guests', `tv-guests--${size}`, !n && 'is-empty')}>
        ${n
          ? players.map((p, i) => html`<${PlaceCard} key=${p.pid} p=${p} i=${i} size=${size} onClick=${() => tv.open({ kind: 'kick', pid: p.pid, name: p.name })} />`)
          : html`<div class="tv-guests-empty">
              <span class="tv-guests-empty-icon" aria-hidden="true"></span>
              <span>${rt.online ? 'Scan koden, eller start uden mobiler.' : 'Værten styrer showet i aften.'}</span>
            </div>`}
      </div>
      ${n <= 6 ? html`<${ToastLine} text=${line} class="tv-lobby-toast" />` : null}
      ${theme ? html`<div class="tv-lengths tv-theme">
          <b>${theme.emoji} ${theme.name}</b> ${themeQuestions(QUESTIONS, theme.id)} spørgsmål + finale
        </div>`
        : html`<div class="tv-lengths" role="radiogroup" aria-label="Spillængde">
          ${Object.values(LENGTHS).map((L) => html`<button type="button" key=${L.id} role="radio" aria-checked=${len === L.id}
              disabled=${!lengths.includes(L.id)} title=${lengths.includes(L.id) ? L.blurb : 'Vælg flere kategorier for at spille så længe'}
              class=${cx('tv-len', len === L.id && 'is-on')} onClick=${() => tv.command('length', L.id)}>
            <span class="tv-len-name">${L.label}</span>
            <span class="tv-len-blurb">${shortBlurb(L.blurb)}</span>
          </button>`)}
        </div>`}
    </div>

    <button type="button" class="tv-catsbtn" onClick=${() => tv.open({ kind: 'cats' })}>
      <span>Kategorier</span>
      <span>${preset ? preset.name : cats.length + '/' + CATEGORIES.length}</span>
    </button>
    <${Button} variant="gold" size="lg" icon="▶" class="tv-start-btn" onClick=${() => tv.command('start')}>
      Start showet
    <//>
  </div>`;
}

/** "hele året – ca. 75 min." → "ca. 75 min." (plads i bundrækken). */
function shortBlurb(b) {
  const m = /ca\.\s*\d+\s*min\.?/.exec(b || '');
  return m ? m[0] : b;
}

const presets = [{ name: 'Alle', id: 'all', cats: CATEGORIES.map((c) => c.id) }, ...CATEGORY_GROUPS];

/** Forvalg for hele familien, eller sammensæt selv en blanding. */
export function CatsDialog({ st, tv }) {
  const on = st.settings.cats;
  const [single, setSingle] = useState(on.length === 1);
  const select = (ids) => tv.command('cats', ids);
  const toggle = (id) => {
    if (single) return select([id]);
    const next = on.includes(id) ? on.filter((c) => c !== id) : [...on, id];
    if (next.length) select(next);
  };
  return html`<div class="tv-dlg-cats">
    <h2 class="tv-dlg-title">Hvilke kategorier skal med?</h2>
    <div class="tv-presets">
      ${presets.map((g) => html`<button type="button" key=${g.id}
        aria-pressed=${!single && g.cats.length === on.length && g.cats.every((id) => on.includes(id))}
        onClick=${() => { setSingle(false); select(g.cats); }}>${g.name}</button>`)}
      <button type="button" aria-pressed=${single} onClick=${() => {
        if (!single && on.length > 1) select([on[0]]);
        setSingle(!single);
      }}>Ét emne</button>
    </div>
    <p class="tv-dlg-sub" aria-live="polite">${on.length === 1
      ? themeText(QUESTIONS, on[0]) + '. ' + (single ? 'Vælg et emne, eller tryk på »Ét emne« igen for at blande.' : 'Vælg flere for at blande.')
      : plural(on.length, 'kategori', 'kategorier') + ' valgt. Tryk for at tilføje eller fjerne.'}</p>
    <div class="tv-catgrid">
      ${CATEGORY_GROUPS.flatMap((g) => g.cats).map((id) => {
        const c = CATEGORY_BY_ID[id];
        const isOn = on.includes(id);
        return html`<button type="button" key=${id} class=${cx('tv-catopt', isOn && 'is-on')} style=${{ '--cc': colorVar(c.color) }}
          aria-pressed=${isOn} onClick=${() => toggle(id)}>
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
