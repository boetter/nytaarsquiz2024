// Rumkoden: 4 bogstaver fra BCDFGHJKLMNPQRSTVWXZ (ingen vokaler → ingen ord). Ren logik.

export const CODE_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';
export const CODE_LENGTH = 4;

/**
 * Rens et indtastet bud: store bogstaver, kun gyldige tegn, højst 4.
 * @param {string} raw
 * @returns {{ code: string, dropped: boolean }}  dropped = der blev smidt tegn væk (andet end mellemrum)
 */
export function cleanCode(raw) {
  const up = String(raw || '').toUpperCase();
  let code = '';
  let dropped = false;
  for (let i = 0; i < up.length; i += 1) {
    const ch = up.charAt(i);
    if (CODE_LETTERS.indexOf(ch) !== -1) {
      if (code.length < CODE_LENGTH) code += ch;
    } else if (!/\s|-/.test(ch)) {
      dropped = true;
    }
  }
  return { code, dropped };
}

/** Adressen, "Jeg er med" sender til: /spil?k=KODE, eller bare /spil uden kode. */
export function joinUrl(code) {
  return code ? '/spil?k=' + encodeURIComponent(code) : '/spil';
}
