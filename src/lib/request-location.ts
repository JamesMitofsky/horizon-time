/**
 * Where a request came from, from the IP geolocation Vercel's edge attaches to
 * every request that reaches a function. The IP is never sent anywhere Vercel
 * isn't already. City-level at best, and wrong behind a VPN, so whatever reads
 * it treats it as a first guess rather than an answer.
 *
 * Server-only.
 */

const parseCoordinate = (value: string | null, limit: number) => {
  if (value === null || value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && Math.abs(n) <= limit ? n : null;
};

type IpField = "latitude" | "longitude" | "city";

/* Off Vercel no request carries these headers, so under `astro dev` the same
   three values can come from `.env` instead (see `.env.example`): a stand-in
   place, for working on the pages as a located reader sees them. A real header
   still wins wherever there is one. The stand-in is read only behind
   `import.meta.env.DEV`, which a production build folds to false, so neither
   the code nor whatever a local `.env` holds ships. */
const ipField = (request: Request, field: IpField): string | null => {
  const header = request.headers.get(`x-vercel-ip-${field}`);
  if (header !== null || !import.meta.env.DEV) return header;
  const standIn = {
    latitude: import.meta.env.DEV_IP_LATITUDE,
    longitude: import.meta.env.DEV_IP_LONGITUDE,
    city: import.meta.env.DEV_IP_CITY,
  }[field];
  return standIn ?? null;
};

export interface RequestLocation {
  latitude: number;
  longitude: number;
  city: string | null;
}

/** The request's rough place, or null off Vercel (local dev, unless stood in
    for) and for addresses Vercel can't place. */
export function requestLocation(request: Request): RequestLocation | null {
  const latitude = parseCoordinate(ipField(request, "latitude"), 90);
  const longitude = parseCoordinate(ipField(request, "longitude"), 180);
  if (latitude === null || longitude === null) return null;

  // Vercel percent-encodes the city so non-ASCII names survive as a header.
  const rawCity = ipField(request, "city");
  let city: string | null = null;
  try {
    city = rawCity ? decodeURIComponent(rawCity) : null;
  } catch {
    city = null;
  }

  return { latitude, longitude, city };
}
