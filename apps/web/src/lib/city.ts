/**
 * A city as the planner keeps and names it: a clock's place, chosen by name
 * (lib/cities). Apart from the search, which is the better part of a
 * megabyte, so the cards can name their cities before it has loaded.
 */

export interface City {
  name: string;
  /** ISO 3166 code: `US`. */
  country: string;
  /** The first-level division's abbreviation where it has one a reader
      knows (`UT`, `ON`), else empty. */
  region: string;
  latitude: number;
  longitude: number;
}

let countryNames: Intl.DisplayNames | null = null;

/** A country's name in the reader's language, from its code. */
export function countryName(code: string): string {
  try {
    countryNames ??= new Intl.DisplayNames(undefined, { type: "region" });
    return countryNames.of(code) ?? code;
  } catch {
    return code;
  }
}

/** Where a city is, after its name: `UT, United States`. */
export const cityRegion = ({
  region,
  country,
}: Pick<City, "region" | "country">) =>
  [region, countryName(country)].filter(Boolean).join(", ");
