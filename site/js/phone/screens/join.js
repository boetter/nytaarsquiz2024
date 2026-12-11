// ============================================================================
// "Kom ind": rumkode (fire felter), navn og avatar → "Jeg er med!".
// Ren visning: onSubmit({ code, name, avatar }) — drivlaget laver netværket.
// ============================================================================

import { html, useState, useEffect, useRef } from '../../vendor/preact-htm.js';
import { Button, ConfettiBits } from '../../ui/kit.js';
import { cx } from '../../lib/util.js';
import { AVATARS, NAME_MAX } from '../../game/protocol.js';

export const CODE_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';

/** Rens et bud på en rumkode: versaler, kun gyldige bogstaver, højst 4. */
export function cleanCode(raw) {
  const up = String(raw || '').toUpperCase();
  let out = '';
  for (let i = 0; i < up.length && out.length < 4; i += 1) {
    const ch = up.charAt(i);
    if (CODE_LETTERS.indexOf(ch) !== -1) out += ch;
  }
  return out;
}

/** Klip et navn til NAME_MAX tegn (emoji tæller som ét). */
export function clipName(raw) {
  return Array.from(String(raw || '').replace(/\s+/g, ' ').replace(/^\s/, '')).slice(0, NAME_MAX).join('');
}

/**
 * Hold roden inden for det synlige område, når tastaturet er oppe (iOS skubber ellers
 * hele siden op og knappen ud af syne). Returnerer { h, top, kb } i px.
 */
function useVisualViewport() {
  const [vv, setVv] = useState(null);
  useEffect(() => {
    const v = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!v) return undefined;
    let raf = 0;
    const on = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const full = window.innerHeight;
        const kb = full - v.height > 120;
        setVv(kb ? { h: Math.round(v.height), top: Math.round(v.offsetTop), kb } : null);
        if (kb) window.scrollTo(0, 0);
      });
    };
    v.addEventListener('resize', on);
    v.addEventListener('scroll', on);
    on();
    return () => {
      cancelAnimationFrame(raf);
      v.removeEventListener('resize', on);
      v.removeEventListener('scroll', on);
    };
  }, []);
  return vv;
}

/**
 * @param {{ code?: string, name?: string, avatar?: string, busy?: boolean, error?: string|null,
 *           onSubmit: (o:{code:string,name:string,avatar:string}) => void, onEdit?: () => void }} p
 */
