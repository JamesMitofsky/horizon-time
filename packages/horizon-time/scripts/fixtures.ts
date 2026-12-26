/**
 * Golden cases for every other implementation of Horizon Time — today the iOS
 * app's Swift port — produced by running this package's own code, so the
 * TypeScript here stays the specification and a port proves it matches by
 * reading `fixtures/horizon-time.json` in its tests.
 *
 *   node scripts/fixtures.ts           # rewrite the fixtures
 *   node scripts/fixtures.ts --check   # fail if they're out of date (pnpm check)
 *
 * Three layers, so a port that drifts shows where:
 *
 * - `sunTimes`: `sunCrossings` — suncalc's `getTimes` at Horizon Time's own
 *   crossing altitude — the primitive the rest is built on, asked at the start,
 *   middle and end of a UTC day to pin how it anchors an instant to a day.
 * - `sunCycles`: `sunCycleOn` for each place and date.
 * - `readings`: `horizonTime` at instants through each cycle, both halves of
 *   both phases, so every label and the midpoint switch are covered, with
 *   `horizonFlipside` at each instant beside it.
 *
 * A port's floating point won't match V8's to the bit — `sin` and friends can
 * differ by an ulp between libms, which moves a crossing by a fraction of a
 * millisecond, and JS truncates every Date to a whole one. So ports compare
 * instants within a couple of milliseconds, and every reading is taken a whole
 * number of seconds plus half a second from the crossing it names: its floored
 * `seconds` (and so its `display`) can't flip on a sub-millisecond difference.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  horizonFlipside,
  horizonTime,
  sunCrossings,
  parseCalendarDate,
  sunCycleOn,
  type CalendarDate,
  type HorizonCoordinates,
  type HorizonTime,
} from "../src/horizon-time.ts";
import {
  anchorInstant,
  captureAnchor,
  markInstant,
  nearestMark,
  snapToSun,
  SUN_MARKS,
  SUN_TETHERS,
  type Marks,
  sunCycleContaining,
  type SunTether,
} from "../src/sun-tether.ts";

const OUT = fileURLToPath(
  new URL("../../../fixtures/horizon-time.json", import.meta.url),
);
const TETHER_OUT = fileURLToPath(
  new URL("../../../fixtures/sun-tether.json", import.meta.url),
);

interface Place extends HorizonCoordinates {
  name: string;
}

/** Spread across hemispheres, both sides of the date line and the equator,
    and into the nulls: Tromsø is past the polar circle, and Rovaniemi, just
    south of it, still has a midsummer with no sunset, because the crossing is
    taken 50′ below the horizon rather than at it. */
const PLACES: Place[] = [
  { name: "Lyon", latitude: 45.76, longitude: 4.84 },
  { name: "Washington", latitude: 38.9072, longitude: -77.0369 },
  { name: "Tokyo", latitude: 35.6762, longitude: 139.6503 },
  { name: "Sydney", latitude: -33.8688, longitude: 151.2093 },
  { name: "Auckland", latitude: -36.8485, longitude: 174.7633 },
  { name: "Honolulu", latitude: 21.3069, longitude: -157.8583 },
  { name: "Quito", latitude: -0.1807, longitude: -78.4678 },
  { name: "Reykjavik", latitude: 64.1466, longitude: -21.9426 },
  { name: "Rovaniemi", latitude: 66.5039, longitude: 25.7294 },
  { name: "Tromso", latitude: 69.6492, longitude: 18.9553 },
];

/** A spread through the year, the solstices and equinoxes, DST changes in
    the US, EU and Australia, a year boundary and a leap day. */
const DATES = [
  "2026-01-15",
  "2026-03-08",
  "2026-03-20",
  "2026-03-29",
  "2026-04-05",
  "2026-06-21",
  "2026-08-15",
  "2026-09-23",
  "2026-10-04",
  "2026-10-25",
  "2026-11-01",
  "2026-12-21",
  "2026-12-31",
  "2027-01-01",
  "2028-02-29",
];

const parseDate = (value: string): CalendarDate => {
  const date = parseCalendarDate(value);
  if (!date) throw new Error(`not a YYYY-MM-DD date: ${value}`);
  return date;
};

const utcMidnight = ({ year, month, day }: CalendarDate) =>
  Date.UTC(year, month - 1, day);

const SECOND_MS = 1000;
const HALF_SECOND_MS = 500;

