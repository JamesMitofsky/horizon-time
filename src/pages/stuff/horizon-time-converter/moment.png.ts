import type { APIRoute } from "astro";
import { parseHorizonMoment } from "@/lib/horizon-moment";
import { renderMomentImage } from "@/lib/horizon-moment-image";

// On-demand (serverless) — the link-preview image for a shared Horizon Time
// moment. Every moment is a different image, so none can be built ahead.
export const prerender = false;

export const GET: APIRoute = async ({ url }) => {
  const moment = parseHorizonMoment(url.searchParams);
  if (!moment)
    return new Response("Not a Horizon Time moment", { status: 400 });

  const png = await renderMomentImage(moment);
  return new Response(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      // The image is a pure function of the query, so the CDN may keep it for
      // as long as the deployment lives — Vercel's cache is scoped to one, so
      // a redesign can't be served stale from it. Browsers and chat apps get a
      // day, which a redesign can outlast. In dev the design is what's being
      // changed, so nothing may keep it: a reload must show the latest edit.
      "Cache-Control": import.meta.env.DEV
        ? "no-store"
        : "public, max-age=86400, s-maxage=31536000",
    },
  });
};
