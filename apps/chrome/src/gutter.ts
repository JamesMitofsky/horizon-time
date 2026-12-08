/**
 * What the Horizon Time column beside Google Calendar's hours says, and
 * where: the gutter the iOS and Android calendars draw (`DayTimeline` there),
 * laid against Calendar's clock instead of the app's own frame.
 *
 * Each sunrise and sunset is named, and between them the whole hours counted
 * from the nearer crossing, as `horizonTime` reads them (`3:00 PR`, for three
 * hours pastrise). So marks are an hour apart except across the middle of
 * each phase, where the count switches from one crossing to the other and
 * two marks can fall minutes apart; `shownLines` leaves out whichever would
 * crowd its neighbour.
 */
import {
  sunCycleOn,
  type CalendarDate,
  type HorizonCoordinates,
  type HorizonLabel,
  type SunCycle,
} from "@horizon-time/core";
import { addDays, sameDate, wallClock } from "./zoned.ts";

const HOUR_MS = 60 * 60 * 1000;

/** A whole number of hours since or until a crossing. */
export interface HorizonMark {
  instant: number;
  label: HorizonLabel;
  hours: number;
}

/**
 * Whole-hour marks through a cycle, each labelled as `horizonTime` would read
 * it: counting up from a phase's opening crossing through its first half, and
 * down to its closing crossing through the second. The crossings themselves
 * are not marks. This is `SunCycle.hourMarks` in the iOS and Android kits.
 */
export function hourMarks({
  sunrise,
  sunset,
  nextSunrise,
}: SunCycle): HorizonMark[] {
  const phase = (
    start: number,
    end: number,
    elapsed: HorizonLabel,
    countdown: HorizonLabel,
  ): HorizonMark[] => {
    const half = (end - start) / 2;
    const marks: HorizonMark[] = [];
    // Up to and including the midpoint, where a tie reads as elapsed.
    for (let hours = 1; hours * HOUR_MS <= half; hours++)
      marks.push({ instant: start + hours * HOUR_MS, label: elapsed, hours });
    const countdowns: HorizonMark[] = [];
    for (let hours = 1; hours * HOUR_MS < half; hours++)
      countdowns.push({
        instant: end - hours * HOUR_MS,
        label: countdown,
        hours,
      });
    return [...marks, ...countdowns.reverse()];
  };
  return [
    ...phase(sunrise.getTime(), sunset.getTime(), "pastrise", "tilset"),
    ...phase(sunset.getTime(), nextSunrise.getTime(), "pastset", "tilrise"),
  ];
}

/** The label's initials, as the apps' gutters write them. */
export const ABBREVIATIONS: Record<HorizonLabel, string> = {
  pastrise: "PR",
  tilset: "TS",
  pastset: "PS",
  tilrise: "TR",
};

export interface GutterLine {
  instant: number;
  /** Clock hours since the day's midnight in Calendar's zone: its height. */
  hours: number;
  /** `Sunrise`, `Sunset`, or a mark's count, e.g. `3:00`. */
  text: string;
  /** The mark's label; none for a crossing. */
  label?: HorizonLabel;
  crossing?: "sunrise" | "sunset";
  /** Spelled out, for the line's tooltip: `3 hours pastrise`. */
  description: string;
}

export interface GutterDay {
  lines: GutterLine[];
  /**
   * False where some part of the day lies in a sun cycle missing a crossing
   * (past the polar circles, under midnight sun or polar night), so stretches
   * of it have no Horizon Time to mark.
   */
  isComplete: boolean;
}

/**
 * Every line the gutter could show for `date` on Calendar's clock in
 * `timeZone`, in order.
 *
 * The sun cycles are taken by solar date, which a calendar date in an
 * arbitrary zone can sit up to a day either side of, so two dates either side
 * are asked for and only what lands on `date` in `timeZone` is kept.
 */
