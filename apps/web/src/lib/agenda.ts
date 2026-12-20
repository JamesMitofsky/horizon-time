/**
 * An agenda written in Horizon Time, laid out along the sky it happens under.
 *
 * Its moments are written the way people write them in a message: a reading
 * (`2:42 pastrise`), or one of the sun's own moments (`sunrise`, `sunset`,
 * `solar noon`). A reading counts from or to *that day's* crossing, as a
 * person means it: `0:50 tilrise` on Sunday is the night's last 50 minutes
 * before Sunday's sunrise, and `7:12 pastset` on Friday is Friday evening's.
 * Each is pinned through `instantFromHorizonTime`, so one that overruns its
 * phase fails the build rather than landing somewhere else.
 *
 * The timeline is cut into rows at every span's ends, so no two spans share a
 * row, and each row is as tall as its stretch of time at `HOUR_PX` an hour,
 * or taller where its card needs the room. Everything else on it (the sky,
 * the crossings, the hours, the milestones, the midnights) is placed by its
 * fraction of the way through its row, so it stays where it belongs in time
 * however tall the row grows.
 */
import {
  HORIZON_LABELS,
  horizonCounterpart,
  horizonTime,
  instantFromHorizonTime,
  parseCalendarDate,
  sunCycleOn,
  type CalendarDate,
  type SunCycle,
  type HorizonCoordinates,
  type HorizonLabel,
} from "@horizon-time/core";
import { getTimes } from "suncalc";
import { itemAt } from "./item-at";
import { skyAt } from "./sky";
import { zonedFields, zonedNextMidnight } from "./zoned-time";

/** A part of a span taken in turn, as the mini-sessions are. */
export interface AgendaPart {
  title: string;
  minutes: number;
}

/** Where a span happens, as an address a map can find. */
export interface AgendaPlace {
  address: string;
}

/** A page a span points to, such as the house's listing. */
export interface AgendaLink {
  label: string;
  href: string;
}

export interface AgendaSpan {
  kind: "span";
  title: string;
  /** Who leads it, set above its title. */
  lead?: string;
  from: string;
  /** Null for a span with no set end, drawn trailing off. */
  to: string | null;
  /** How the agenda words its time, where that says more than `from – to`
      (`after dinner`). */
  when?: string;
  notes?: string[];
  /** Pencilled in more lightly than the rest: drawn dashed. */
  tentative?: boolean;
  parts?: AgendaPart[];
  /** A night's sleep: drawn short, as the nights between things are, rather
      than to scale. */
  rest?: boolean;
  place?: AgendaPlace;
  link?: AgendaLink;
}

/** Something that happens at a moment rather than over a stretch: a landing,
    a check-out. */
export interface AgendaMilestone {
  kind: "milestone";
  title: string;
  at: string;
  when?: string;
}

export type AgendaItem = AgendaSpan | AgendaMilestone;

export interface AgendaDay {
  /** `YYYY-MM-DD`, the day at the agenda's place. */
  date: string;
  items: AgendaItem[];
}

export interface Agenda {
  place: HorizonCoordinates;
  /** The zone the place keeps, for its midnights. */
  timeZone: string;
  days: AgendaDay[];
}

/** A moment the agenda names, pinned to its instant. */
export interface ResolvedMoment {
  /** As the agenda writes it. */
  text: string;
  instant: Date;
}

export interface ResolvedPart extends AgendaPart {
  /** When it starts, counted on the same crossing as its span's start. */
  from: string;
}

export interface ResolvedSpan {
  title: string;
  lead: string | null;
  from: ResolvedMoment;
  to: ResolvedMoment | null;
  end: Date;
  when: string;
  notes: string[];
  tentative: boolean;
  parts: ResolvedPart[];
  rest: boolean;
  place: AgendaPlace | null;
  link: AgendaLink | null;
}

/** How tall an hour is, in pixels, before a card stretches its row. */
export const HOUR_PX = 72;
/** A gap longer than this is a night's sleep or near it, and is cut short,
    so the page isn't mostly dark: its first and last `QUIET_EDGE_MS` are
    drawn to scale (its last more, where that would skip the night's last
    hour or crowd it, which keeps `LAST_HOUR_CLEAR_MS` of sky before it),
    and the hours between are skipped, the cut drawn `SKIP_PX` tall
    and marked as one. A sleep on the agenda is cut the same way. */
