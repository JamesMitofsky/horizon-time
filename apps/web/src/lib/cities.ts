/**
 * The world's cities, for the planner to find a place by name: every place
 * of 1,000 people or more, from GeoNames (written into `src/data/cities.json`
 * by `scripts/cities.ts`), searched in the browser.
 *
 * The file is a megabyte or so over the wire, and this module carries the
 * zone lookup's map, none of which the planner's first paint has a use for.
 * So the module is imported on demand, once the page has finished loading
 * (lib/after-page-load), and `loadCities` is called then, so the file is
 * usually here before anyone types — and at once by a search that finds it
 * missing. Both share one request, kept as a module is; a failed one is
 * forgotten, so the next search tries again.
 */
import citiesUrl from "@/data/cities.json?url";
import type { HorizonCoordinates } from "@horizon-time/core";
import { countryName, type City } from "@/lib/city";
import { timeZoneAt } from "@/lib/time-zone-at";
import { canonicalTimeZone } from "@/lib/zoned-time";

/** A city found by a search, with the zone its clock keeps. */
export interface CityMatch extends City {
  zone: string;
}

type Row = [string, string, string, number, number];

export interface CityIndex {
  rows: Row[];
  /** Each row's name as searches compare it (`normalized`). */
  names: string[];
}

/** Text as a search compares it: case, accents and punctuation dropped, so
    `sao paulo` finds São Paulo and `saint etienne` Saint-Étienne. */
export const normalized = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

let loading: Promise<CityIndex> | null = null;

/** The cities, fetched and indexed once. */
export function loadCities(): Promise<CityIndex> {
  loading ??= fetch(citiesUrl, { priority: "low" } as RequestInit)
    .then((response) => {
      if (!response.ok) throw new Error(`cities: ${response.status}`);
      return response.json() as Promise<Row[]>;
    })
    .then((rows) => ({ rows, names: rows.map(([name]) => normalized(name)) }))
    .catch((error: unknown) => {
      loading = null;
      throw error;
    });
  return loading;
}

const cityOf = ([name, country, region, latitude, longitude]: Row): City => ({
  name,
  country,
  region,
  latitude,
  longitude,
});

/** A city with its zone, or null where the lookup knows none (at sea, or a
    zone this runtime's `Intl` doesn't). */
function withZone(city: City): CityMatch | null {
  const found = timeZoneAt(city.latitude, city.longitude);
  const zone = found && canonicalTimeZone(found);
  return zone ? { ...city, zone } : null;
}

/** The names of the regions the file abbreviates where readers are likely
    to type them out instead: the states and provinces of the United States,
    Canada and Australia. */
const REGION_NAMES: Record<string, Record<string, string>> = {
  US: {
    AL: "Alabama",
    AK: "Alaska",
    AZ: "Arizona",
    AR: "Arkansas",
    CA: "California",
    CO: "Colorado",
    CT: "Connecticut",
    DE: "Delaware",
    DC: "District of Columbia",
    FL: "Florida",
    GA: "Georgia",
    HI: "Hawaii",
    ID: "Idaho",
    IL: "Illinois",
    IN: "Indiana",
    IA: "Iowa",
    KS: "Kansas",
    KY: "Kentucky",
    LA: "Louisiana",
    ME: "Maine",
    MD: "Maryland",
    MA: "Massachusetts",
    MI: "Michigan",
    MN: "Minnesota",
    MS: "Mississippi",
    MO: "Missouri",
    MT: "Montana",
    NE: "Nebraska",
    NV: "Nevada",
    NH: "New Hampshire",
    NJ: "New Jersey",
    NM: "New Mexico",
    NY: "New York",
    NC: "North Carolina",
    ND: "North Dakota",
    OH: "Ohio",
    OK: "Oklahoma",
    OR: "Oregon",
    PA: "Pennsylvania",
    RI: "Rhode Island",
    SC: "South Carolina",
    SD: "South Dakota",
    TN: "Tennessee",
    TX: "Texas",
    UT: "Utah",
    VT: "Vermont",
    VA: "Virginia",
    WA: "Washington",
    WV: "West Virginia",
    WI: "Wisconsin",
    WY: "Wyoming",
  },
  CA: {
    AB: "Alberta",
    BC: "British Columbia",
    MB: "Manitoba",
    NB: "New Brunswick",
    NL: "Newfoundland and Labrador",
    NS: "Nova Scotia",
    NT: "Northwest Territories",
    NU: "Nunavut",
    ON: "Ontario",
    PE: "Prince Edward Island",
    QC: "Quebec",
    SK: "Saskatchewan",
    YT: "Yukon",
  },
  AU: {
    ACT: "Australian Capital Territory",
    NSW: "New South Wales",
    NT: "Northern Territory",
    QLD: "Queensland",
    SA: "South Australia",
    TAS: "Tasmania",
    VIC: "Victoria",
    WA: "Western Australia",
  },
};

