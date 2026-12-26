// The visitor's rough place, from the IP geolocation Cloudflare attaches to
// every request that reaches a Worker (`request.cf`). It answers the site's
// sky (apps/web's lib/viewer-location), which every page is drawn under and
// which asks `/api/approximate-location` where the reader is when the
// device hasn't said; the site answers the same question from Vercel's
// headers (apps/web's lib/request-location.ts), in the same shape. The IP
// is never sent anywhere Cloudflare isn't already. City-level at best, and
// wrong behind a VPN, so the sky treats it as a first guess.

export interface ApproximateLocation {
  latitude: number;
  longitude: number;
  city: string | null;
}

const coordinate = (value: unknown, limit: number): number | null => {
  if (typeof value !== "string" && typeof value !== "number") return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && Math.abs(n) <= limit ? n : null;
};

/** The request's rough place, or null where Cloudflare can't place it (and
 * under `wrangler dev`, whose `cf` is its own guess at the developer's). */
export function approximateLocation(
  request: Request,
): ApproximateLocation | null {
  // `Request.cf` is typed for outgoing requests too; one the Worker
  // receives carries the incoming properties.
  const cf = request.cf as IncomingRequestCfProperties | undefined;
  const latitude = coordinate(cf?.latitude, 90);
  const longitude = coordinate(cf?.longitude, 180);
  if (latitude === null || longitude === null) return null;
  // Unlike Vercel's header, `cf.city` is the name itself, not
  // percent-encoded.
  const city = cf?.city ? cf.city : null;
  return { latitude, longitude, city };
}

/** The header the Worker hands a room's WebSocket request on with, holding
 * the caller's place as JSON. Set by the Worker alone: a copy the browser
 * sent is replaced, so nobody can name someone else's sky for them. */
export const PLACE_HEADER = "X-Call-Place";

/** The request to forward to the room: the browser's, with its place, or
 * none, in `PLACE_HEADER`. */
export function withPlace(request: Request): Request {
  const forwarded = new Request(request);
  const place = approximateLocation(request);
  if (place) forwarded.headers.set(PLACE_HEADER, JSON.stringify(place));
  else forwarded.headers.delete(PLACE_HEADER);
  return forwarded;
}