const QUIET_AFTER_MS = 3 * 60 * 60 * 1000;
const QUIET_EDGE_MS = 60 * 60 * 1000;
const SKIP_PX = 64;
const LAST_HOUR_CLEAR_MS = 30 * 60 * 1000;
/** How much sky shows before the first thing on the agenda. */
const LEAD_MS = 30 * 60 * 1000;
/** How long an open-ended span is drawn before it trails off. */
const OPEN_MS = 2 * 60 * 60 * 1000;
/** A label's line, in pixels, for keeping labels in the margin apart. */
const LABEL_LINE_PX = 16;
const LABEL_GAP_PX = 6;
/** About as many characters as fit on a line of the margin. */
const LABEL_LINE_CHARS = 13;

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

const READING = /^(\d{1,2}):(\d{2}) (pastrise|tilset|pastset|tilrise)$/;

const parseDate = (date: string): CalendarDate => {
  const parsed = parseCalendarDate(date);
  if (!parsed) throw new Error(`"${date}" is no YYYY-MM-DD date.`);
  return parsed;
};

const isLabel = (text: string | undefined): text is HorizonLabel =>
  HORIZON_LABELS.some((label) => label === text);

const shiftDay = (
  { year, month, day }: CalendarDate,
  days: number,
): CalendarDate => {
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
};

/** The sun's highest moment through a cycle's daytime, its transit: the
    solar noon between that sunrise and that sunset, whatever the place's
    longitude. */
const zenithOf = ({ sunrise, sunset }: SunCycle, place: HorizonCoordinates) =>
  getTimes(
    new Date((sunrise.getTime() + sunset.getTime()) / 2),
    place.latitude,
    place.longitude,
  ).solarNoon;

/** The instant a moment names on `date` at `place`. */
export function resolveMoment(
  text: string,
  date: string,
  place: HorizonCoordinates,
): ResolvedMoment {
  const day = parseDate(date);
  const cycle = sunCycleOn(day, place);
  if (!cycle) throw new Error(`The sun doesn't cross on ${date}.`);

  if (text === "sunrise" || text === "sunset")
    return { text, instant: cycle[text] };
  if (text === "solar noon") return { text, instant: zenithOf(cycle, place) };

  const match = READING.exec(text);
  if (!match) throw new Error(`"${text}" names no moment.`);
  const [, hours, minutes, label] = match;
  if (!isLabel(label)) throw new Error(`"${text}" names no moment.`);
  const seconds = (Number(hours) * 60 + Number(minutes)) * 60;
  /* A count to sunrise belongs to the cycle that started the morning
     before: its night ends in this day's sunrise. */
  const instant = instantFromHorizonTime(
    { date: label === "tilrise" ? shiftDay(day, -1) : day, label, seconds },
    place,
  );
  if (!instant) throw new Error(`"${text}" overruns its phase on ${date}.`);
  return { text: `${Number(hours)}:${minutes} ${label}`, instant };
}

/** `instant` as a reading on the same crossing as `moment`. */
function readingLike(moment: ResolvedMoment, instant: Date) {
  const label = READING.exec(moment.text)?.[3];
  if (!isLabel(label)) return clockless(instant, moment.instant);
  const crossing =
    label === "pastrise" || label === "pastset"
      ? moment.instant.getTime() - seconds(moment) * 1000
      : moment.instant.getTime() + seconds(moment) * 1000;
  const total = Math.floor(Math.abs(instant.getTime() - crossing) / MINUTE_MS);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")} ${label}`;
}

const seconds = (moment: ResolvedMoment) => {
  const [, hours, minutes] = READING.exec(moment.text)!;
  return (Number(hours) * 60 + Number(minutes)) * 60;
};

/** A part's start after a named moment, as minutes past it. */
const clockless = (instant: Date, after: Date) =>
  `+${Math.round((instant.getTime() - after.getTime()) / MINUTE_MS)} min`;

