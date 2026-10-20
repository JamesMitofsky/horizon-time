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
  sunCycleOn,
  type CalendarDate,
  type HorizonCoordinates,
  type HorizonTime,
} from "../src/horizon-time.ts";

const OUT = fileURLToPath(
  new URL("../../../fixtures/horizon-time.json", import.meta.url),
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
  const [year, month, day] = value.split("-").map(Number);
  return { year, month, day };
};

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

      const [rise, set, next] = [
        cycle.sunrise,
        cycle.sunset,
        cycle.nextSunrise,
      ].map((d) => d.getTime());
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

const expected = serialize();
if (process.argv.includes("--check")) {
  let current = "";
  try {
    current = readFileSync(OUT, "utf8");
  } catch {}
  if (current !== expected) {
    console.error(
      "fixtures/horizon-time.json is out of date with packages/horizon-time.\n" +
        "Run `pnpm fixtures` and commit the result — then make the Swift port\n" +
        "(apps/ios/HorizonTimeKit) pass against it.",
    );
    process.exit(1);
  }
  console.log("Horizon Time fixtures are up to date.");
} else {
  writeFileSync(OUT, expected);
  console.log(`Wrote ${OUT}`);
}
