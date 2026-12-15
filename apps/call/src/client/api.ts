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

type Fields = Partial<Record<string, unknown>>;

const isObject = (v: unknown): v is Fields =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === "string";
const isBoolean = (v: unknown): v is boolean => typeof v === "boolean";
const isRole = (v: unknown): v is Role => v === "host" || v === "guest";

function isIceServer(v: unknown): v is IceServer {
  if (!isObject(v)) return false;
  const { urls, username, credential } = v;
  return (
    (isString(urls) || (Array.isArray(urls) && urls.every(isString))) &&
    (username === undefined || isString(username)) &&
    (credential === undefined || isString(credential))
  );
}

const isProviderName = (v: unknown): v is "github" | "google" =>
  v === "github" || v === "google";

function asMe({ user, providers, devLogin }: Fields): Me | null {
  const signedIn =
    user === null
      ? null
      : isObject(user) && isString(user.identity) && isString(user.name)
        ? { identity: user.identity, name: user.name }
        : undefined;
  return signedIn !== undefined &&
    Array.isArray(providers) &&
    providers.every(isProviderName) &&
    isBoolean(devLogin)
    ? { user: signedIn, providers, devLogin }
    : null;
}

function asRoomStatus(v: Fields): RoomStatus | null {
  const { locked, full, active, isHost } = v;
  return isBoolean(locked) &&
    isBoolean(full) &&
    isBoolean(active) &&
    isBoolean(isHost)
    ? { locked, full, active, isHost }
    : null;
}

function asJoinGrant(v: Fields): JoinGrant | null {
  const { token, iceServers, role, name, participantId } = v;
  return isString(token) &&
    Array.isArray(iceServers) &&
    iceServers.every(isIceServer) &&
    isRole(role) &&
    isString(name) &&
    isString(participantId)
    ? { token, iceServers, role, name, participantId }
    : null;
}

const asCreated = ({ slug }: Fields) => (isString(slug) ? { slug } : null);

/**
 * One of the Worker's routes. Its answer is read as `read` says it should
 * be, and anything else (a page that isn't JSON, from a proxy or a
 * misrouted request, or JSON of another shape) is a refusal like any other,
 * rather than an object whose fields are silently undefined.
 */
async function call<T>(
  path: string,
  read: (json: Fields) => T | null,
  init?: { method?: string; body?: object },
): Promise<T> {
  const res = await fetch(path, {
    method: init?.method ?? "GET",
    credentials: "same-origin",
    headers: init?.body ? { "Content-Type": "application/json" } : {},
    ...(init?.body ? { body: JSON.stringify(init.body) } : {}),
  });
  const json: unknown = await res.json().catch(() => null);
  const fields = isObject(json) ? json : {};
  if (!res.ok) {
    const { error } = fields;
    throw new ApiError(
      res.status,
      isString(error) ? error : String(res.status),
    );
  }
  const value = read(fields);
  if (value === null) throw new ApiError(res.status, "malformed");
  return value;
}

export const fetchMe = () => call("/api/me", asMe);
export const createRoom = () =>
  call("/api/rooms", asCreated, { method: "POST" });
export const roomStatus = (slug: string) =>
  call(`/api/rooms/${slug}`, asRoomStatus);
export const fetchToken = (
  slug: string,
  name: string | null,
  resuming = false,
) =>
  call(`/api/rooms/${slug}/token`, asJoinGrant, {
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
  lost: "The connection was lost and couldn't be restored.",
};