function resolveSpan(
  span: AgendaSpan,
  date: string,
  place: HorizonCoordinates,
): ResolvedSpan {
  const from = resolveMoment(span.from, date, place);
  /* An end that would come before its start is the next day's, as
     `7:12 pastset – sunrise` ends the next morning. */
  const ending = (on: string) =>
    span.to === null ? null : resolveMoment(span.to, on, place);
  let to = ending(date);
  if (to && to.instant <= from.instant) {
    const next = shiftDay(parseDate(date), 1);
    to = ending(
      `${next.year}-${String(next.month).padStart(2, "0")}-${String(next.day).padStart(2, "0")}`,
    );
  }
  const end = to ? to.instant : new Date(from.instant.getTime() + OPEN_MS);
  if (end <= from.instant)
    throw new Error(`"${span.title}" ends before it starts.`);

  let at = from.instant.getTime();
  const parts = (span.parts ?? []).map((part) => {
    const start = readingLike(from, new Date(at));
    at += part.minutes * MINUTE_MS;
    return { ...part, from: start };
  });
  if (at > end.getTime())
    throw new Error(`"${span.title}" has more parts than time.`);

  return {
    title: span.title,
    lead: span.lead ?? null,
    from,
    to,
    end,
    when: span.when ?? (to ? `${from.text} – ${to.text}` : `from ${from.text}`),
    notes: span.notes ?? [],
    tentative: span.tentative ?? false,
    parts,
    rest: span.rest ?? false,
    place: span.place ?? null,
    link: span.link ?? null,
  };
}

/** A label in the margin beside the sky. */
export interface MarginLabel {
  kind:
    "sunrise" | "sunset" | "zenith" | "nadir" | "hour" | "milestone" | "skip";
  title: string;
  detail: string[];
  /** Where it points to, through its row. */
  at: number;
  /** How far, in pixels, it is moved down from where it points, to clear
      the label above it. */
  nudge: number;
}

/** A point of a row's map from time to height: milliseconds, and the
    fraction of the row's height they're drawn at. */
type Knot = [ms: number, at: number];
/** A row's knots: its two ends at least. */
type Knots = [Knot, Knot, ...Knot[]];

export interface TimelineRow {
  from: Date;
  to: Date;
  /** The row's height before its card stretches it. */
  minHeight: number;
  span: ResolvedSpan | null;
  /** Where through the row each instant is, as knots of a piecewise-linear
      map from milliseconds to the fraction of the row's height: its ends
      alone, unless hours are skipped in it. */
  knots: Knots;
  /** The hours cut from a night, as the stretch of the row the cut fills,
      and how many milliseconds it stands for. */
  skip: { from: number; to: number; ms: number } | null;
  /** A night's sleep on the agenda, its card at the row's top. */
  rest: boolean;
  /** The sky down the row, as a CSS gradient's stops. */
  sky: string;
  /** How much of the night's stars show down the row, as a mask's stops. */
  stars: string;
  /** Whether any stars show in it at all. */
  starry: boolean;
  /** Hour marks on the sky, through the row. */
  ticks: number[];
  labels: MarginLabel[];
  /** Midnights in the row, each with the day it begins. */
  midnights: { at: number; day: string }[];
  /** Whether the row is the agenda's last and trails off. */
  open: boolean;
}

/** The segment of a row's knots that holds `value` in the `axis`th place
    of each knot: the first whose end lies past it, else the last, the
    first and last segments reaching on past the row's ends. */
const segment = (
  [first, second, ...rest]: Knots,
  axis: 0 | 1,
  value: number,
): [Knot, Knot] => {
  let from = first;
  let to = second;
  for (const next of rest) {
    if (to[axis] > value) break;
    from = to;
    to = next;
  }
  return [from, to];
};

/** How far down its row `instant` is drawn, from 0 at its top to 1. */
export function fractionThrough(
  { knots }: Pick<TimelineRow, "knots">,
  instant: Date,
) {
  const t = instant.getTime();
  const [[t0, y0], [t1, y1]] = segment(knots, 0, t);
  return y0 + ((t - t0) / (t1 - t0)) * (y1 - y0);
}

/** The instant drawn at `at` down a row: the inverse of `fractionThrough`. */
const instantAt = ({ knots }: Pick<TimelineRow, "knots">, at: number) => {
  const [[t0, y0], [t1, y1]] = segment(knots, 1, at);
  return new Date(t0 + ((at - y0) / (y1 - y0)) * (t1 - t0));
};

/** `5:49`, a duration as Horizon Time writes one. */
const hoursMinutes = (ms: number) => {
  const minutes = Math.round(ms / MINUTE_MS);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
};