/** An instant `approxOffsetMs` from `anchor`, moved to a whole number of
    seconds plus a half from it, in the direction `approxOffsetMs` points. */
const offsetFrom = (anchor: number, approxOffsetMs: number) =>
  anchor +
  Math.sign(approxOffsetMs) *
    (Math.floor(Math.abs(approxOffsetMs) / SECOND_MS) * SECOND_MS +
      HALF_SECOND_MS);

/** Instants through one phase: the first half measured from its start, the
    second from its end, which is what each half's reading counts from. Kept
    over a second clear of the midpoint so the half each lands in is never in
    doubt. */
const phaseInstants = (start: number, end: number): number[] => {
  const half = (end - start) / 2;
  const fractions = [0, 0.15, 0.5, 0.85];
  return [
    ...fractions.map((f) =>
      offsetFrom(start, Math.min(f * half, half - 2 * SECOND_MS) + 1),
    ),
    ...fractions.map((f) =>
      offsetFrom(end, -(Math.min(f * half, half - 2 * SECOND_MS) + 1)),
    ),
  ];
};

const ms = (date: Date | null) => (date ? date.getTime() : null);

const fixtureReading = (reading: HorizonTime | null) =>
  reading && {
    label: reading.label,
    seconds: reading.seconds,
    display: reading.display,
    crossing: ms(reading.crossing),
    changesAt: ms(reading.changesAt),
  };

function build() {
  const sunTimes: unknown[] = [];
  const sunCycles: unknown[] = [];
  const readings: unknown[] = [];

  for (const place of PLACES) {
    for (const value of DATES) {
      const date = parseDate(value);

      for (const at of [
        Date.UTC(date.year, date.month - 1, date.day, 0, 0, 0, 0),
        Date.UTC(date.year, date.month - 1, date.day, 12, 0, 0, 0),
        Date.UTC(date.year, date.month - 1, date.day, 23, 59, 59, 999),
      ]) {
        const { sunrise, sunset } = sunCrossings(
          new Date(at),
          place.latitude,
          place.longitude,
        );
        sunTimes.push({
          place: place.name,
          at,
          sunrise: ms(sunrise),
          sunset: ms(sunset),
        });
      }

      const cycle = sunCycleOn(date, place);
      sunCycles.push({
        place: place.name,
        date: value,
        cycle: cycle && {
          sunrise: ms(cycle.sunrise),
          sunset: ms(cycle.sunset),
          nextSunrise: ms(cycle.nextSunrise),
        },
      });
      if (!cycle) continue;

      const rise = cycle.sunrise.getTime();
      const set = cycle.sunset.getTime();
      const next = cycle.nextSunrise.getTime();
      for (const at of [
        ...phaseInstants(rise, set),
        ...phaseInstants(set, next),
      ]) {
        readings.push({
          place: place.name,
          at,
          reading: fixtureReading(horizonTime(new Date(at), place)),
          flipside: fixtureReading(horizonFlipside(new Date(at), place)),
        });
      }
    }
  }

  return { sunTimes, sunCycles, readings };
}

/** One case per line: small enough to review a change to the spec as a diff,
    without a 2-space-indented file several times the size. */
function serialize(): string {
  const { sunTimes, sunCycles, readings } = build();
  const list = (items: unknown[]) =>
    `[\n${items.map((item) => `    ${JSON.stringify(item)}`).join(",\n")}\n  ]`;
  return `{
  "about": "Generated by packages/horizon-time/scripts/fixtures.ts from the TypeScript implementation. Do not edit: run \`pnpm fixtures\`. Instants are Unix milliseconds.",
  "places": ${list(PLACES)},
  "sunTimes": ${list(sunTimes)},
  "sunCycles": ${list(sunCycles)},
  "readings": ${list(readings)}
}
`;
}

/**
 * `fixtures/sun-tether.json`: anchors captured through cycles and resolved on
 * other dates, and new events' snap points, for the iOS kit's `SunTether`.
 *
 * A capture rounds its offset to a whole second, so each instant is put a
 * quarter second past a whole second from the mark the tether will count
 * from: an ulp's difference between libms can't round it the other way. A
 * resolution is rounded to a whole second too, which an ulp can tip, so
 * ports compare resolved instants to within a second.
 */
