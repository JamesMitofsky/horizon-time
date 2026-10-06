// Lifted from the coffee tracker
// (packages/domain/src/data/local-cafes/hours.ts), verbatim except for
// `formatHoursLines` and `describeWifi`, which belong to the guide's list view
// — no list came over, so they would have been unreachable code.
//
// `openBucket` and `CLOSING_SOON_MIN` were dropped for the same reason when
// this file arrived with only the popup, and are back: the map's pin rings are
// exactly that bucket, drawn as a colour.

export const DAY_KEYS = [
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
  "Sun",
] as const;
export type DayKey = (typeof DAY_KEYS)[number];

/**
 * Source-of-truth hours format on each cafe entry. One value per day.
 *
 *   "7:30am-3:00pm"  — open window for that day
 *   null             — closed that day
 *
 * Single window per day keeps the source readable. If a future spot needs a
 * split shift, extend this to allow `string[]` here.
 */
export type DailyHours = string | null;
export type CafeHours = Record<DayKey, DailyHours>;

/** A single open window, in minutes from local midnight. */
export type Interval = { open: number; close: number };

function parseClockTime(s: string): number {
  const m = s.trim().match(/^(\d{1,2}):(\d{2})\s*(am|pm)$/i);
  if (!m) throw new Error(`Bad clock time: ${s}`);
  let h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  const mer = m[3].toLowerCase();
  if (mer === "pm" && h !== 12) h += 12;
  if (mer === "am" && h === 12) h = 0;
  return h * 60 + min;
}

/** Convert one day's `"7:30am-3:00pm"` string into a numeric interval. */
export function parseDailyHours(daily: DailyHours): Interval | null {
  if (!daily) return null;
  const m = daily.match(
    /^(\d{1,2}:\d{2}\s*(?:am|pm))\s*-\s*(\d{1,2}:\d{2}\s*(?:am|pm))$/i,
  );
  if (!m) throw new Error(`Bad daily hours: ${daily}`);
  return { open: parseClockTime(m[1]), close: parseClockTime(m[2]) };
}

export function intervalForDay(hours: CafeHours, day: DayKey): Interval | null {
  return parseDailyHours(hours[day]);
}

/** Format minutes-from-midnight as e.g. "7am" or "1:30pm". */
export function formatMinutes(min: number): string {
  const h24 = Math.floor(min / 60);
  const m = min % 60;
  const mer = h24 >= 12 ? "pm" : "am";
  let h = h24 % 12;
  if (h === 0) h = 12;
  return m === 0 ? `${h}${mer}` : `${h}:${m.toString().padStart(2, "0")}${mer}`;
}

export type HoursGroup = { rangeLabel: string; interval: Interval | null };

/** Collapse runs of consecutive days with identical hours into grouped intervals. */
export function groupHoursByRun(hours: CafeHours): HoursGroup[] {
  const groups: HoursGroup[] = [];
  let i = 0;
  while (i < DAY_KEYS.length) {
    const val = hours[DAY_KEYS[i]];
    let j = i;
    while (j + 1 < DAY_KEYS.length && hours[DAY_KEYS[j + 1]] === val) j++;
    const rangeLabel = i === j ? DAY_KEYS[i] : `${DAY_KEYS[i]}-${DAY_KEYS[j]}`;
    groups.push({ rangeLabel, interval: parseDailyHours(val) });
    i = j + 1;
  }
  return groups;
}

/** Min open + max close across week, in minutes. Returns null if all days closed. */
export function weekDomain(
  hours: CafeHours,
): { open: number; close: number } | null {
  let min = Infinity;
  let max = -Infinity;
  for (const d of DAY_KEYS) {
    const iv = parseDailyHours(hours[d]);
    if (!iv) continue;
    if (iv.open < min) min = iv.open;
    if (iv.close > max) max = iv.close;
  }
  if (!isFinite(min) || !isFinite(max)) return null;
  return { open: min, close: max };
}

