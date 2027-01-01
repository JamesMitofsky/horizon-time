/**
 * What the artwork shows, worked out the way the apps work it out: readings
 * from `@horizon-time/core`, the timeline's phases and gutter as
 * HorizonTimeKit draws them (`Daylight.swift`, `HorizonTime.swift`'s hour
 * marks, `DayTimeline.swift`'s gutter), so every number on every frame is the
 * one the app would show at that moment, in that place.
 */
import {
  horizonFlipside,
  horizonTime,
  sunCycleOn,
  CROSSING_ALTITUDE,
  type CalendarDate,
  type HorizonCoordinates,
  type HorizonLabel,
  type SunCycle,
} from "@horizon-time/core";
import { getTimes } from "suncalc";

/** Lyon, the place every preview in the apps is drawn at
    (`HorizonProvider.samplePlace`). */
export const PLACE: HorizonCoordinates = { latitude: 45.76, longitude: 4.84 };
export const PLACE_NAME = "Lyon";
export const TIME_ZONE = "Europe/Paris";

/** The day the gallery walks through: a week after the September equinox,
    when day and night are near enough equal that both halves of the cycle
    get their share of the frames. */
export const DATE: CalendarDate = { year: 2026, month: 9, day: 30 };

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;

const clockFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** A clock time where the place is, `07:52`. */
export const clock = (date: Date) => clockFormat.format(date);

const partsFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});

/** The date where the place is, in parts. */
export function dateParts(date: Date) {
  const parts = Object.fromEntries(
    partsFormat.formatToParts(date).map((p) => [p.type, p.value]),
  );
  return {
    weekday: parts.weekday as string,
    day: Number(parts.day),
    month: parts.month as string,
    year: Number(parts.year),
  };
}

export interface Reading {
  display: string;
  label: HorizonLabel;
  text: string;
}

/** The reading at `at`, and its flipside. */
export function readingsAt(at: Date, place = PLACE) {
  const reading = horizonTime(at, place);
  const flip = horizonFlipside(at, place);
  if (!reading || !flip) throw new Error(`No reading at ${at.toISOString()}`);
  const pick = (r: typeof reading): Reading => ({
    display: r.display,
    label: r.label,
    text: `${r.display} ${r.label}`,
  });
  return { reading: pick(reading), flipside: pick(flip) };
}

export const ABBREVIATION: Record<HorizonLabel, string> = {
  pastrise: "PR",
  tilset: "TS",
  pastset: "PS",
  tilrise: "TR",
};

export function cycleOn(date: CalendarDate, place = PLACE): SunCycle {
  const cycle = sunCycleOn(date, place);
  if (!cycle) throw new Error("No sun cycle");
  return cycle;
}

export const addDays = (date: CalendarDate, days: number): CalendarDate => {
  const d = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
};

export const midday = (c: SunCycle) =>
  new Date((c.sunrise.getTime() + c.sunset.getTime()) / 2);
export const midnight = (c: SunCycle) =>
  new Date((c.sunset.getTime() + c.nextSunrise.getTime()) / 2);

/** Where the sun is in its daytime or nighttime, as `SunPhase` has it. */
export function sunPhase(at: Date, place = PLACE) {
  const t = at.getTime();
  for (const offset of [-1, 0]) {
    const c = cycleOn(addDays(solarDate(at), offset), place);
    if (c.sunrise.getTime() <= t && t < c.sunset.getTime())
      return {
        isDaytime: true,
        progress: (t - +c.sunrise) / (+c.sunset - +c.sunrise),
        cycle: c,
      };
    if (c.sunset.getTime() <= t && t < c.nextSunrise.getTime())
      return {
        isDaytime: false,
        progress: (t - +c.sunset) / (+c.nextSunrise - +c.sunset),
        cycle: c,
      };
  }
  const c = cycleOn(addDays(solarDate(at), 1), place);
  return {
    isDaytime: true,
    progress: (t - +c.sunrise) / (+c.sunset - +c.sunrise),
    cycle: c,
  };
}

