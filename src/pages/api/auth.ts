import type { APIRoute } from "astro";

// On-demand (serverless) — kicks off Decap's GitHub OAuth flow.
export const prerender = false;

export const GET: APIRoute = () => {
  const params = new URLSearchParams({
    client_id: process.env.GITHUB_OAUTH_CLIENT_ID ?? "",
    scope: "repo,user",
  });
  return new Response(null, {
    status: 302,
    headers: { Location: `https://github.com/login/oauth/authorize?${params}` },
  });
};
