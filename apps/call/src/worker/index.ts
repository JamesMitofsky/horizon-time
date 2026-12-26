// The Worker: optional sign-in, room creation, join tokens with TURN
// credentials, and the route to each room's Durable Object. Static assets
// are served before the Worker runs (wrangler.jsonc's `run_worker_first`
// sends only `/api/*` here), so page loads cost no Worker requests.

import * as z from "zod/mini";
import { isSlug, newParticipantId, newSlug } from "../shared/ids.ts";
import { cleanName, type IceServer, type Role } from "../shared/protocol.ts";
import {
  configuredProviders,
  cookie,
  currentUser,
  finishSignIn,
  isProvider,
  readGuestIdentity,
  requester,
  sessionCookie,
  startSignIn,
} from "./auth.ts";
import { ledger, type Env } from "./env.ts";
import { approximateLocation, withPlace } from "./location.ts";
import type { JoinClaims } from "./tokens.ts";
import { iceServers } from "./sfu.ts";
import { sign } from "./tokens.ts";

export { Ledger } from "./ledger.ts";
export { Room } from "./room.ts";

/** A join token is for joining: ten minutes to open the WebSocket (spec,
 * Security: Access control). Reconnects later in the call fetch another. */
const JOIN_TOKEN_TTL_S = 10 * 60;
/** TURN credentials outlive the longest call we expect, since they can't
 * be swapped on a live connection without `setConfiguration`. */
const TURN_TTL_S = 6 * 60 * 60;
const STUN_ONLY: IceServer[] = [{ urls: "stun:stun.cloudflare.com:3478" }];

// Abuse limits (spec, Security: Access control).
const ROOMS_PER_HOST_PER_HOUR = 20;
const TOKENS_PER_IP_PER_MINUTE = 30;

const json = (body: unknown, status = 200, headers?: HeadersInit): Response => {
  const h = new Headers(headers);
  h.set("Content-Type", "application/json");
  h.set("Cache-Control", "no-store");
  return new Response(JSON.stringify(body), { status, headers: h });
};

const error = (code: string, status: number): Response =>
  json({ error: code }, status);

/** Cookie-authenticated writes must come from our own pages: SameSite=Lax
 * already keeps cookies off cross-site POSTs, and this refuses the rest. */
const sameOrigin = (request: Request): boolean =>
  request.headers.get("Origin") === new URL(request.url).origin;

const isLocalhost = (request: Request): boolean => {
  const host = new URL(request.url).hostname;
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
};

/* What the routes read of a JSON body: a name, cleaned where it's used
   (`cleanName`), and whether a token is for a seat being resumed. A body
   that isn't JSON, or isn't an object, reads as neither. */
const RequestBody = z.object({
  name: z.unknown(),
  resuming: z.catch(z.boolean(), false),
});

async function body(request: Request): Promise<z.infer<typeof RequestBody>> {
  const v: unknown = await request.json().catch(() => null);
  return RequestBody.safeParse(v).data ?? { name: undefined, resuming: false };
}

const roomStub = (env: Env, slug: string) =>
  env.ROOMS.get(env.ROOMS.idFromName(slug));

