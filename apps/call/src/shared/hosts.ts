// Who may start calls. Anyone can sign in, and traffic past the free tier
// is billed, so the Worker checks this before it creates a room.

/** `hosts` is the `HOSTS` setting: identities separated by commas. Nobody
 * is on an empty or missing one. Local sign-in, which the Worker only
 * offers on localhost, needs no listing. */
export const mayHost = (hosts: string | undefined, identity: string) =>
  identity.startsWith("user:dev:") ||
  (hosts ?? "").split(",").some((h) => h.trim() === identity);
