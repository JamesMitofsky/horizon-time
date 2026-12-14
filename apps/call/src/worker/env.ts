import type { Ledger } from "./ledger.ts";
import type { Room } from "./room.ts";

export interface Env {
  ROOMS: DurableObjectNamespace<Room>;
  LEDGER: DurableObjectNamespace<Ledger>;
  ASSETS: Fetcher;

  /** Realtime SFU API base, `https://rtc.live.cloudflare.com/v1`. */
  SFU_API_BASE: string;

  // Secrets (`wrangler secret put`, or `.dev.vars` locally).
  /** Signs join tokens, session and guest cookies, and OAuth state. */
  AUTH_SECRET: string;
  REALTIME_APP_ID: string;
  REALTIME_APP_SECRET: string;
  /** Without these, clients get STUN only: fine on a home network, but
   * restrictive networks can't connect (N-7). Production sets both. */
  TURN_KEY_ID?: string;
  TURN_KEY_API_TOKEN?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** Who may start calls: identities like `user:github:<numeric id>`,
   * separated by commas. Nobody, if unset. Signing in only says who someone
   * is, and traffic past the free tier is billed. */
  HOSTS?: string;
  /** "1" turns on `POST /api/auth/dev`, a sign-in without OAuth for local
   * development and the Worker tests. It also refuses any host but
   * localhost, so a stray production setting still can't sign anyone in. */
  DEV_LOGIN?: string;
}

/** The singleton that holds the month's egress, telemetry and limits. */
export const ledger = (env: Env) =>
  env.LEDGER.get(env.LEDGER.idFromName("global"));
