/**
 * Every time zone the browser knows, named as a reader looks for one: by its
 * city, under the region it is in — `Buenos Aires, Argentina` under
 * `America` — rather than by its IANA name.
 *
 * Browser-only in practice, as it lists what the reader's own `Intl` can
 * read a time in: a zone it lists is one a shared link can name.
 */
import { isTimeZone } from "./zoned-time";

export interface TimeZoneChoice {
  /** The IANA name, as a link carries it. */
  zone: string;
  /** The city it is named for, and where that is: `Buenos Aires, Argentina`. */
  name: string;
}

export interface TimeZoneRegion {
  region: string;
  choices: TimeZoneChoice[];
}

/** A zone's city, then the places that hold it, nearest first —
    `America/Argentina/Buenos_Aires` as `Buenos Aires, Argentina`. A zone not
    named for a city (`UTC`) is named as it is. */
export function timeZoneName(zone: string): string {
  const [, ...places] = zone.split("/");
  const parts = places.length ? places.reverse() : [zone];
  return parts.map((part) => part.replace(/_/g, " ")).join(", ");
}

/** The zones a reader can choose from, grouped by region and sorted by name.
    UTC heads the list, where the runtime knows it, since a time set by no
    place's clock is often the one people agree on; V8 leaves it out of
    `supportedValuesOf`, though it reads times in it. Empty where the runtime
    can't list its zones (before Safari 15.4). */
export function timeZoneRegions(): TimeZoneRegion[] {
  let zones: string[];
  try {
    zones = Intl.supportedValuesOf("timeZone");
  } catch {
    return [];
  }
  if (isTimeZone("UTC") && !zones.includes("UTC")) zones = ["UTC", ...zones];
  /* Zones not named for a region (`UTC`, and in some runtimes a few more)
     are grouped first, under the one most people look for. */
  const regions = new Map<string, TimeZoneChoice[]>([["UTC", []]]);
  for (const zone of zones) {
    const slash = zone.indexOf("/");
    const region = slash === -1 ? "UTC" : zone.slice(0, slash);
    let choices = regions.get(region);
    if (!choices) regions.set(region, (choices = []));
    choices.push({ zone, name: timeZoneName(zone) });
  }
  return [...regions]
    .filter(([, choices]) => choices.length)
    .map(([region, choices]) => ({
      region,
      choices: choices.sort((a, b) => a.name.localeCompare(b.name)),
    }));
}
