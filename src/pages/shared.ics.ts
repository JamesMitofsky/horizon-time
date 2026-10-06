import type { APIRoute } from "astro";
import { horizonMomentSearch, parseHorizonMoment } from "@/lib/horizon-moment";
import { momentIcs } from "@/lib/horizon-moment-calendar";
import { SHARED_PATH } from "@/lib/routes";

// On-demand (serverless) — a shared moment as a calendar file, which Apple
// Calendar, Outlook and the rest open to add it. Every moment is a different
// file, so none can be built ahead.
export const prerender = false;

export const GET: APIRoute = ({ url }) => {
  const moment = parseHorizonMoment(url.searchParams);
  if (!moment)
    return new Response("Not a Horizon Time moment", { status: 400 });

  // The event links back to the moment's page on this same origin.
  const pageUrl = new URL(`${SHARED_PATH}?${horizonMomentSearch(moment)}`, url)
    .href;

  // Nothing in the file is relative to today (its stamp only says when it was
  // made), so it is a pure function of the query and may be kept as long as
  // the deployment is. An attachment, so a desktop browser saves it rather
  // than showing its text; phones hand a calendar file to the calendar
  // either way.
  return new Response(momentIcs(moment, pageUrl, new Date()), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'attachment; filename="horizon-time.ics"',
      "Cache-Control": "public, max-age=3600, s-maxage=31536000",
    },
  });
};
