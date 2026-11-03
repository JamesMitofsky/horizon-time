/**
 * The day a locale's weeks start on, as `Date#getDay` counts (0 = Sunday),
 * for every calendar grid on the site to start its rows on the same day.
 * `Intl.Locale#getWeekInfo` isn't in every engine yet (older engines exposed
 * it as a `weekInfo` getter), so this falls back to Sunday.
 */
export function firstDayOfWeek(locale: string): number {
  try {
    const l = new Intl.Locale(locale) as unknown as {
      getWeekInfo?: () => { firstDay: number };
      weekInfo?: { firstDay: number };
    };
    // `firstDay` counts ISO-style, 1 = Monday through 7 = Sunday.
    return ((l.getWeekInfo?.() ?? l.weekInfo)?.firstDay ?? 7) % 7;
  } catch {
    return 0;
  }
}
