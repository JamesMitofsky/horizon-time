// The beta's password gate in front of making a call. It runs in the
// browser only, so it keeps a casual visitor out and nothing more: anyone
// who reads the bundle can get past it, and the Worker's routes stay open. Only the SHA-256 of the
// password is shipped, so the password itself isn't in the source.

const PASSWORD_SHA256 =
  "1e9f8a082792a20cad9bcacdcd16f10a98793e25d09822b257eb914b3bf72b34";
const KEY = "call.unlocked";

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

/** Whether this browser has entered the password before. */
export function unlocked(): boolean {
  try {
    return localStorage.getItem(KEY) === PASSWORD_SHA256;
  } catch {
    return false;
  }
}

/** Checks a password and, if it's right, remembers it in this browser. */
export async function unlock(password: string): Promise<boolean> {
  if ((await sha256(password.trim())) !== PASSWORD_SHA256) return false;
  try {
    localStorage.setItem(KEY, PASSWORD_SHA256);
  } catch {
    // Storage blocked: the gate opens for this page load only.
  }
  return true;
}
