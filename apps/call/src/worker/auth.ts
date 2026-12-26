// Optional sign-in with GitHub or Google (OAuth 2.0 authorization code flow
// with PKCE), the session cookie it leaves, and the guest cookie that gives
// a signed-out browser a stable identity: a guest's for the host's
// "remove", and a signed-out host's for owning the rooms it creates. No
// passwords and no email, so nothing here needs an email service.

import * as z from "zod/mini";
import { base64url, randomId } from "../shared/ids.ts";
import { cleanName } from "../shared/protocol.ts";
import type { Env } from "./env.ts";
import { sign, verify } from "./tokens.ts";

export const SESSION_TTL_S = 30 * 24 * 60 * 60;
const GUEST_TTL_S = 30 * 24 * 60 * 60;
const OAUTH_TTL_S = 10 * 60;

export type Provider = "github" | "google";

export interface User {
  /** `user:github:<numeric id>` or `user:google:<sub>`. */
  identity: string;
  name: string;
}

/* The providers' answers, checked as they come in. Read unchecked, a
   profile missing its ID made `user:github:undefined`, one identity shared
   by everyone it happened to. The display name is left unknown here and
   cleaned where it's used (`cleanName`). */
const GitHubProfile = z.object({
  id: z.int(),
  login: z.string().check(z.minLength(1)),
  name: z.unknown(),
});
const GoogleProfile = z.object({
  sub: z.string().check(z.minLength(1)),
  name: z.unknown(),
});
const TokenResponse = z.object({
  access_token: z.string().check(z.minLength(1)),
});

interface ProviderConfig {
  authorize: string;
  token: string;
  scope: string;
  clientId: (env: Env) => string | undefined;
  clientSecret: (env: Env) => string | undefined;
  profile: (accessToken: string) => Promise<User>;
}

const PROVIDERS: Record<Provider, ProviderConfig> = {
  // https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps
  github: {
    authorize: "https://github.com/login/oauth/authorize",
    token: "https://github.com/login/oauth/access_token",
    scope: "read:user",
    clientId: (env) => env.GITHUB_CLIENT_ID,
    clientSecret: (env) => env.GITHUB_CLIENT_SECRET,
    async profile(accessToken) {
      const res = await fetch("https://api.github.com/user", {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/vnd.github+json",
          // GitHub's API refuses requests without a User-Agent.
          "User-Agent": "call-worker",
        },
      });
      if (!res.ok) throw new Error(`GitHub profile ${res.status}`);
      const u = GitHubProfile.parse(await res.json());
      return {
        identity: `user:github:${u.id}`,
        name: cleanName(u.name) ?? u.login,
      };
    },
  },
  // https://accounts.google.com/.well-known/openid-configuration
  google: {
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    scope: "openid profile",
    clientId: (env) => env.GOOGLE_CLIENT_ID,
    clientSecret: (env) => env.GOOGLE_CLIENT_SECRET,
    async profile(accessToken) {
      const res = await fetch(
        "https://openidconnect.googleapis.com/v1/userinfo",
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        },
      );
      if (!res.ok) throw new Error(`Google profile ${res.status}`);
      const u = GoogleProfile.parse(await res.json());
      return {
        identity: `user:google:${u.sub}`,
        name: cleanName(u.name) ?? "Host",
      };
    },
  },
};

/* An own key only: `in` also finds what PROVIDERS inherits, so
   `/api/auth/constructor/start` passed as a provider, and threw on calling
   Object's constructor's `clientId`. */
export const isProvider = (v: string): v is Provider =>
  Object.hasOwn(PROVIDERS, v);

export const configuredProviders = (env: Env): Provider[] =>
  (Object.keys(PROVIDERS) as Provider[]).filter(
    (p) => PROVIDERS[p].clientId(env) && PROVIDERS[p].clientSecret(env),
  );

// ---- Cookies -----------------------------------------------------------

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("Cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq).trim() === name)
      return part.slice(eq + 1).trim();
  }
  return null;
}