const TETHER_PLACES = ["Lyon", "Washington", "Sydney", "Quito", "Tromso"];
const TETHER_DATES = ["2026-03-29", "2026-06-21", "2026-12-21"];
/** Where each anchor is resolved: a season away, either side of a year, and
    across a DST change. */
const RESOLVE_DATES = ["2026-01-15", "2026-09-23", "2027-03-14"];

/** The marks a tether counts from, for placing instants clear of rounding. */
const countedFrom = (tether: SunTether): Marks | null =>
  tether === "nearestMark"
    ? SUN_MARKS
    : tether === "reading"
      ? ["sunrise", "sunset", "nextSunrise"]
      : null;

function buildTethers() {
  const anchors: unknown[] = [];
  const snaps: unknown[] = [];
  for (const name of TETHER_PLACES) {
    const place = PLACES.find((p) => p.name === name)!;
    for (const value of TETHER_DATES) {
      const cycle = sunCycleOn(parseDate(value), place);
      // Polar dates are covered by a capture that finds no cycle.
      const start = cycle
        ? cycle.sunrise.getTime()
        : utcMidnight(parseDate(value));
      const length = cycle
        ? cycle.nextSunrise.getTime() - cycle.sunrise.getTime()
        : 24 * 3_600_000;
      for (const fraction of [0.02, 0.2, 0.33, 0.49, 0.51, 0.7, 0.9, 0.99]) {
        const rough = start + Math.round(fraction * length);
        for (const tether of SUN_TETHERS) {
          const marks = countedFrom(tether);
          const at =
            cycle && marks
              ? (() => {
                  const mark = markInstant(
                    nearestMark(rough, cycle, marks),
                    cycle,
                  );
                  return mark + Math.trunc((rough - mark) / 1000) * 1000 + 250;
                })()
              : rough;
          const captured = captureAnchor(at, tether, place);
          anchors.push({
            place: name,
            at,
            tether,
            date: captured && formatDate(captured.date),
            anchor: captured?.anchor ?? null,
            resolved: captured
              ? Object.fromEntries(
                  [formatDate(captured.date), ...RESOLVE_DATES].map((d) => [
                    d,
                    anchorInstant(captured.anchor, parseDate(d), place),
                  ]),
                )
              : null,
          });
        }
        // A snap rounds to a quarter hour from the nearest mark, so it's taken
        // a minute and a quarter second off one, nowhere near a tie.
        const containing = sunCycleContaining(rough, place);
        const snapAt = containing
          ? markInstant(nearestMark(rough, containing), containing) +
            (Math.round(
              (rough -
                markInstant(nearestMark(rough, containing), containing)) /
                900_000,
            ) *
              900_000 +
              60_250)
          : rough + 60_250;
        snaps.push({
          place: name,
          at: snapAt,
          snapped: snapToSun(snapAt, place),
        });
      }
    }
  }
  return { anchors, snaps };
}

const formatDate = ({ year, month, day }: CalendarDate) =>
  `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

function serializeTethers(): string {
  const { anchors, snaps } = buildTethers();
  const list = (items: unknown[]) =>
    `[\n${items.map((item) => `    ${JSON.stringify(item)}`).join(",\n")}\n  ]`;
  return `{
  "about": "Generated by packages/horizon-time/scripts/fixtures.ts from the TypeScript implementation (src/sun-tether.ts). Do not edit: run \`pnpm fixtures\`. Instants are Unix milliseconds; places are horizon-time.json's.",
  "anchors": ${list(anchors)},
  "snaps": ${list(snaps)}
}
`;
}

const outputs = [
  { path: OUT, name: "fixtures/horizon-time.json", content: serialize() },
  {
    path: TETHER_OUT,
    name: "fixtures/sun-tether.json",
    content: serializeTethers(),
  },
];
if (process.argv.includes("--check")) {
  let stale = false;
  for (const { path, name, content } of outputs) {
    let current = "";
    try {
      current = readFileSync(path, "utf8");
    } catch {}
    if (current !== content) {
      stale = true;
      console.error(
        `${name} is out of date with packages/horizon-time.\n` +
          "Run `pnpm fixtures` and commit the result — then make the Swift port\n" +
          "(apps/ios/HorizonTimeKit) pass against it.",
      );
    }
  }
  if (stale) process.exit(1);
  console.log("Horizon Time fixtures are up to date.");
} else {
  for (const { path, content } of outputs) {
    writeFileSync(path, content);
    console.log(`Wrote ${path}`);
  }
}
