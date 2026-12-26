// Signed tokens: HS256 JWTs made and checked with WebCrypto. One secret
// (AUTH_SECRET) signs every kind, so each carries a `use` claim and
// `verify` refuses a token minted for another use: a session cookie can't
// be replayed as a join token, or the reverse.

import * as z from "zod/mini";
import { base64url, fromBase64url } from "../shared/ids.ts";
import type { Role } from "../shared/protocol.ts";

/** What a join token admits: one participant, once, to one room. */
export interface JoinClaims {
  room: string;
  /** Participant ID: fresh for every token. */
  pid: string;
  /** Identity: `user:<provider>:<id>` or `guest:<id>`. */
  idn: string;
  name: string;
  role: Role;
}

/** The claims each use of a token carries, so a token is read back as the
 * kind it was signed as: `verify(…, "join", …)` gives `JoinClaims`, and
 * `sign` can't be handed another use's. */
export interface TokenClaims {
  join: JoinClaims;
  /** A signed-in user. */
  session: { sub: string; name: string };
  /** A signed-out browser's identity. */
  guest: { sub: string };
  /** An OAuth sign-in under way, between leaving and coming back. */
  oauth: { state: string; verifier: string; provider: string; next: string };
}

export type TokenUse = keyof TokenClaims;

/** Each use's claims as a schema, annotated with its type so the two stay
 * in step. A token's payload is read through its use's schema even after
 * the MAC checks: one signed by an older build, before a claim was added,
 * is refused rather than read with that claim undefined. */
const CLAIMS: { [U in TokenUse]: z.ZodMiniType<TokenClaims[U]> } = {
  join: z.object({
    room: z.string(),
    pid: z.string(),
    idn: z.string(),
    name: z.string(),
    role: z.enum(["host", "guest"]),
  }),
  session: z.object({ sub: z.string(), name: z.string() }),
  guest: z.object({ sub: z.string() }),
  oauth: z.object({
    state: z.string(),
    verifier: z.string(),
    provider: z.string(),
    next: z.string(),
  }),
};

export interface Claims {
  use: TokenUse;
  iat: number;
  exp: number;
}

const HEADER = base64url(
  new TextEncoder().encode(JSON.stringify({ alg: "HS256", typ: "JWT" })),
);

const keys = new Map<string, Promise<CryptoKey>>();

function key(secret: string): Promise<CryptoKey> {
  let k = keys.get(secret);
  if (!k) {
    k = crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign", "verify"],
    );
    keys.set(secret, k);
  }
  return k;
}

export async function sign<U extends TokenUse>(
  secret: string,
  use: U,
  claims: TokenClaims[U],
  ttlSeconds: number,
  now = Date.now(),
): Promise<string> {
  const iat = Math.floor(now / 1000);
  const payload = base64url(
    new TextEncoder().encode(
      JSON.stringify({ ...claims, use, iat, exp: iat + ttlSeconds }),
    ),
  );
  const input = `${HEADER}.${payload}`;
  const mac = await crypto.subtle.sign(
    "HMAC",
    await key(secret),
    new TextEncoder().encode(input),
  );
  return `${input}.${base64url(new Uint8Array(mac))}`;
}

/** The token's claims, or null if it's malformed, forged, expired, or was
 * minted for another use. */
export async function verify<U extends TokenUse>(
  secret: string,
  use: U,
  token: string | null | undefined,
  now = Date.now(),
): Promise<(TokenClaims[U] & Claims) | null> {
  if (!token || token.length > 4096) return null;
  const [header, payload, signature, ...rest] = token.split(".");
  if (
    header !== HEADER ||
    payload === undefined ||
    signature === undefined ||
    rest.length > 0
  )
    return null;
  const mac = fromBase64url(signature);
  if (!mac) return null;
  const ok = await crypto.subtle.verify(
    "HMAC",
    await key(secret),
    mac,
    new TextEncoder().encode(`${header}.${payload}`),
  );
  if (!ok) return null;
  const body = fromBase64url(payload);
  if (!body) return null;
  let claims: unknown;
  try {
    claims = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return null;
  }
  const envelope = z
    .object({ use: z.literal(use), iat: z.number(), exp: z.number() })
    .safeParse(claims).data;
  if (!envelope || envelope.exp <= Math.floor(now / 1000)) return null;
  const own = CLAIMS[use].safeParse(claims).data;
  return own ? { ...own, ...envelope } : null;
}
