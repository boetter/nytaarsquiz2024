// Uret mod midnat på forsiden. Ren logik (ingen DOM), så den kan afprøves i Node.
// Alt regnes i brugerens lokale tid.

const DAY = 24 * 60 * 60 * 1000;

/**
 * Teksten til uret.
 *  - 1/1:        "Godt nytår!"
 *  - 31/12:      "X t Y min til midnat" (under en time: "Y min til midnat"; sidste minut: "Under et minut til midnat!")
 *  - ellers:     "X dage til nytår" / "1 dag til nytår"
 * @param {Date} now
 * @returns {{ text: string, mode: 'newyear'|'eve'|'days' }}
 */
export function midnightText(now) {
  const m = now.getMonth();
  const d = now.getDate();
  if (m === 0 && d === 1) return { text: 'Godt nytår!', mode: 'newyear' };
  if (m === 11 && d === 31) {
    const midnight = new Date(now.getFullYear() + 1, 0, 1);
    const mins = Math.floor((midnight - now) / 60000);
    if (mins < 1) return { text: 'Under et minut til midnat!', mode: 'eve' };
    const h = Math.floor(mins / 60);
    const min = mins % 60;
    return { text: (h ? `${h} t ${min} min` : `${min} min`) + ' til midnat', mode: 'eve' };
  }
  // Hele kalenderdage fra i dag til 1. januar (Math.round tager højde for sommertid).
  const today = new Date(now.getFullYear(), m, d);
  const newYear = new Date(now.getFullYear() + 1, 0, 1);
  const days = Math.round((newYear - today) / DAY);
  return { text: days === 1 ? '1 dag til nytår' : `${days} dage til nytår`, mode: 'days' };
}

/** Visernes vinkler i grader (0 = kl. 12) for et lokalt klokkeslæt. */
export function handAngles(now) {
  const min = now.getMinutes() + now.getSeconds() / 60;
  const hour = (now.getHours() % 12) + min / 60;
  return { hour: hour * 30, minute: min * 6 };
}
