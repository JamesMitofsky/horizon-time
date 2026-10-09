import type { APIRoute } from "astro";
import { SHARED_PATH } from "@/lib/routes";

// On-demand (serverless) — where a shared moment lived before it had a page
// of its own. Links to it are already out in chats, so it forwards to the
// moment's page with its query intact. Permanent, so a crawler re-fetching an
// old link's preview follows it to the new one.
export const prerender = false;

export const GET: APIRoute = ({ url, redirect }) =>
  redirect(`${SHARED_PATH}${url.search}`, 301);
