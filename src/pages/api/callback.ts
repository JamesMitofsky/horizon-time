import type { APIRoute } from "astro";
import { z } from "zod";

// On-demand (serverless) — completes Decap's GitHub OAuth flow.
export const prerender = false;

const GitHubTokenResponseSchema = z.object({
  error: z.string().optional(),
  error_description: z.string().optional(),
  access_token: z.string().optional(),
});

const errorPage = (message: string, status = 400) =>
  new Response(
    `<!doctype html><html><head><meta charset="utf-8" /><title>Sign-in failed</title></head><body><p>Sign-in failed: ${message}</p></body></html>`,
    { status, headers: { "Content-Type": "text/html" } },
  );

export const GET: APIRoute = async ({ url }) => {
  const code = url.searchParams.get("code");
  if (!code) return errorPage("missing code");

  const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_id: process.env.GITHUB_OAUTH_CLIENT_ID,
      client_secret: process.env.GITHUB_OAUTH_CLIENT_SECRET,
      code,
    }),
  });

  if (!tokenRes.ok) {
    console.error(
      "GitHub OAuth HTTP error:",
      tokenRes.status,
      await tokenRes.text(),
    );
    return errorPage(`github http ${tokenRes.status}`, 502);
  }

  const parsed = GitHubTokenResponseSchema.safeParse(await tokenRes.json());
  if (!parsed.success) {
    console.error("GitHub OAuth response shape error:", parsed.error.message);
    return errorPage("unexpected response from github", 502);
  }
  const data = parsed.data;
  if (data.error || !data.access_token) {
    console.error("GitHub OAuth error:", data);
    return errorPage(data.error_description ?? data.error ?? "no access_token");
  }

  const content = JSON.stringify({
    token: data.access_token,
    provider: "github",
  });

  const html = `<!doctype html>
<html>
<head><meta charset="utf-8" /><title>Authorizing…</title></head>
<body>
<p id="status">Completing sign in…</p>
<script>
(function () {
  var statusEl = document.getElementById("status");
  if (!window.opener) {
    statusEl.textContent = "Sign-in complete. You can close this window.";
    return;
  }

  var handshakeInterval = null;
  var giveUpTimeout = null;

  function cleanup() {
    if (handshakeInterval) clearInterval(handshakeInterval);
    if (giveUpTimeout) clearTimeout(giveUpTimeout);
    window.removeEventListener("message", receive, false);
  }

  function receive(message) {
    if (typeof message.data !== "string") return;
    if (message.data !== "authorizing:github") return;
    cleanup();
    window.opener.postMessage(
      "authorization:github:success:" + ${JSON.stringify(content)},
      message.origin
    );
    setTimeout(function () { window.close(); }, 300);
  }

  window.addEventListener("message", receive, false);

  handshakeInterval = setInterval(function () {
    window.opener.postMessage("authorizing:github", "*");
  }, 100);

  giveUpTimeout = setTimeout(function () {
    cleanup();
    statusEl.textContent = "Sign-in didn't complete. Close this window and try again.";
  }, 10000);
})();
</script>
</body>
</html>`;

  return new Response(html, { headers: { "Content-Type": "text/html" } });
};