/** Whether the words after a comma in a search name a city's whereabouts:
    each must begin its region's code or a word of its region's name, its
    country's code, or a word of its country's name — `springfield, il`,
    `paris, texas`, `paris, fr`, `york, united kingdom`. */
function inPlace(row: Row, words: string[]): boolean {
  const [, country, region] = row;
  const names = [
    region.toLowerCase(),
    country.toLowerCase(),
    ...normalized(REGION_NAMES[country]?.[region] ?? "").split(" "),
    ...normalized(countryName(country)).split(" "),
  ].filter(Boolean);
  return words.every((word) => names.some((name) => name.startsWith(word)));
}

/**
 * The cities a search names, likeliest first, at most `limit` of them: those
 * named exactly what was typed, then those whose names begin with it, then
 * those with a later word that does (`york` finds New York), each in order of
 * size. Text after a comma narrows by region or country.
 */
export function searchCities(
  index: CityIndex,
  query: string,
  limit = 8,
): CityMatch[] {
  const [namePart, ...placeParts] = query.split(",");
  const name = normalized(namePart);
  if (!name) return [];
  const place = normalized(placeParts.join(" ")).split(" ").filter(Boolean);

  const tiers: number[][] = [[], [], []];
  const word = ` ${name}`;
  for (let i = 0; i < index.names.length; i++) {
    const candidate = index.names[i];
    const tier =
      candidate === name
        ? 0
        : candidate.startsWith(name)
          ? 1
          : candidate.includes(word)
            ? 2
            : -1;
    if (tier < 0 || tiers[tier].length >= limit) continue;
    if (place.length && !inPlace(index.rows[i], place)) continue;
    tiers[tier].push(i);
    // The rows run largest first, so once the best tier is full nothing
    // later can displace it.
    if (tiers[0].length >= limit) break;
  }

  const matches: CityMatch[] = [];
  for (const i of tiers.flat()) {
    const match = withZone(cityOf(index.rows[i]));
    if (match) matches.push(match);
    if (matches.length >= limit) break;
  }
  return matches;
}

/** How far apart two places are, in degrees along the ground — near enough
    over the short distances it is used to compare. */
const separation = (a: HorizonCoordinates, b: HorizonCoordinates) =>
  Math.hypot(
    a.latitude - b.latitude,
    (a.longitude - b.longitude) * Math.cos((a.latitude * Math.PI) / 180),
  );

/** About 25 km: as far as a place can be from a city and still be named
    for it. */
const NEAR_DEGREES = 0.25;

/** The city a place is in or beside, to name it by, or null where none is
    near: the largest within a few kilometres, else simply the nearest. */
export function cityNear(
  index: CityIndex,
  place: HorizonCoordinates,
): City | null {
  let nearest: Row | null = null;
  let nearestBy = NEAR_DEGREES;
  for (const row of index.rows) {
    const by = separation(place, { latitude: row[3], longitude: row[4] });
    // Rows run largest first, so the first within a few kilometres is the
    // city the place belongs to, not a suburb beside it.
    if (by < 0.05) return cityOf(row);
    if (by < nearestBy) {
      nearest = row;
      nearestBy = by;
    }
  }
  return nearest && cityOf(nearest);
}

/** The likeliest city a zone was named for, for a zone kept before places
    were (kept-time-zones.ts): the largest city called what the zone's name
    ends in — `America/Los_Angeles`'s Los Angeles — that keeps that zone. */
export function cityOfZone(index: CityIndex, zone: string): CityMatch | null {
  const name = normalized(zone.split("/").pop()!.replace(/_/g, " "));
  for (let i = 0; i < index.names.length; i++) {
    if (index.names[i] !== name) continue;
    const match = withZone(cityOf(index.rows[i]));
    if (match?.zone === canonicalTimeZone(zone)) return match;
  }
  return null;
}
