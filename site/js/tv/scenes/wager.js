// MIDNATSFINALENS INDSATS — hovedperson: midnatsuret. Spillerne får et segl, når de har satset.
import { html, useMemo } from '../../vendor/preact-htm.js';
import { CategoryBadge, PlayerRow, ConfettiBits } from '../../ui/kit.js';
import { cx, clamp } from '../../lib/util.js';
import { toast } from '../../game/lines.js';
import { useSince, useOnStep, MidnightDial, ToastLine } from '../ui.js';

export function WagerScene({ st, view, tv }) {
  const el = useSince(tv.now, st.at, 150);
  const total = st.until ? st.until - st.at : 20000;
  const f = clamp(el / total, 0, 1);
  const cat = (st.wager && st.wager.cat) || (st.round && st.round.cat);
  const n = st.players.length;
  const wagered = (view && view.wagered) || [];
  // Lav, vedvarende tromme: ét slag hvert 2,5 s.
  const beat = Math.floor(el / 2500);
  useOnStep(beat, () => tv.sfx('drum', { volume: 0.35, pitch: 0.8 }));
  const line = useMemo(() => toast('wager', { state: st, view, seed: st.seed }), [st.step]);
  const secs = st.until ? Math.max(0, Math.ceil((st.until - tv.now()) / 1000)) : null;

  return html`<div class="tv-wager">
    <div class="tv-wager-dark" aria-hidden="true"></div>
    <${ConfettiBits} seed="wager" count=${10} zone="corners" scale=${1.4} />
    <div class="tv-wager-main">
      <div class="tv-wager-dialwrap">
        <${MidnightDial} f=${f} class="tv-wager-dial" />
        ${secs !== null ? html`<span class=${cx('tv-wager-secs', secs <= 5 && 'is-warn')}>${secs}</span>` : null}
      </div>
      <div class="tv-wager-text">
        <span class="tv-kicker tv-kicker--gold">Klokken er næsten tolv</span>
        <h1 class="tv-wager-title">Midnats&shy;finalen</h1>
        <div class="tv-wager-cat">
          <span class="tv-wager-cat-label">Finalespørgsmålet handler om</span>
          <${CategoryBadge} cat=${cat} size="lg" />
        </div>
        <p class="tv-wager-rules">Sats op til alle dine point. <b>Rigtigt:</b> du vinder indsatsen. <b>Forkert:</b> den ryger.</p>
        <${ToastLine} text=${line} />
      </div>
    </div>
    <footer class="tv-wager-foot">
      <span class="tv-vote-count"><b>${wagered.length}</b> af ${n} har satset</span>
      <${PlayerRow} players=${st.players} answered=${wagered} size=${n > 12 ? 'avatar' : 'sm'} />
    </footer>
  </div>`;
}
