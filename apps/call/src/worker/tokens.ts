// Signed tokens: HS256 JWTs made and checked with WebCrypto. One secret
// (AUTH_SECRET) signs every kind, so each carries a `use` claim and
// `verify` refuses a token minted for another use: a session cookie can't
// be replayed as a join token, or the reverse.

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
  if (typeof claims !== "object" || claims === null) return null;
  const c = claims as Partial<Claims>;
  if (c.use !== use || typeof c.exp !== "number") return null;
  if (c.exp <= Math.floor(now / 1000)) return null;
  // Sound because the MAC checked: only `sign` writes a payload, and it
  // writes `use`'s own claims, which `use` matching says these are.
  return claims as TokenClaims[U] & Claims;
}