export function cookie(
  request: Request,
  name: string,
  value: string,
  maxAge: number,
): string {
  // Secure everywhere but plain-HTTP localhost, where wrangler dev runs.
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

// ---- Sessions ----------------------------------------------------------

export async function currentUser(
  request: Request,
  env: Env,
): Promise<User | null> {
  const claims = await verify(
    env.AUTH_SECRET,
    "session",
    readCookie(request, "session"),
  );
  return claims ? { identity: claims.sub, name: claims.name } : null;
}

export async function sessionCookie(
  request: Request,
  env: Env,
  user: User,
): Promise<string> {
  const token = await sign(
    env.AUTH_SECRET,
    "session",
    { sub: user.identity, name: user.name },
    SESSION_TTL_S,
  );
  return cookie(request, "session", token, SESSION_TTL_S);
}

/** A signed-out browser's identity from its guest cookie, or null if it has
 * none. Reads only: it never hands out a cookie. */
export async function readGuestIdentity(
  request: Request,
  env: Env,
): Promise<string | null> {
  const claims = await verify(
    env.AUTH_SECRET,
    "guest",
    readCookie(request, "guest"),
  );
  return claims?.sub ?? null;
}

/** Who is asking: the signed-in user, or else the browser's guest identity,
 * with the cookie that keeps a new one. */
export async function requester(
  request: Request,
  env: Env,
): Promise<{ user: User | null; identity: string; setCookie: string | null }> {
  const user = await currentUser(request, env);
  if (user) return { user, identity: user.identity, setCookie: null };
  return { user: null, ...(await guestIdentity(request, env)) };
}

/** A signed-out browser's identity, from its guest cookie, or a new one with
 * the cookie that keeps it. */
export async function guestIdentity(
  request: Request,
  env: Env,
): Promise<{ identity: string; setCookie: string | null }> {
  const existing = await readGuestIdentity(request, env);
  if (existing) return { identity: existing, setCookie: null };
  const identity = `guest:${randomId(12)}`;
  const token = await sign(
    env.AUTH_SECRET,
    "guest",
    { sub: identity },
    GUEST_TTL_S,
  );
  return { identity, setCookie: cookie(request, "guest", token, GUEST_TTL_S) };
}

// ---- OAuth -------------------------------------------------------------

/** Only same-site paths, so the sign-in can't be turned into an open redirect. */
export const safeNext = (next: string | null): string =>
  next &&
  next.startsWith("/") &&
  !next.startsWith("//") &&
  !next.startsWith("/\\")
    ? next
    : "/";

async function challenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );
  return base64url(new Uint8Array(digest));
}

export async function startSignIn(
  request: Request,
  env: Env,
  provider: Provider,
): Promise<Response> {
  const cfg = PROVIDERS[provider];
  const clientId = cfg.clientId(env);
  if (!clientId || !cfg.clientSecret(env))
    return new Response("Provider not configured", { status: 404 });
  const url = new URL(request.url);
  const state = randomId(16);
  const verifier = randomId(32);
  const next = safeNext(url.searchParams.get("next"));
  const flow = await sign(
    env.AUTH_SECRET,
    "oauth",
    { state, verifier, provider, next },
    OAUTH_TTL_S,
  );
  const authorize = new URL(cfg.authorize);
  authorize.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: `${url.origin}/api/auth/${provider}/callback`,
    response_type: "code",
    scope: cfg.scope,
    state,
    code_challenge: await challenge(verifier),
    code_challenge_method: "S256",
  }).toString();
  return new Response(null, {
    status: 302,
    headers: {
      Location: authorize.toString(),
      "Set-Cookie": cookie(request, "oauth", flow, OAUTH_TTL_S),
    },
  });
}

export async function finishSignIn(
  request: Request,
  env: Env,
  provider: Provider,
): Promise<Response> {
  const cfg = PROVIDERS[provider];
  const clientId = cfg.clientId(env);
  const clientSecret = cfg.clientSecret(env);
  if (!clientId || !clientSecret)
    return new Response("Provider not configured", { status: 404 });
  const url = new URL(request.url);
  const flow = await verify(
    env.AUTH_SECRET,
    "oauth",
    readCookie(request, "oauth"),
  );
  const code = url.searchParams.get("code");
  if (
    !flow ||
    flow.provider !== provider ||
    flow.state !== url.searchParams.get("state") ||
    !code
  )
    return new Response("Sign-in expired or was tampered with. Try again.", {
      status: 400,
    });

  const tokenRes = await fetch(cfg.token, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      code_verifier: flow.verifier,
      redirect_uri: `${url.origin}/api/auth/${provider}/callback`,
      grant_type: "authorization_code",
    }),
  });
  const token = TokenResponse.safeParse(
    await tokenRes.json().catch(() => null),
  ).data;
  if (!tokenRes.ok || !token)
    return new Response("Sign-in failed at the provider.", { status: 502 });
  const user = await cfg.profile(token.access_token);

  const headers = new Headers({ Location: flow.next });
  headers.append("Set-Cookie", await sessionCookie(request, env, user));
  headers.append("Set-Cookie", cookie(request, "oauth", "", 0));
  return new Response(null, { status: 302, headers });
}