/**
 * Wifi availability for a cafe. The field is required on every cafe, and every
 * state is annotated explicitly — including "we don't know", which is the
 * default a new entry starts at rather than an absent field.
 *
 *   { kind: "unknown" }                       — status not researched; nothing is rendered
 *   { kind: "full" }                          — wifi during all open hours
 *   { kind: "never" }                         — no wifi at all
 *   { kind: "untilBeforeClose", minutesBefore } — wifi until N min before close, each open day
 *   { kind: "schedule", hours }               — explicit per-day wifi windows
 */
export type WifiPolicy =
  | { kind: "unknown" }
  | { kind: "full" }
  | { kind: "never" }
  | { kind: "untilBeforeClose"; minutesBefore: number }
  | { kind: "schedule"; hours: CafeHours };

/**
 * Format minutes-from-midnight as a parse-valid clock string, e.g. "7:00am".
 * Unlike `formatMinutes` (which drops ":00" for axis labels), this always
 * includes minutes so the result round-trips through `parseDailyHours`.
 */
export function formatClock(min: number): string {
  const h24 = Math.floor(min / 60);
  const m = min % 60;
  const mer = h24 >= 12 ? "pm" : "am";
  let h = h24 % 12;
  if (h === 0) h = 12;
  return `${h}:${m.toString().padStart(2, "0")}${mer}`;
}

/**
 * Resolve a wifi policy into the same `CafeHours` window shape as open hours,
 * so every existing hours utility (parseDailyHours, isOpenAt) applies
 * unchanged. Returns null when wifi is unknown or the cafe has no wifi at all —
 * callers wanting to distinguish the two inspect `wifi.kind`.
 */
export function resolveWifiHours(
  hours: CafeHours,
  wifi: WifiPolicy,
): CafeHours | null {
  if (wifi.kind === "unknown") return null; // status not researched: nothing to render
  if (wifi.kind === "never") return null;
  if (wifi.kind === "full") return hours;
  if (wifi.kind === "schedule") return wifi.hours;
  // untilBeforeClose: trim each open day's close by minutesBefore, dropping any
  // day whose window collapses to nothing.
  const out = {} as CafeHours;
  for (const d of DAY_KEYS) {
    const iv = parseDailyHours(hours[d]);
    if (!iv) {
      out[d] = null;
      continue;
    }
    const close = iv.close - wifi.minutesBefore;
    out[d] =
      close <= iv.open ? null : `${formatClock(iv.open)}-${formatClock(close)}`;
  }
  return out;
}

/** Current weekday + minutes-from-midnight in the given IANA timezone. */
export function nowInZone(
  timeZone: string,
  now: Date = new Date(),
): { day: DayKey; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);

  const weekday = parts.find((p) => p.type === "weekday")?.value ?? "Mon";
  const hour = parseInt(parts.find((p) => p.type === "hour")?.value ?? "0", 10);
  const minute = parseInt(
    parts.find((p) => p.type === "minute")?.value ?? "0",
    10,
  );

  const day = (DAY_KEYS as readonly string[]).includes(weekday)
    ? (weekday as DayKey)
    : "Mon";

  return { day, minutes: hour * 60 + minute };
}

export function isOpenAt(interval: Interval | null, minutes: number): boolean {
  if (!interval) return false;
  return minutes >= interval.open && minutes < interval.close;
}

/** How long before closing a cafe counts as closing soon, in minutes. */
export const CLOSING_SOON_MIN = 120;

export type OpenBucket = "closing-soon" | "plenty" | "closed";

/**
 * Classify a cafe's open state at `minutes` into the three urgency buckets.
 * `closed` covers both pre-open and past-close. Uses `< close` (a cafe on the
 * closing minute counts as closed), matching the grouped-hours list.
 */
export function openBucket(
  interval: Interval | null,
  minutes: number,
): OpenBucket {
  if (!interval || minutes < interval.open || minutes >= interval.close)
    return "closed";
  return interval.close - minutes < CLOSING_SOON_MIN
    ? "closing-soon"
    : "plenty";
}
