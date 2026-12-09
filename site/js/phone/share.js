// Del et resultat: navigator.share, ellers kopiér teksten (med en gammeldags reserve).

/** @returns {Promise<'shared'|'copied'|'cancelled'|'failed'>} */
export function shareText(text, url) {
  const full = url ? text + ' ' + url : text;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      return navigator.share({ title: 'Nytårsquiz 2026', text, url: url || undefined }).then(
        () => 'shared',
        (e) => (e && e.name === 'AbortError' ? 'cancelled' : copy(full)),
      );
    }
  } catch (e) {
    /* falder tilbage til kopiering */
  }
  return copy(full);
}

function copy(text) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(text).then(() => 'copied', () => legacyCopy(text));
    }
  } catch (e) {
    /* videre */
  }
  return Promise.resolve(legacyCopy(text));
}

function legacyCopy(text) {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px;';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand && document.execCommand('copy');
    document.body.removeChild(ta);
    return ok ? 'copied' : 'failed';
  } catch (e) {
    return 'failed';
  }
}

/** Adressen til solo-udgaven ved siden af den nuværende side. */
export function soloUrl() {
  try {
    return new URL('solo', location.href).href.replace(/\/solo$/, '/solo');
  } catch (e) {
    return '/solo';
  }
}