export function JoinScreen({ code: code0 = '', name: name0 = '', avatar: avatar0 = '', busy, error, onSubmit, onEdit }) {
  const [code, setCode] = useState(cleanCode(code0));
  const [name, setName] = useState(clipName(name0));
  const [avatar, setAvatar] = useState(avatar0 && AVATARS.indexOf(avatar0) !== -1 ? avatar0 : '');
  const [codeFocus, setCodeFocus] = useState(false);
  const [hint, setHint] = useState('');
  const codeRef = useRef(null);
  const nameRef = useRef(null);
  const vv = useVisualViewport();

  useEffect(() => {
    // Auto-fokus: koden, hvis den mangler, ellers navnet, hvis det mangler. (Ingen fokus, hvis alt er udfyldt.)
    const id = setTimeout(() => {
      if (cleanCode(code0).length < 4 && codeRef.current) codeRef.current.focus();
      else if (!clipName(name0).trim() && nameRef.current) nameRef.current.focus();
    }, 250);
    return () => clearTimeout(id);
  }, []);

  const edited = () => {
    setHint('');
    if (onEdit) onEdit();
  };

  const onCode = (e) => {
    const raw = e.currentTarget.value;
    const next = cleanCode(raw);
    if (e.currentTarget.value !== next) e.currentTarget.value = next;
    const droppedVowel = /[AEIOUYÆØÅ]/i.test(raw) && next.length < 4;
    setCode(next);
    edited();
    if (droppedVowel) setHint('Rumkoden har ingen vokaler – kun bogstaverne fra skærmen.');
    if (next.length === 4 && code.length < 4 && !name.trim() && nameRef.current) nameRef.current.focus();
    else if (next.length === 4 && code.length < 4 && codeRef.current) codeRef.current.blur();
  };

  const ready = code.length === 4 && name.trim().length > 0 && !!avatar;
  const missing = code.length < 4 ? 'Mangler rumkoden' : !name.trim() ? 'Skriv dit navn' : !avatar ? 'Vælg en avatar' : '';

  const submit = (e) => {
    if (e) e.preventDefault();
    if (busy) return;
    if (!ready) {
      setHint(missing === 'Mangler rumkoden' ? 'Rumkoden står på storskærmen – fire bogstaver.' : missing === 'Skriv dit navn' ? 'Hvad skal vi kalde dig?' : 'Vælg en avatar – den er dit ansigt på skærmen.');
      if (code.length < 4 && codeRef.current) codeRef.current.focus();
      else if (!name.trim() && nameRef.current) nameRef.current.focus();
      return;
    }
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    onSubmit({ code, name: name.trim(), avatar });
  };

  const style = vv ? { height: vv.h + 'px', top: vv.top + 'px' } : null;
  const caret = codeFocus ? Math.min(code.length, 3) : -1;

  return html`<form class=${cx('ph-join', vv && vv.kb && 'is-kb')} style=${style} onSubmit=${submit} novalidate autocomplete="off">
    <${ConfettiBits} seed="join" count=${10} zone="corners" />
    <div class="ph-join-head">
      <h1 class="ph-join-title k-logo"><span>Nytårsquiz</span> <span class="k-year">2026</span></h1>
      <p class="ph-join-sub">Find mobilen frem – du er med om lidt.</p>
    </div>

    <div class="ph-join-body">
      <label class="ph-field">
        <span class="ph-label">Rumkode <small>står på storskærmen</small></span>
        <span class=${cx('ph-code', codeFocus && 'is-focus', code.length === 4 && 'is-full')}>
          ${[0, 1, 2, 3].map((i) => html`<span key=${i} class=${cx('ph-code-box', i === caret && 'is-caret', code.charAt(i) && 'is-set')}>${code.charAt(i)}</span>`)}
          <input ref=${codeRef} class="ph-code-input" type="text" inputmode="text" autocapitalize="characters" autocomplete="off"
            autocorrect="off" spellcheck="false" enterkeyhint="next" maxlength="12" aria-label="Rumkode (fire bogstaver)"
            value=${code} onInput=${onCode} onFocus=${() => setCodeFocus(true)} onBlur=${() => setCodeFocus(false)}
            onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); if (nameRef.current) nameRef.current.focus(); } }} />
        </span>
      </label>

      <label class="ph-field">
        <span class="ph-label">Dit navn</span>
        <input ref=${nameRef} class="ph-input" type="text" autocomplete="nickname" autocapitalize="words" enterkeyhint="done"
          spellcheck="false" maxlength=${NAME_MAX * 2} placeholder="Fx Bedste" value=${name}
          onInput=${(e) => { const v = clipName(e.currentTarget.value); if (v !== e.currentTarget.value) e.currentTarget.value = v; setName(v); edited(); }}
          onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} />
      </label>

      <div class="ph-field ph-field--grow">
        <span class="ph-label" id="ph-av-label">Vælg din avatar</span>
        <div class="ph-avatars" role="radiogroup" aria-labelledby="ph-av-label">
          ${AVATARS.map((a, i) => html`<button key=${a} type="button" role="radio" aria-checked=${avatar === a}
              class=${cx('ph-av', avatar === a && 'is-on')} style=${{ '--i': i }}
              onClick=${() => { setAvatar(a); edited(); }}>${a}</button>`)}
        </div>
      </div>
    </div>

    <div class="ph-join-foot">
      ${error || hint ? html`<p class=${cx('ph-join-msg', error && 'is-error')} role="alert">${error || hint}</p>` : null}
      <${Button} type="submit" variant="gold" size="lg" block icon=${busy ? '⏳' : avatar || '🥂'} disabled=${busy}
        class=${cx('ph-join-go', !ready && 'is-dim')}>${busy ? 'Et øjeblik …' : 'Jeg er med!'}<//>
    </div>
  </form>`;
}
