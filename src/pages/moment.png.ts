import type { APIRoute } from "astro";
import { SHARED_IMAGE_PATH } from "@/lib/routes";

// On-demand (serverless) — the old address of a shared moment's preview image,
// which chat apps have cached against links already sent. Forwards there with
// its query intact; see moment.ts.
export const prerender = false;

export const GET: APIRoute = ({ url, redirect }) =>
  redirect(`${SHARED_IMAGE_PATH}${url.search}`, 301);
