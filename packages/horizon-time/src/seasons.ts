/**
 * The equinoxes and solstices: the four instants a year when the sun's
 * apparent ecliptic longitude reaches a multiple of 90°, so it crosses the
 * celestial equator going north (the March equinox) or south (September), or
 * stands furthest north (the June solstice) or south (December) of it. They
 * are the same instants everywhere on Earth; which season each begins
 * depends on the hemisphere (`seasonBegun`).
 *
 * Worked out as Jean Meeus gives them in *Astronomical Algorithms* (2nd ed.,
 * 1998), chapter 27: a mean instant from a polynomial in the year, corrected
 * by 24 periodic terms. Meeus puts its error within a minute for 1951–2050,
 * which is as fine as anything here shows them. The polynomials and terms are
 * those of Sonia Keys' MIT-licensed transcription of the book
 * (github.com/soniakeys/meeus, `solstice`), which follows it to the digit.
 *
 * Meeus's instants are in Terrestrial Time, the uniform timescale ephemerides
 * run on, which runs ahead of the Earth's rotation, and so of UTC, by ΔT:
 * about 69 seconds in the 2020s. `deltaT` estimates it.
 */

export type SeasonMark =
  "marchEquinox" | "juneSolstice" | "septemberEquinox" | "decemberSolstice";

/** In the order they come through a year. */
export const SEASON_MARKS: readonly SeasonMark[] = [
  "marchEquinox",
  "juneSolstice",
  "septemberEquinox",
  "decemberSolstice",
];

export interface SeasonEvent {
  mark: SeasonMark;
  instant: Date;
}

export type Season = "spring" | "summer" | "autumn" | "winter";

/**
 * The season `mark` begins at `latitude`, by the astronomical reckoning: the
 * March equinox begins spring in the northern hemisphere and autumn in the
 * southern, and so on round. The equator, which has neither, is counted with
 * the north.
 */
export function seasonBegun(mark: SeasonMark, latitude: number): Season {
  const north: Record<SeasonMark, Season> = {
    marchEquinox: "spring",
    juneSolstice: "summer",
    septemberEquinox: "autumn",
    decemberSolstice: "winter",
  };
  const south: Record<Season, Season> = {
    spring: "autumn",
    summer: "winter",
    autumn: "spring",
    winter: "summer",
  };
  return latitude >= 0 ? north[mark] : south[north[mark]];
}

/** Whether `mark` is an equinox rather than a solstice. */
export const isEquinox = (mark: SeasonMark) =>
  mark === "marchEquinox" || mark === "septemberEquinox";

/** Meeus's table 27.B, for the years 1000 to 3000: each mark's mean instant,
    a Julian Ephemeris Day, as a polynomial in thousands of years from 2000. */
const MEAN: Record<SeasonMark, readonly number[]> = {
  marchEquinox: [2451623.80984, 365242.37404, 0.05169, -0.00411, -0.00057],
  juneSolstice: [2451716.56767, 365241.62603, 0.00325, 0.00888, -0.0003],
  septemberEquinox: [2451810.21715, 365242.01767, -0.11575, 0.00337, 0.00078],
  decemberSolstice: [2451900.05952, 365242.74049, -0.06223, -0.00823, 0.00032],
};

/** Meeus's table 27.C: the periodic terms, each `A cos(B + C·T)` with B and
    C in degrees and T in Julian centuries from J2000. */
const TERMS: readonly (readonly [number, number, number])[] = [
  [485, 324.96, 1934.136],
  [203, 337.23, 32964.467],
  [199, 342.08, 20.186],
  [182, 27.85, 445267.112],
  [156, 73.14, 45036.886],
  [136, 171.52, 22518.443],
  [77, 222.54, 65928.934],
  [74, 296.72, 3034.906],
  [70, 243.58, 9037.513],
  [58, 119.81, 33718.147],
  [52, 297.17, 150.678],
  [50, 21.02, 2281.226],
  [45, 247.54, 29929.562],
  [44, 325.15, 31555.956],
  [29, 60.93, 4443.417],
  [18, 155.12, 67555.328],
  [17, 288.79, 4562.452],
  [16, 198.04, 62894.029],
  [14, 199.76, 31436.921],
  [12, 95.39, 14577.848],
  [12, 287.11, 31931.756],
  [12, 320.81, 34777.259],
  [9, 227.73, 1222.114],
  [8, 15.45, 16859.074],
];

const RAD = Math.PI / 180;
const J2000 = 2451545.0;
/** The Julian Day of the Unix epoch, 1970-01-01T00:00Z. */
const UNIX_EPOCH_JD = 2440587.5;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The polynomial with coefficients `c`, lowest power first, at `x`, by
    Horner's rule, highest power innermost. */
const horner = (x: number, c: readonly number[]) => {
  let value = 0;
  for (let i = c.length - 1; i >= 0; i--) value = value * x + c[i];
  return value;
};

/** Meeus's algorithm 27: `mark`'s Julian Ephemeris Day in `year`. */
function ephemerisDay(year: number, mark: SeasonMark): number {
  const mean = horner((year - 2000) / 1000, MEAN[mark]);
  const t = (mean - J2000) / 36525;
  const w = (35999.373 * t - 2.47) * RAD;
  const dLambda = 1 + 0.0334 * Math.cos(w) + 0.0007 * Math.cos(2 * w);
  let s = 0;
  for (const [a, b, c] of TERMS) s += a * Math.cos((b + c * t) * RAD);
  return mean + (0.00001 * s) / dLambda;
}

/**
 * ΔT, Terrestrial Time less UT, in seconds, in `year`: Espenak and Meeus's
 * polynomial for 2005–2050 (NASA's Five Millennium Canon of Solar Eclipses,
 * 2006), held at its 2017 value, about 70 seconds, from then on, as JPL's
 * Horizons does, because the Earth's rotation has since kept closer to the
 * atomic clock than the polynomial foresaw and it runs ahead of what's
 * observed. Before 2005, where it's out of its range, it's off by under two
 * seconds as far back as the 1990s. Either way it's well inside Meeus's
 * minute, and unlike a table of observations it needs no updating.
 */
export function deltaT(year: number): number {
  const t = Math.min(year, 2017) - 2000;
  return 62.92 + 0.32217 * t + 0.005589 * t * t;
}

/** `mark`'s instant in `year`, to the whole millisecond, as a Date holds it. */
export function seasonInstant(year: number, mark: SeasonMark): Date {
  const jde = ephemerisDay(year, mark);
  return new Date(
    Math.round((jde - UNIX_EPOCH_JD) * DAY_MS - deltaT(year) * 1000),
  );
}

/** The year's equinoxes and solstices, in order. */
export function seasonsOf(year: number): SeasonEvent[] {
  return SEASON_MARKS.map((mark) => ({
    mark,
    instant: seasonInstant(year, mark),
  }));
}

/** Every equinox and solstice in `[start, end)`, in order. */
export function seasonsWithin(start: Date, end: Date): SeasonEvent[] {
  const events: SeasonEvent[] = [];
  // A mark falls in its own UTC year whatever the place: the earliest, the
  // March equinox, is never before the 19th, and the latest, the December
  // solstice, never after the 22nd.
  for (
    let year = start.getUTCFullYear();
    year <= end.getUTCFullYear();
    year++
  ) {
    for (const event of seasonsOf(year)) {
      if (start <= event.instant && event.instant < end) events.push(event);
    }
  }
  return events;
}
