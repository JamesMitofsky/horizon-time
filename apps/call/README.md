# Call

Browser video calls for up to 12 people: a link opens the call, guests need
no account, and the host signs in with GitHub or Google. Media goes through
Cloudflare Realtime's SFU; signaling runs on Workers and Durable Objects,
all on free tiers. The specification is in
[`docs/beta-spec.md`](docs/beta-spec.md), and how it's built is in
[`AGENTS.md`](AGENTS.md).

During the beta, starting a call needs a password checked in the browser
(`src/client/gate.ts`); joining by a call's link doesn't. It keeps the app
out of casual view and doesn't protect the API.

## Local development

From the repository root, `pnpm install` once. Then in `apps/call/`:

```bash
cp .dev.vars.example .dev.vars   # and fill it in
pnpm dev                         # http://localhost:5173
```

`.dev.vars` needs `AUTH_SECRET` and a Realtime SFU app's `REALTIME_APP_ID`
and `REALTIME_APP_SECRET` (dashboard: **Realtime** > **Serverless SFU**;
make a separate app for development). With `DEV_LOGIN=1`, the home page
offers a local sign-in without OAuth. A TURN key is optional locally.

| Command               | What it does                                               |
| --------------------- | ---------------------------------------------------------- |
| `pnpm test`           | The shared rules, under Node                               |
| `pnpm typecheck`      | The Worker, the client and the tests                       |
| `pnpm build`          | The client into `dist/client`, and a dry-run Worker bundle |
| `pnpm test:worker`    | The Worker and its Durable Objects against a fake SFU      |
| `pnpm test:e2e`       | The client in headless Chromium with fake camera and mic   |
| `pnpm test:live`      | Real calls through Cloudflare, on `.dev.vars`' credentials |
| `pnpm deploy`         | Build and deploy production                                |
| `pnpm deploy:staging` | Build and deploy staging (`call-staging`)                  |

## Deploying

Each environment (production, staging) needs its own Realtime SFU app and
its own secrets. In the Cloudflare dashboard:

1. **Realtime** > **Serverless SFU**: create an app; keep its App ID and
   App Secret.
2. **Realtime** > **TURN Server**: create a TURN key; keep its ID and
   secret (shown once).
3. OAuth apps, with these callback URLs on the Worker's `workers.dev`
   hostname:
   - GitHub (Settings > Developer settings > OAuth Apps):
     `https://<worker>.workers.dev/api/auth/github/callback`
   - Google (Cloud Console > Credentials > OAuth client, web application):
     `https://<worker>.workers.dev/api/auth/google/callback`

Then set the secrets and deploy:

```bash
for s in AUTH_SECRET REALTIME_APP_ID REALTIME_APP_SECRET TURN_KEY_ID TURN_KEY_API_TOKEN \
         GITHUB_CLIENT_ID GITHUB_CLIENT_SECRET GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET HOSTS; do
  pnpm wrangler secret put "$s" --env ""      # --env staging for staging
done
pnpm deploy
```

`HOSTS` lists who may start calls, as `user:github:<numeric id>` separated
by commas (`gh api user --jq .id` prints yours). Without it nobody can, since
anyone can sign in and traffic past the free tier is billed.

Never set `DEV_LOGIN` in a deployed environment. The Worker refuses it on
any host but localhost anyway.

## The free tier

Realtime's 1,000 GB a month (SFU and TURN together) is the limit that
binds: about 20 GB per full 12-person room-hour, so roughly 50 full
room-hours. The service counts egress from client stats and stops starting
new calls at 900 GB; past 720 GB new calls start on the Economy profile.
Calls in progress always continue. Check the count against Cloudflare's
dashboard weekly, since Cloudflare's meter is the one that bills.