/** How tall a sample of the sky is down a row, in pixels. */
const SKY_SAMPLE_PX = 12;

export interface Timeline {
  start: Date;
  end: Date;
  firstDay: string;
  rows: TimelineRow[];
}

/** `Saturday, December 12`, its date kept on one line, so a narrow column
    breaks it after the weekday rather than before the day's number. */
const dayName = (instant: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "long",
    month: "long",
    day: "numeric",
  })
    .format(instant)
    .replace(/(\p{L}+) (\d+)$/u, "$1\u00a0$2");

/** The sun's crossings, its zeniths and nadirs, and the whole hours counted
    from or to whichever crossing is nearer, from `start` to `end`. Each
    zenith and nadir is given as the count down to the crossing the sun is
    making for, `tilset` at its highest and `tilrise` at its lowest, however
    Horizon Time would read it there: the two fall within minutes of a
    phase's midpoint, where the reading turns, and the count down is the one
    that says which way it goes from there. */
function horizonMarks(
  start: Date,
  end: Date,
  { place, timeZone }: Agenda,
): { instant: Date; label: Omit<MarginLabel, "at" | "nudge"> }[] {
  const marks: { instant: Date; label: Omit<MarginLabel, "at" | "nudge"> }[] =
    [];
  const first = zonedFields(start, timeZone).date;
  for (
    let day = shiftDay(parseDate(first), -1), cycle = sunCycleOn(day, place);
    cycle && cycle.sunrise <= end;
    day = shiftDay(day, 1), cycle = sunCycleOn(day, place)
  ) {
    const phases: [Date, Date, HorizonLabel, HorizonLabel][] = [
      [cycle.sunrise, cycle.sunset, "pastrise", "tilset"],
      [cycle.sunset, cycle.nextSunrise, "pastset", "tilrise"],
    ];
    for (const [crossing, kind] of [
      [cycle.sunrise, "sunrise"],
      [cycle.sunset, "sunset"],
    ] as const)
      marks.push({
        instant: crossing,
        label: { kind, title: kind, detail: [] },
      });
    /* The nadir is taken halfway between one zenith and the next, which the
       sun's lowest moment is to within seconds. */
    const zenith = zenithOf(cycle, place);
    const after = sunCycleOn(shiftDay(day, 1), place);
    const nadir =
      after &&
      new Date((zenith.getTime() + zenithOf(after, place).getTime()) / 2);
    for (const [instant, kind, toward] of [
      [zenith, "zenith", "tilset"],
      [nadir, "nadir", "tilrise"],
    ] as const) {
      if (!instant) continue;
      const nearer = horizonTime(instant, place);
      const reading =
        nearer && nearer.label !== toward
          ? horizonCounterpart(nearer.label, instant, place)
          : nearer;
      marks.push({
        instant,
        label: {
          kind,
          title: kind,
          detail: reading ? [`${reading.display} ${reading.label}`] : [],
        },
      });
    }
    for (const [from, to, up, down] of phases) {
      const mid = (from.getTime() + to.getTime()) / 2;
      for (let h = 1; from.getTime() + h * HOUR_MS <= mid; h++)
        marks.push({
          instant: new Date(from.getTime() + h * HOUR_MS),
          label: { kind: "hour", title: `${h}:00 ${up}`, detail: [] },
        });
      for (let h = 1; to.getTime() - h * HOUR_MS > mid; h++)
        marks.push({
          instant: new Date(to.getTime() - h * HOUR_MS),
          label: { kind: "hour", title: `${h}:00 ${down}`, detail: [] },
        });
    }
  }
  return marks.filter(({ instant }) => instant >= start && instant <= end);
}

/** The last hour of a night, which every night on the page shows: a cut
    never covers it, and its label is never dropped for another's. */
const LAST_HOUR = "1:00 tilrise";

const linesFor = ({ title, detail }: Omit<MarginLabel, "at" | "nudge">) =>
  Math.ceil(title.length / LABEL_LINE_CHARS) + detail.length;

