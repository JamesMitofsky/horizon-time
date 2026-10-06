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

export const GET: APIRoute = ({ request }) => {
  const latitude = parseCoordinate(
    request.headers.get("x-vercel-ip-latitude"),
    90,
  );
  const longitude = parseCoordinate(
    request.headers.get("x-vercel-ip-longitude"),
    180,
  );

  // The response differs per visitor, so no shared cache may keep it — a CDN
  // that did would hand one reader's location to the next.
  const headers = { "Cache-Control": "private, no-store" };

  // Absent off Vercel (local dev) and for addresses Vercel can't place.
  if (latitude === null || longitude === null)
    return new Response(null, { status: 204, headers });

  // Vercel percent-encodes the city so non-ASCII names survive as a header.
  const rawCity = request.headers.get("x-vercel-ip-city");
  let city: string | null = null;
  try {
    city = rawCity ? decodeURIComponent(rawCity) : null;
  } catch {
    city = null;
  }

  return Response.json({ latitude, longitude, city }, { headers });
};
