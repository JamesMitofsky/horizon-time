import type { APIRoute } from "astro";

// On-demand (serverless) — the visitor's rough location, from the IP
// geolocation Vercel's edge attaches to every request that reaches a function.
// Lets the Horizon Time converter open on the reader's own sky without asking
// for the device's location; the IP is never sent anywhere Vercel isn't
// already. City-level at best, and wrong behind a VPN, so callers treat it as a
// default to be overridden rather than an answer.
export const prerender = false;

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

export const GET: APIRoute = ({ request }) => {
  const latitude = parseCoordinate(ipField(request, "latitude"), 90);
  const longitude = parseCoordinate(ipField(request, "longitude"), 180);

  // The response differs per visitor, so no shared cache may keep it — a CDN
  // that did would hand one reader's location to the next.
  const headers = { "Cache-Control": "private, no-store" };

  // Absent off Vercel (local dev, unless stood in for) and for addresses
  // Vercel can't place.
  if (latitude === null || longitude === null)
    return new Response(null, { status: 204, headers });

  // Vercel percent-encodes the city so non-ASCII names survive as a header.
  const rawCity = ipField(request, "city");
  let city: string | null = null;
  try {
    city = rawCity ? decodeURIComponent(rawCity) : null;
  } catch {
    city = null;
  }

  return Response.json({ latitude, longitude, city }, { headers });
};