async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  if (method === "POST" && !sameOrigin(request)) return error("origin", 403);

  if (path === "/api/me" && method === "GET") {
    return json({
      user: await currentUser(request, env),
      providers: configuredProviders(env),
      devLogin: env.DEV_LOGIN === "1" && isLocalhost(request),
    });
  }

  // Where the reader roughly is, for the sky every page is drawn under. It
  // differs per visitor, so nothing may keep it (`json` says no-store).
  if (path === "/api/approximate-location" && method === "GET") {
    const place = approximateLocation(request);
    return place
      ? json(place)
      : new Response(null, {
          status: 204,
          headers: { "Cache-Control": "no-store" },
        });
  }

  const auth = path.match(/^\/api\/auth\/([a-z]+)\/(start|callback)$/);
  if (auth && method === "GET") {
    const [, provider, step] = auth;
    if (provider === undefined || !isProvider(provider))
      return error("provider", 404);
    return step === "start"
      ? startSignIn(request, env, provider)
      : finishSignIn(request, env, provider);
  }

  if (path === "/api/auth/dev" && method === "POST") {
    if (env.DEV_LOGIN !== "1" || !isLocalhost(request))
      return error("not-found", 404);
    const name = cleanName((await body(request)).name);
    if (!name) return error("name", 400);
    const user = { identity: `user:dev:${encodeURIComponent(name)}`, name };
    return json({ user }, 200, {
      "Set-Cookie": await sessionCookie(request, env, user),
    });
  }

  if (path === "/api/auth/logout" && method === "POST") {
    return json({ ok: true }, 200, {
      "Set-Cookie": cookie(request, "session", "", 0),
    });
  }

  if (path === "/api/rooms" && method === "POST") {
    // Sign-in is optional: the beta's password gate, in the browser, is the
    // only gate on making a call. A signed-out host owns its rooms through
    // its guest cookie, so it's host only in the browser that made them.
    const { identity, setCookie: newGuest } = await requester(request, env);
    const setCookie = newGuest ? { "Set-Cookie": newGuest } : undefined;
    const allowed = await ledger(env).take(
      `create:${identity}`,
      ROOMS_PER_HOST_PER_HOUR,
      60 * 60_000,
    );
    if (!allowed) return error("rate-limit", 429);
    // 128 random bits can't collide in practice, but `create` refuses an
    // existing room rather than handing it to a second host, so check.
    for (let attempt = 0; attempt < 3; attempt++) {
      const slug = newSlug();
      if (await roomStub(env, slug).create(slug, identity))
        return json({ slug }, 201, setCookie);
    }
    return error("slug", 500);
  }

  const room = path.match(/^\/api\/rooms\/([^/]+)(\/token|\/ws)?$/);
  if (room) {
    const [, slug, sub] = room;
    if (!isSlug(slug)) return error("not-found", 404);
    const stub = roomStub(env, slug);

    // The caller's place goes with it, for the sky their tile is framed
    // in: the room never sees the request's `cf` itself.
    if (sub === "/ws" && method === "GET")
      return stub.fetch(withPlace(request));

    if (!sub && method === "GET") {
      const info = await stub.info();
      if (!info.exists) return error("not-found", 404);
      const identity =
        (await currentUser(request, env))?.identity ??
        (await readGuestIdentity(request, env));
      return json({
        locked: info.locked,
        full: info.full,
        active: info.active,
        isHost: identity !== null && identity === info.hostIdentity,
      });
    }

    if (sub === "/token" && method === "POST") {
      const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
      if (
        !(await ledger(env).take(
          `token:${ip}`,
          TOKENS_PER_IP_PER_MINUTE,
          60_000,
        ))
      )
        return error("rate-limit", 429);
      const info = await stub.info();
      if (!info.exists) return error("not-found", 404);
      const input = await body(request);
      // A participant reconnecting late in a call needs a fresh token for a
      // seat it still holds; the room checks its resume secret, so lock and
      // cap don't apply here.
      const { resuming } = input;

      const { user, identity, setCookie } = await requester(request, env);
      const role: Role = identity === info.hostIdentity ? "host" : "guest";
      const name = user?.name ?? cleanName(input.name);
      if (!name) return error("name", 400);

      if (!resuming) {
        if (info.locked && role !== "host") return error("locked", 403);
        if (info.full) return error("full", 403);
      }
      if (!info.active && (await ledger(env).budget()).state === "blocked")
        return error("budget", 503);

      const claims: JoinClaims = {
        room: slug,
        pid: newParticipantId(),
        idn: identity,
        name,
        role,
      };
      const token = await sign(
        env.AUTH_SECRET,
        "join",
        claims,
        JOIN_TOKEN_TTL_S,
      );
      const ice =
        env.TURN_KEY_ID && env.TURN_KEY_API_TOKEN
          ? await iceServers(
              env.SFU_API_BASE,
              env.TURN_KEY_ID,
              env.TURN_KEY_API_TOKEN,
              TURN_TTL_S,
            )
          : STUN_ONLY;
      return json(
        { token, iceServers: ice, role, name, participantId: claims.pid },
        200,
        setCookie ? { "Set-Cookie": setCookie } : undefined,
      );
    }
  }

  return error("not-found", 404);
}

export default {
  async fetch(request, env): Promise<Response> {
    if (!new URL(request.url).pathname.startsWith("/api/"))
      return env.ASSETS.fetch(request);
    try {
      return await handle(request, env);
    } catch (err) {
      console.error(err);
      return error("internal", 500);
    }
  },
} satisfies ExportedHandler<Env>;
