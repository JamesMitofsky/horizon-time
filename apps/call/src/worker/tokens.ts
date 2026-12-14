// Signed tokens: HS256 JWTs made and checked with WebCrypto. One secret
// (AUTH_SECRET) signs every kind, so each carries a `use` claim and
// `verify` refuses a token minted for another use: a session cookie can't
// be replayed as a join token, or the reverse.

import { base64url, fromBase64url } from "../shared/ids.ts";

export type TokenUse = "join" | "session" | "guest" | "oauth";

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

export async function sign<T extends object>(
  secret: string,
  use: TokenUse,
  claims: T,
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
export async function verify<T extends object>(
  secret: string,
  use: TokenUse,
  token: string | null | undefined,
  now = Date.now(),
): Promise<(T & Claims) | null> {
  if (!token || token.length > 4096) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== HEADER) return null;
  const mac = fromBase64url(parts[2]!);
  if (!mac) return null;
  const ok = await crypto.subtle.verify(
    "HMAC",
    await key(secret),
    mac,
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
  );
  if (!ok) return null;
  const body = fromBase64url(parts[1]!);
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
  return claims as T & Claims;
}
