// ============================================================================
// Midnatsfinalens indsats: stort beløb, skyder 0 … max, genveje, "Lås indsatsen".
// ============================================================================

import { html, useState, useEffect, useRef } from '../../vendor/preact-htm.js';
import { Button, TimeBar, CategoryBadge, Stamp } from '../../ui/kit.js';
import { cx, clamp } from '../../lib/util.js';
import { num } from '../../lib/format.js';
import { line, WAGER_LOCKED } from '../lines.js';

const AUTO_SEND_BEFORE = 1600; // send en rørt, ulåst kladde så længe før tiden går

export function WagerScreen({ state, me, local, actions, solo }) {
  const w = state.wager;
  const max = Math.max(0, Math.round((w.max && w.max[me.pid]) || 500));
  const sent = local.sent && local.sent.wager;
  const sentAmount = sent && sent.step === w.step ? sent.amount : null;
  const [amount, setAmount] = useState(sentAmount !== null ? sentAmount : 0);
  const [locked, setLocked] = useState(sentAmount !== null);
  const touched = useRef(false);
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  const amountRef = useRef(amount);
  amountRef.current = amount;

  useEffect(() => {
    if (sentAmount !== null && !locked) {
      setAmount(sentAmount);
      setLocked(true);
    }
  }, [sentAmount]);

  // Rørt men ikke låst, når tiden er ved at gå: send kladden, så den ikke går tabt.
  useEffect(() => {
    if (!state.until || solo) return undefined;
    const left = state.until - local.now() - AUTO_SEND_BEFORE;
    const id = setTimeout(() => {
      if (!lockedRef.current && touched.current) {
        setLocked(true);
        actions.wager(amountRef.current, w.step);
      }
    }, Math.max(0, left));
    return () => clearTimeout(id);
  }, [state.until, w.step]);

  const set = (v) => {
    if (locked) return;
    touched.current = true;
    setAmount(clamp(Math.round(v), 0, max));
  };
  const lock = () => {
    if (locked) return;
    setLocked(true);
    actions.wager(amount, w.step);
  };
  const step = max > 2000 ? 50 : max > 600 ? 10 : 5;
  const pct = max ? (amount / max) * 100 : 0;
  const label = amount === 0 ? 'Ingenting' : amount === max ? 'Alt ind!' : amount * 2 === max || Math.abs(amount - max / 2) < step ? 'Halvdelen' : '';

  return html`<section class=${cx('ph-scene ph-wager', locked && 'is-locked')}>
    ${state.until ? html`<${TimeBar} startsAt=${state.at} endsAt=${state.until} now=${local.now} class="ph-bar" />` : null}
    <div class="ph-wager-head">
      <h1 class="ph-wager-title">Midnatsfinalen</h1>
      <p class="ph-wager-cat">Sidste spørgsmål: <${CategoryBadge} cat=${w.cat} size="sm" /></p>
      <p class="ph-wager-rule">Rigtigt: du vinder indsatsen. Forkert: den ryger.</p>
    </div>
    <div class="ph-wager-amount" aria-live="polite">
      <span class="ph-wager-num">${num(amount)}</span>
      <span class="ph-wager-unit">point${label ? html` · <b>${label}</b>` : null}</span>
    </div>
    ${locked
      ? html`<div class="ph-wager-done">
          <${Stamp} tone="gold" size="lg" tilt=${-6}>Låst<//>
          <p class="ph-wager-done-text"><b>Indsatsen er låst.</b> ${line(WAGER_LOCKED, state.seed + ':w' + me.pid).replace(/^Indsatsen er låst\. /, '')}</p>
        </div>`
      : html`<div class="ph-wager-ctl">
          <div class="ph-range" style=${{ '--pct': pct + '%' }}>
            <input type="range" min="0" max=${max} step=${step} value=${amount} aria-label="Indsats"
              onInput=${(e) => set(Number(e.currentTarget.value))} />
            <div class="ph-range-scale" aria-hidden="true"><span>0</span><span>${num(max)}</span></div>
          </div>
          <div class="ph-wager-quick">
            <button type="button" class=${cx('ph-chipbtn', amount === 0 && 'is-on')} onClick=${() => set(0)}>Ingenting</button>
            <button type="button" class=${cx('ph-chipbtn', amount === Math.round(max / 2) && 'is-on')} onClick=${() => set(max / 2)}>Halvdelen</button>
            <button type="button" class=${cx('ph-chipbtn', amount === max && 'is-on')} onClick=${() => set(max)}>Alt ind</button>
          </div>
          <${Button} variant="gold" size="lg" block icon="🔒" onClick=${lock}>Lås indsatsen<//>
        </div>`}
    <p class="ph-foot-line">Du kan satse op til ${num(max)} point.</p>
  </section>`;
}
