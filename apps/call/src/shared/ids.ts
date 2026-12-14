// Random identifiers. Every one comes from the platform's CSPRNG and is
// written in base64url, so it can sit in a URL path or a cookie unescaped.

/** Base64url without padding. */
export function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export function fromBase64url(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  const padded = text.replace(/-/g, "+").replace(/_/g, "/");
  try {
    const binary = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
    return Uint8Array.from(binary, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

export function randomId(bytes: number): string {
  return base64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

/** A room slug: 128 random bits, so a link can't be guessed (22 characters). */
export const newSlug = (): string => randomId(16);

export const isSlug = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_-]{22}$/.test(v);

/** A participant's ID within one call. Not secret: every client sees it. */
export const newParticipantId = (): string => randomId(9);

/** The secret that lets a reconnecting browser take back its participant. */
export const newResumeSecret = (): string => randomId(18);
