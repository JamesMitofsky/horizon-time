import type { APIRoute } from "astro";
import { requestLocation } from "@/lib/request-location";

// On-demand (serverless) — the visitor's rough location, from their IP (see
// lib/request-location.ts). Lets the Horizon Time converter open on the
// reader's own sky without asking for the device's location.
export const prerender = false;

export const GET: APIRoute = ({ request }) => {
  const location = requestLocation(request);

  // The response differs per visitor, so no shared cache may keep it — a CDN
  // that did would hand one reader's location to the next.
  const headers = { "Cache-Control": "private, no-store" };

  if (!location) return new Response(null, { status: 204, headers });
  return Response.json(location, { headers });
};