function solarDate(at: Date): CalendarDate {
  const d = new Date(at.getTime() + (PLACE.longitude / 15) * HOUR);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

/* ── The timeline ───────────────────────────────────────────────────────── */

export type Phase = "day" | "goldenHour" | "twilight" | "night";

export interface Zone {
  phase: Phase;
  start: number;
  end: number;
}

const FLOORS: [Phase, number, string, string][] = [
  ["day", 6, "goldenHourEnd", "goldenHour"],
  ["goldenHour", CROSSING_ALTITUDE, "horizonSunrise", "horizonSunset"],
  ["twilight", -12, "nauticalDawn", "nauticalDusk"],
];

/** `Daylight.zones`: the interval cut at every floor's crossing, each piece
    named by the phase at its middle. */
export function zones(start: number, end: number, place = PLACE): Zone[] {
  const cuts = new Set<number>();
  for (
    let day = start - 86_400_000;
    day <= end + 86_400_000;
    day += 86_400_000
  ) {
    const times = getTimes(
      new Date(day),
      place.latitude,
      place.longitude,
    ) as unknown as Record<string, Date>;
    for (const [, , rise, set] of FLOORS)
      for (const cut of [times[rise], times[set]])
        if (cut instanceof Date && !isNaN(+cut) && start < +cut && +cut < end)
          cuts.add(+cut);
  }
  const edges = [start, ...[...cuts].sort((a, b) => a - b), end];
  const result: Zone[] = [];
  for (let i = 0; i + 1 < edges.length; i++) {
    const phase = phaseAt((edges[i] + edges[i + 1]) / 2, place);
    const last = result.at(-1);
    if (last && last.phase === phase) last.end = edges[i + 1];
    else result.push({ phase, start: edges[i], end: edges[i + 1] });
  }
  return result;
}

/** The phase at an instant: the first floor the sun is above, found as
    lying between that floor's rise and set on one of the solar days around
    it. */
function phaseAt(t: number, place: HorizonCoordinates): Phase {
  for (const [phase, , rise, set] of FLOORS)
    for (const shift of [-86_400_000, 0, 86_400_000]) {
      const times = getTimes(
        new Date(t + shift),
        place.latitude,
        place.longitude,
      ) as unknown as Record<string, Date>;
      if (+times[rise] < t && t < +times[set]) return phase;
    }
  return "night";
}

export interface GutterLine {
  instant: number;
  primary: string;
  label?: HorizonLabel;
  secondary: string;
  crossing?: "sunrise" | "sunset";
}

/** `SunCycle.hourMarks`: whole hours counted up from each crossing to the
    phase's midpoint, and down to the next one from there. */
function hourMarks(c: SunCycle): GutterLine[] {
  const marks = (
    start: number,
    end: number,
    up: HorizonLabel,
    down: HorizonLabel,
  ): GutterLine[] => {
    const half = (end - start) / 2;
    const result: GutterLine[] = [];
    for (let h = 1; h * HOUR <= half; h++)
      result.push(line(start + h * HOUR, `${h}:00`, up));
    const countdown: GutterLine[] = [];
    for (let h = 1; h * HOUR < half; h++)
      countdown.push(line(end - h * HOUR, `${h}:00`, down));
    return [...result, ...countdown.reverse()];
  };
  const line = (
    instant: number,
    primary: string,
    label: HorizonLabel,
  ): GutterLine => ({
    instant,
    primary,
    label,
    secondary: clock(new Date(instant)),
  });
  return [
    ...marks(+c.sunrise, +c.sunset, "pastrise", "tilset"),
    ...marks(+c.sunset, +c.nextSunrise, "pastset", "tilrise"),
  ];
}

/** Every gutter line between `start` and `end`, crossings among them. */
export function gutterLines(
  date: CalendarDate,
  start: number,
  end: number,
): GutterLine[] {
  const cycles = [-1, 0, 1].map((d) => cycleOn(addDays(date, d)));
  const crossing = (instant: Date, kind: "sunrise" | "sunset"): GutterLine => ({
    instant: +instant,
    primary: kind === "sunrise" ? "Sunrise" : "Sunset",
    secondary: clock(instant),
    crossing: kind,
  });
  const crossings = cycles.flatMap((c) => [
    crossing(c.sunrise, "sunrise"),
    crossing(c.sunset, "sunset"),
  ]);
  crossings.push(crossing(cycles[2].nextSunrise, "sunrise"));
  return [...crossings, ...cycles.flatMap(hourMarks)]
    .filter((l) => start <= l.instant && l.instant <= end)
    .sort((a, b) => a.instant - b.instant);
}

/** `DayTimeline.shownLines`: an hour mark too close to its neighbour gives
    way, a crossing never does. */
export function shownLines(
  lines: GutterLine[],
  y: (t: number) => number,
  spacing = 34,
) {
  const kept: GutterLine[] = [];
  for (const line of lines) {
    const last = kept.at(-1);
    if (!line.crossing && last && y(line.instant) - y(last.instant) < spacing)
      continue;
    if (
      line.crossing &&
      last &&
      !last.crossing &&
      y(line.instant) - y(last.instant) < spacing
    )
      kept.pop();
    kept.push(line);
  }
  return kept.filter((line, i) => {
    if (line.crossing || i + 1 >= kept.length) return true;
    const next = kept[i + 1];
    return !(next.crossing && y(next.instant) - y(line.instant) < spacing);
  });
}

/* ── A calendar to show ─────────────────────────────────────────────────── */

/** iOS's calendar colours, as EventKit hands them over. */
export const CALENDAR = {
  home: "#34C759",
  work: "#007AFF",
  family: "#FF9500",
  friends: "#AF52DE",
  outdoors: "#FF2D55",
} as const;

export interface CalendarEvent {
  title: string;
  start: number;
  end: number;
  color: string;
}

/** A clock time on `date` where the place is, as an instant. Paris keeps
    GMT+2 through to late October, which every date here falls in. */
export const at = (date: CalendarDate, hh: number, mm: number) =>
  Date.UTC(date.year, date.month - 1, date.day, hh - 2, mm);

/** A plausible week for someone in Lyon who plans around the light. Each
    day's events are placed against that day's sun, so the ones that are
    about the light sit in it. */
export function eventsOn(date: CalendarDate, weekday: number): CalendarEvent[] {
  const c = cycleOn(date);
  const rise = +c.sunrise;
  const set = +c.sunset;
  const round5 = (t: number) => Math.round(t / (5 * MINUTE)) * 5 * MINUTE;
  const e = (
    title: string,
    start: number,
    minutes: number,
    color: string,
  ): CalendarEvent => ({
    title,
    start,
    end: start + minutes * MINUTE,
    color,
  });
  const week: CalendarEvent[][] = [
    // Monday
    [
      e(
        "Run along the Saône",
        round5(rise + 10 * MINUTE),
        50,
        CALENDAR.outdoors,
      ),
      e("Studio stand-up", at(date, 9, 30), 30, CALENDAR.work),
      e("Type review", at(date, 11, 0), 90, CALENDAR.work),
      e("Climb", at(date, 18, 30), 90, CALENDAR.friends),
    ],
    // Tuesday
    [
      e("Studio stand-up", at(date, 9, 30), 30, CALENDAR.work),
      e("Print check at Atelier Rivière", at(date, 14, 0), 75, CALENDAR.work),
      e("Pick up Noé", at(date, 16, 45), 30, CALENDAR.family),
    ],
    // Wednesday — the day the gallery walks through.
    [
      e(
        "Run along the Saône",
        round5(rise + 5 * MINUTE),
        45,
        CALENDAR.outdoors,
      ),
      e("Studio stand-up", at(date, 9, 30), 30, CALENDAR.work),
      e("Call with Kyoto", at(date, 10, 15), 45, CALENDAR.work),
      e("Lunch with Inès", at(date, 12, 45), 75, CALENDAR.friends),
      e("Deep work: Almanac", at(date, 14, 30), 120, CALENDAR.work),
      e(
        "Golden hour on Fourvière",
        round5(set - 55 * MINUTE),
        70,
        CALENDAR.outdoors,
      ),
      e("Dinner at Léa’s", at(date, 20, 30), 120, CALENDAR.friends),
    ],
    // Thursday
    [
      e("Studio stand-up", at(date, 9, 30), 30, CALENDAR.work),
      e("Dentist", at(date, 11, 30), 45, CALENDAR.home),
      e("Workshop: night skies", at(date, 15, 0), 90, CALENDAR.work),
      e("Market, Quai Saint-Antoine", at(date, 17, 30), 60, CALENDAR.home),
    ],
    // Friday
    [
      e(
        "Run along the Saône",
        round5(rise + 10 * MINUTE),
        50,
        CALENDAR.outdoors,
      ),
      e("Studio stand-up", at(date, 9, 30), 30, CALENDAR.work),
      e("Ship it", at(date, 15, 0), 60, CALENDAR.work),
      e("Apéro on the Rhône", round5(set - 30 * MINUTE), 90, CALENDAR.friends),
    ],
    // Saturday
    [
      e("Swim", at(date, 10, 0), 60, CALENDAR.outdoors),
      e("Grandma’s birthday", at(date, 13, 0), 180, CALENDAR.family),
    ],
    // Sunday
    [
      e(
        "Long walk, Monts d’Or",
        round5(rise + 30 * MINUTE),
        210,
        CALENDAR.outdoors,
      ),
      e("Plan the week", at(date, 18, 0), 30, CALENDAR.home),
    ],
  ];
  return week[weekday] ?? [];
}

/** An event's line beneath its title in the day view: its reading with the
    flipside in parentheses, then its clock time (`EventItem.subtitle`). */
export function eventSubtitle(start: number) {
  const { reading, flipside } = readingsAt(new Date(start));
  return `${reading.text} (${flipside.text}) · ${clock(new Date(start))}`;
}

/** `TimelineLayout.place`: overlapping events side by side in columns. */
export function placeEvents(events: CalendarEvent[], minimum = 20 * MINUTE) {
  const sorted = [...events].sort((a, b) => a.start - b.start || b.end - a.end);
  const placed = new Map<CalendarEvent, { column: number; columns: number }>();
  let group: CalendarEvent[] = [];
  let groupEnd = -Infinity;
  const columnsEnd: number[] = [];
  const flush = () => {
    const columns = Math.max(1, columnsEnd.length);
    for (const ev of group) placed.get(ev)!.columns = columns;
    group = [];
    columnsEnd.length = 0;
  };
  for (const ev of sorted) {
    const end = Math.max(ev.end, ev.start + minimum);
    if (ev.start >= groupEnd) flush();
    let column = columnsEnd.findIndex((e) => e <= ev.start);
    if (column === -1) column = columnsEnd.push(end) - 1;
    else columnsEnd[column] = end;
    placed.set(ev, { column, columns: 1 });
    group.push(ev);
    groupEnd = Math.max(groupEnd, end);
  }
  flush();
  return placed;
}
