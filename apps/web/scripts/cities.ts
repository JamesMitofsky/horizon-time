/**
 * The cities the planner's search looks through, written from the
 * `all-the-cities` package (GeoNames' cities of 1,000 people or more, under
 * CC BY 4.0) into the trimmed file the browser downloads,
 * `src/data/cities.json`.
 *
 *   node scripts/cities.ts           # rewrite the file
 *   node scripts/cities.ts --check   # fail if it's out of date (pnpm check)
 *
 * The package itself is 6 MB of protocol buffers and fields the planner never
 * reads, so it stays a dev dependency, and only what a search shows ships:
 * each city as `[name, country, region, latitude, longitude]`, one per line
 * so a change to the data reviews as a diff.
 *
 * - Most populous first, so a search can take its first matches in order and
 *   have the likeliest ones: `Paris` is France's before Texas's.
 * - `region` is the first-level division's code only where it is letters
 *   (`UT`, `ENG`, `ZH`), which a reader can recognise. GeoNames numbers the
 *   divisions of most countries (`08`), which says nothing, so those are left
 *   empty — except Canada's and Australia's, whose numbers are spelt here as
 *   the abbreviations their readers know (`ON`, `NSW`).
 * - Coordinates to two decimals, about a kilometre, as the planner holds
 *   every place (lib/coordinates).
 * - Places GeoNames marks as abandoned, destroyed or historical are left out:
 *   nobody plans a meeting in them.
 * - No zone: the browser names it from the coordinates with the lookup it
 *   already loads for the reader's own place (lib/time-zone-at), so the file
 *   doesn't carry 135,000 copies of a few hundred names.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

interface PackageCity {
  cityId: number;
  name: string;
  country: string;
  featureCode: string;
  adminCode: string;
  population: number;
  loc: { coordinates: [number, number] };
}

const OUT = fileURLToPath(new URL("../src/data/cities.json", import.meta.url));

/** GeoNames feature codes for places that no longer stand as towns. */
const GONE = new Set(["PPLH", "PPLQ", "PPLW", "PPLCH"]);

/** GeoNames' numbered first-level divisions, as their own abbreviations. */
const NUMBERED_REGIONS: Record<string, Record<string, string>> = {
  CA: {
    "01": "AB",
    "02": "BC",
    "03": "MB",
    "04": "NB",
    "05": "NL",
    "07": "NS",
    "08": "ON",
    "09": "PE",
    "10": "QC",
    "11": "SK",
    "12": "YT",
    "13": "NT",
    "14": "NU",
  },
  AU: {
    "01": "ACT",
    "02": "NSW",
    "03": "NT",
    "04": "QLD",
    "05": "SA",
    "06": "TAS",
    "07": "VIC",
    "08": "WA",
  },
};

const regionOf = (country: string, code: string) =>
  NUMBERED_REGIONS[country]?.[code] ?? (/^[A-Z]{2,3}$/.test(code) ? code : "");

const round = (n: number) => Math.round(n * 100) / 100;

function serialize(): string {
  const cities: PackageCity[] = createRequire(import.meta.url)(
    "all-the-cities",
  );
  const rows = cities
    .filter((city) => city.name && !GONE.has(city.featureCode))
    .sort(
      (a, b) =>
        (b.population || 0) - (a.population || 0) || a.cityId - b.cityId,
    )
    .map(({ name, country, adminCode, loc }) =>
      JSON.stringify([
        name,
        country,
        regionOf(country, adminCode),
        round(loc.coordinates[1]),
        round(loc.coordinates[0]),
      ]),
    );
  return `[\n${rows.join(",\n")}\n]\n`;
}

const expected = serialize();
if (process.argv.includes("--check")) {
  let current: string | undefined;
  try {
    current = readFileSync(OUT, "utf8");
  } catch {
    current = undefined;
  }
  if (current !== expected) {
    console.error(
      "src/data/cities.json is out of date with the all-the-cities package.\n" +
        "Run `pnpm --filter @horizon-time/web cities` and commit the result.",
    );
    process.exit(1);
  }
  console.log("City data is up to date.");
} else {
  writeFileSync(OUT, expected);
  console.log(`Wrote ${OUT}`);
}
