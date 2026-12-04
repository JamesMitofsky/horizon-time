/**
 * The equinoxes and solstices as the planner's calendar marks them: on the
 * date each falls on in the planner's zone, named for the season it begins
 * in the place's hemisphere, and timed on its clock.
 */
import {
  isEquinox,
  seasonBegun,
  seasonsOf,
  type SeasonMark,
} from "@horizon-time/core/seasons";
import { zonedFields } from "@/lib/zoned-time";

export interface DayMark {
  /** E.g. `Spring equinox`, or `March equinox` where the hemisphere isn't
      known. */
  name: string;
  /** When it is on the zone's clock, e.g. `3:45 PM`. */
  time: string;
  /** Which symbol it's drawn with. */
  kind: "equinox" | "summerSolstice" | "winterSolstice" | "solstice";
}

const MONTH: Record<SeasonMark, string> = {
  marchEquinox: "March",
  juneSolstice: "June",
  septemberEquinox: "September",
  decemberSolstice: "December",
};

const capitalized = (word: string) => word[0].toUpperCase() + word.slice(1);

/**
 * The marks of `year` and the years either side, so a grid of weeks reaching
 * into the next or last year has them too, keyed by the date (`YYYY-MM-DD`)
 * each falls on in `timeZone`.
 */
export function seasonMarksAround(
  year: number,
  timeZone: string,
  latitude: number | null,
): Map<string, DayMark> {
  const marks = new Map<string, DayMark>();
  // Meeus's polynomials hold from 1000 to 3000, and before the planner has
  // a date its year is 0.
  if (!Number.isInteger(year) || year < 1001 || year > 2999 || !timeZone)
    return marks;
  for (const y of [year - 1, year, year + 1]) {
    for (const { mark, instant } of seasonsOf(y)) {
      const kind = isEquinox(mark) ? "equinox" : "solstice";
      const season = latitude === null ? null : seasonBegun(mark, latitude);
      marks.set(zonedFields(instant, timeZone).date, {
        name: `${season ? capitalized(season) : MONTH[mark]} ${kind}`,
        time: instant.toLocaleTimeString(undefined, {
          hour: "numeric",
          minute: "2-digit",
          timeZone,
        }),
        kind:
          kind === "equinox"
            ? "equinox"
            : season === "summer"
              ? "summerSolstice"
              : season === "winter"
                ? "winterSolstice"
                : "solstice",
      });
    }
  }
  return marks;
}