export function gutterDay(
  date: CalendarDate,
  timeZone: string,
  coordinates: HorizonCoordinates,
): GutterDay {
  const cycles = [-2, -1, 0, 1, 2].map((offset) =>
    sunCycleOn(addDays(date, offset), coordinates),
  );

  const candidates: Omit<GutterLine, "hours">[] = [];
  const crossingsSeen = new Set<number>();
  const crossing = (at: Date, kind: "sunrise" | "sunset") => {
    // One cycle's next sunrise is the next cycle's sunrise.
    if (crossingsSeen.has(at.getTime())) return;
    crossingsSeen.add(at.getTime());
    const name = kind === "sunrise" ? "Sunrise" : "Sunset";
    candidates.push({
      instant: at.getTime(),
      text: name,
      crossing: kind,
      description: name,
    });
  };
  for (const cycle of cycles) {
    if (!cycle) continue;
    crossing(cycle.sunrise, "sunrise");
    crossing(cycle.sunset, "sunset");
    crossing(cycle.nextSunrise, "sunrise");
    for (const mark of hourMarks(cycle))
      candidates.push({
        instant: mark.instant,
        text: `${mark.hours}:00`,
        label: mark.label,
        description: `${mark.hours} ${mark.hours === 1 ? "hour" : "hours"} ${mark.label}`,
      });
  }

  const lines: GutterLine[] = [];
  for (const candidate of candidates) {
    const clock = wallClock(candidate.instant, timeZone);
    if (sameDate(clock.date, date))
      lines.push({ ...candidate, hours: clock.hours });
  }
  lines.sort((a, b) => a.instant - b.instant);

  // The day is covered when every cycle that could reach it was found: the
  // date's own and its neighbours, which hold its small hours and its
  // evening wherever the zone sits against the sun.
  const isComplete = cycles.slice(1, 4).every(Boolean);
  return { lines, isComplete };
}

/**
 * The lines with those too close to the one above left out: crossings always
 * stay, and a mark gives way to anything within `minimumSpacing` of it, above
 * or below. `y` gives each line's position in the same unit. This is
 * `DayTimeline.shownLines` in the iOS app.
 */
export function shownLines<Line extends { crossing?: unknown }>(
  lines: Line[],
  y: (line: Line) => number,
  minimumSpacing: number,
): Line[] {
  const isCrossing = (line: Line) => line.crossing !== undefined;
  const kept: Line[] = [];
  for (const line of lines) {
    const last = kept.at(-1);
    const isCrowded = last !== undefined && y(line) - y(last) < minimumSpacing;
    if (!isCrossing(line) && isCrowded) continue;
    if (isCrossing(line) && isCrowded && !isCrossing(last!)) kept.pop();
    kept.push(line);
  }
  return kept.filter((line, index) => {
    const next = kept[index + 1];
    return (
      isCrossing(line) ||
      next === undefined ||
      !(isCrossing(next) && y(next) - y(line) < minimumSpacing)
    );
  });
}

/**
 * The date a Calendar day column stands for, from its `data-datekey`: Google
 * packs it as `(year − 1970) << 9 | month << 5 | day`, month from 1. Null for
 * anything that doesn't decode to a real date.
 */
export function decodeDateKey(raw: string | null): CalendarDate | null {
  if (raw === null || !/^\d+$/.test(raw)) return null;
  const key = Number(raw);
  const date = {
    year: 1970 + (key >> 9),
    month: (key >> 5) & 0b1111,
    day: key & 0b11111,
  };
  const check = new Date(Date.UTC(date.year, date.month - 1, date.day));
  return check.getUTCMonth() + 1 === date.month &&
    check.getUTCDate() === date.day
    ? date
    : null;
}

/** The inverse of `decodeDateKey`, for tests and the mock calendar. */
export const encodeDateKey = ({ year, month, day }: CalendarDate) =>
  String(((year - 1970) << 9) | (month << 5) | day);
