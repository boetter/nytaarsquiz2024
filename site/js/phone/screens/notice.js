// En venlig besked midt på skærmen (venter, rummet er væk, du er fjernet …).
import { html } from '../../vendor/preact-htm.js';
import { Button } from '../../ui/kit.js';

/**
 * @param {{ icon?: string, title: string, text?: string, action?: string, onAction?: Function,
 *           action2?: string, onAction2?: Function, busy?: boolean }} p
 */
export function Notice({ icon = '🕛', title, text, action, onAction, action2, onAction2, busy }) {
  return html`<section class="ph-scene ph-notice">
    <div class=${'ph-notice-disc' + (busy ? ' is-busy' : '')} aria-hidden="true">${icon}</div>
    <h1 class="ph-title">${title}</h1>
    ${text ? html`<p class="ph-sub">${text}</p>` : null}
    ${action || action2
      ? html`<div class="ph-notice-actions">
          ${action ? html`<${Button} variant="gold" size="lg" block onClick=${onAction}>${action}<//>` : null}
          ${action2 ? html`<${Button} variant="ghost" size="md" block onClick=${onAction2}>${action2}<//>` : null}
        </div>`
      : null}
  </section>`;
}
