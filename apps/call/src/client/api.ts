// The Worker's HTTP routes, as the pages call them.

import type { IceServer, Role } from "../shared/protocol.ts";

export interface Me {
  user: { identity: string; name: string } | null;
  providers: ("github" | "google")[];
  devLogin: boolean;
}

export interface RoomStatus {
  locked: boolean;
  full: boolean;
  active: boolean;
  isHost: boolean;
}

export interface JoinGrant {
  token: string;
  iceServers: IceServer[];
  role: Role;
  name: string;
  participantId: string;
}

/** A refusal from the API, with its code (`full`, `locked`, `budget`, …). */
export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
  }
}

async function call<T>(
  path: string,
  init?: { method?: string; body?: object },
): Promise<T> {
  const res = await fetch(path, {
    method: init?.method ?? "GET",
    credentials: "same-origin",
    headers: init?.body ? { "Content-Type": "application/json" } : {},
    ...(init?.body ? { body: JSON.stringify(init.body) } : {}),
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new ApiError(res.status, json.error ?? String(res.status));
  return json;
}

export const fetchMe = () => call<Me>("/api/me");
export const devSignIn = (name: string) =>
  call<{ user: Me["user"] }>("/api/auth/dev", {
    method: "POST",
    body: { name },
  });
export const signOut = () => call("/api/auth/logout", { method: "POST" });
export const createRoom = () =>
  call<{ slug: string }>("/api/rooms", { method: "POST" });
export const roomStatus = (slug: string) =>
  call<RoomStatus>(`/api/rooms/${slug}`);
export const fetchToken = (
  slug: string,
  name: string | null,
  resuming = false,
) =>
  call<JoinGrant>(`/api/rooms/${slug}/token`, {
    method: "POST",
    body: { name, resuming },
  });

/** What to tell someone the API turned away, by its code. */
export const refusalText: Record<string, string> = {
  full: "This call is full: it holds 12 people.",
  locked: "The host has locked this call.",
  removed: "The host removed you from this call.",
  ended: "The host ended the call.",
  budget:
    "No new calls can start until next month: this month's video allowance is used up.",
  "not-found": "There's no call at this link. It may have expired.",
  "rate-limit": "Too many attempts. Wait a minute and try again.",
  closed: "This call has closed.",
  "not-a-host": "This account can't start calls. You can still join by a link.",
  lost: "The connection was lost and couldn't be restored.",
};
