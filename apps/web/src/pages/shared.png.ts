import type { APIRoute } from "astro";
import { momentDayLifetime, parseHorizonMoment } from "@/lib/horizon-moment";
import { renderMomentImage } from "@/lib/horizon-moment-image";

// On-demand (serverless) — the link-preview image for a shared Horizon Time
// moment. Every moment is a different image, so none can be built ahead.
export const prerender = false;

export const GET: APIRoute = async ({ url }) => {
  const moment = parseHorizonMoment(url.searchParams);
  if (!moment)
    return new Response("Not a Horizon Time moment", { status: 400 });

  // One instant for both the card's day and how long it may be kept, so the
  // two can't disagree across a midnight mid-request.
  const now = new Date();
  const png = await renderMomentImage(moment, now);

  // The card names the moment's day relative to today in the moment's zone —
  // `Tomorrow` turns into `Today` at midnight there — so nothing may keep it
  // past that midnight, the CDN included. Until then it is a pure function of
  // the query. In dev the design is what's being changed, so nothing may keep
  // it at all: a reload must show the latest edit.
  const secondsLeftToday = momentDayLifetime(moment, now);
  return new Response(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": import.meta.env.DEV
        ? "no-store"
        : `public, max-age=${secondsLeftToday}, s-maxage=${secondsLeftToday}`,
    },
  });
};