/** The agenda along its sky. */
export function buildTimeline(agenda: Agenda): Timeline {
  const { place, timeZone } = agenda;
  const spans: ResolvedSpan[] = [];
  const milestones: { instant: Date; title: string; detail: string[] }[] = [];
  for (const { date, items } of agenda.days)
    for (const item of items)
      if (item.kind === "span") spans.push(resolveSpan(item, date, place));
      else {
        const at = resolveMoment(item.at, date, place);
        milestones.push({
          instant: at.instant,
          title: item.title,
          detail: [item.when ?? at.text],
        });
      }

  spans.sort((a, b) => a.from.instant.getTime() - b.from.instant.getTime());
  spans.forEach((span, i) => {
    const next = spans[i + 1];
    if (next && next.from.instant < span.end)
      throw new Error(`"${span.title}" runs into "${next.title}".`);
  });

  const firstInstant = Math.min(
    ...spans.map((s) => s.from.instant.getTime()),
    ...milestones.map((m) => m.instant.getTime()),
  );
  const start = new Date(firstInstant - LEAD_MS);
  const last = spans.at(-1)!;
  const end = last.end;

  /* The rows: each span, and each stretch between them. */
  const bounds: { from: Date; to: Date; span: ResolvedSpan | null }[] = [];
  let cursor = start;
  for (const span of spans) {
    if (span.from.instant > cursor)
      bounds.push({ from: cursor, to: span.from.instant, span: null });
    bounds.push({ from: span.from.instant, to: span.end, span });
    cursor = span.end;
  }

  const rowOf = (instant: Date) =>
    bounds.findIndex(
      ({ from, to }, i) =>
        instant >= from &&
        (instant < to || (i === bounds.length - 1 && instant <= to)),
    );
  /* A mark on the sky where one row meets the next is drawn at the end of
     the first rather than the start of the second, whose ribbon may fade
     and clip what it holds, as the agenda's open last row does. */
  const rowOfMark = (instant: Date) => {
    const row = rowOf(instant);
    return row > 0 && instant.getTime() === itemAt(bounds, row).from.getTime()
      ? row - 1
      : row;
  };

  const marks = horizonMarks(start, end, agenda);
  const lastHours = marks
    .filter(({ label }) => label.kind === "hour" && label.title === LAST_HOUR)
    .map(({ instant }) => instant.getTime());
  const rows: TimelineRow[] = bounds.map(({ from, to, span }, i) => {
    const t0 = from.getTime();
    const t1 = to.getTime();
    const length = t1 - t0;
    const rest = span?.rest ?? false;
    /* The hours a cut would skip: all but an hour at either end, and
       never the last hour of a night, which ends the cut a little before
       it, so its label stands on drawn sky, clear of the cut's own. */
    const cutFrom = t0 + QUIET_EDGE_MS;
    const cutTo = Math.min(
      t1 - QUIET_EDGE_MS,
      ...lastHours
        .filter((t) => t > cutFrom)
        .map((t) => t - LAST_HOUR_CLEAR_MS),
    );
    /* Cut only where the cut is worth making: a sleep on the agenda
       shorter than its two drawn ends plus the cut is drawn whole. */
    const cut =
      (rest || (!span && length > QUIET_AFTER_MS)) &&
      cutTo - cutFrom > (SKIP_PX / HOUR_PX) * HOUR_MS;
    const px = (ms: number) => (ms / HOUR_MS) * HOUR_PX;
    const minHeight = cut
      ? px(QUIET_EDGE_MS) + SKIP_PX + px(t1 - cutTo)
      : px(length);
    const skip = cut
      ? {
          from: px(QUIET_EDGE_MS) / minHeight,
          to: (px(QUIET_EDGE_MS) + SKIP_PX) / minHeight,
          ms: cutTo - cutFrom,
        }
      : null;
    const knots: Knots = skip
      ? [
          [t0, 0],
          [cutFrom, skip.from],
          [cutTo, skip.to],
          [t1, 1],
        ]
      : [
          [t0, 0],
          [t1, 1],
        ];
    const steps = Math.max(1, Math.ceil(minHeight / SKY_SAMPLE_PX));
    const samples = Array.from({ length: steps + 1 }, (_, k) => {
      const at = k / steps;
      return { at: at * 100, sky: skyAt(instantAt({ knots }, at), place) };
    });
    return {
      from,
      to,
      minHeight,
      span,
      knots,
      skip,
      rest,
      sky: samples
        .map(({ at, sky }) => `${sky.color} ${+at.toFixed(2)}%`)
        .join(", "),
      stars: samples
        .map(
          ({ at, sky }) =>
            `rgb(0 0 0 / ${+sky.stars.toFixed(3)}) ${+at.toFixed(2)}%`,
        )
        .join(", "),
      starry: samples.some(({ sky }) => sky.stars > 0),
      ticks: [],
      labels: [],
      midnights: [],
      open: span !== null && span.to === null && i === bounds.length - 1,
    };
  });
  const through = (i: number, instant: Date) =>
    fractionThrough(itemAt(rows, i), instant);
  /** Whether a fraction of a row falls in the hours cut from it. */
  const skipped = (i: number, at: number) => {
    const { skip } = itemAt(rows, i);
    return skip !== null && at > skip.from && at < skip.to;
  };

  /* Each row's top, before cards stretch any, for keeping the margin's
     labels apart: a row only ever grows, which only moves them further. */
  const tops = [0];
  for (const row of rows) tops.push((tops.at(-1) ?? 0) + row.minHeight);
  const pixelAt = (i: number, at: number) =>
    itemAt(tops, i) + at * itemAt(rows, i).minHeight;

  type Placed = Omit<MarginLabel, "at" | "nudge"> & {
    row: number;
    at: number;
    priority: boolean;
  };
  const candidates: Placed[] = [];
  for (const { instant, label } of marks) {
    const row = rowOfMark(instant);
    if (row < 0) continue;
    const at = through(row, instant);
    if (label.kind === "hour") {
      if (skipped(row, at)) continue;
      itemAt(rows, row).ticks.push(at);
    }
    candidates.push({
      ...label,
      row,
      at,
      priority: label.kind !== "hour" || label.title === LAST_HOUR,
    });
  }
  rows.forEach(({ skip }, row) => {
    if (skip)
      candidates.push({
        kind: "skip",
        title: `${hoursMinutes(skip.ms)} skipped`,
        detail: [],
        row,
        at: (skip.from + skip.to) / 2,
        priority: true,
      });
  });
  for (const { instant, title, detail } of milestones) {
    const row = rowOfMark(instant);
    if (row < 0) continue;
    candidates.push({
      kind: "milestone",
      title,
      detail,
      row,
      at: through(row, instant),
      priority: true,
    });
  }

  /* The crossings and milestones first, each moved down just enough to clear
     the one above; then the hours, wherever one fits without moving. */
  const extent = (c: Placed, nudge: number) => {
    const height = linesFor(c) * LABEL_LINE_PX;
    const centre = pixelAt(c.row, c.at) + nudge;
    return [centre - height / 2, centre + height / 2] as const;
  };
  const taken: (readonly [number, number])[] = [];
  const placed: (Placed & { nudge: number })[] = [];
  const byPosition = (a: Placed, b: Placed) =>
    pixelAt(a.row, a.at) - pixelAt(b.row, b.at);
  let floor = -Infinity;
  for (const c of candidates.filter((c) => c.priority).sort(byPosition)) {
    const [top] = extent(c, 0);
    const nudge = Math.max(0, floor + LABEL_GAP_PX - top);
    const box = extent(c, nudge);
    floor = box[1];
    taken.push(box);
    placed.push({ ...c, nudge });
  }
  for (const c of candidates.filter((c) => !c.priority).sort(byPosition)) {
    const [top, bottom] = extent(c, 0);
    if (
      taken.some(
        ([t, b]) => top < b + LABEL_GAP_PX && bottom > t - LABEL_GAP_PX,
      )
    )
      continue;
    taken.push([top, bottom]);
    placed.push({ ...c, nudge: 0 });
  }
  for (const { row, kind, title, detail, at, nudge } of placed)
    itemAt(rows, row).labels.push({ kind, title, detail, at, nudge });

  for (
    let midnight = zonedNextMidnight(start, timeZone);
    midnight < end;
    midnight = zonedNextMidnight(midnight, timeZone)
  ) {
    const row = rowOf(midnight);
    /* The day a cut night turns to is named across the cut, clear of the
       cards either side of it and of a sleep's own card above it. */
    if (row >= 0) {
      const { skip, midnights } = itemAt(rows, row);
      midnights.push({
        at: skip ? (skip.from + skip.to) / 2 : through(row, midnight),
        day: dayName(midnight, timeZone),
      });
    }
  }

  return { start, end, firstDay: dayName(start, timeZone), rows };
}
