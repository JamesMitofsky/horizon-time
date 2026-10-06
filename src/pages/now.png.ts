import type { APIRoute } from "astro";
import { renderNowImage } from "@/lib/horizon-moment-image";
import { requestLocation } from "@/lib/request-location";
import { timeZoneAt } from "@/lib/time-zone-at";

// On-demand (serverless) — the link-preview image of every page with no moment
// of its own: Horizon Time now, where the request came from, the same first
// guess the now page makes from the IP. A preview is fetched once, by whoever
// builds it, and kept: the sender's phone for iMessage and WhatsApp, so it is
// the sender's sky, and a datacenter for Slack, Discord or X, so it is that
// datacenter's.
export const prerender = false;

export const GET: APIRoute = async ({ request }) => {
  const location = requestLocation(request);
  const timeZone =
    location && timeZoneAt(location.latitude, location.longitude);
  const png = await renderNowImage(
    new Date(),
    location && timeZone
      ? { latitude: location.latitude, longitude: location.longitude, timeZone }
      : null,
  );

  // Different for every place and every minute, so no shared cache may keep
  // it — a CDN that did would hand one fetcher's sky to the next.
  return new Response(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "private, no-store",
    },
  });
};
