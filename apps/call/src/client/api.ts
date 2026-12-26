// The Worker's HTTP routes, as the pages call them.

import * as z from "zod/mini";
import { IceServerSchema } from "../shared/protocol.ts";

/* Each route's answer, checked as it comes in: the types are the schemas',
   so what the pages read is what was checked. */

const MeSchema = z.object({
  user: z.nullable(z.object({ identity: z.string(), name: z.string() })),
  providers: z.array(z.enum(["github", "google"])),
  devLogin: z.boolean(),
});
export type Me = z.infer<typeof MeSchema>;

const RoomStatusSchema = z.object({
  locked: z.boolean(),
  full: z.boolean(),
  active: z.boolean(),
  isHost: z.boolean(),
});
export type RoomStatus = z.infer<typeof RoomStatusSchema>;

const JoinGrantSchema = z.object({
  token: z.string(),
  iceServers: z.array(IceServerSchema),
  role: z.enum(["host", "guest"]),
  name: z.string(),
  participantId: z.string(),
});
export type JoinGrant = z.infer<typeof JoinGrantSchema>;

const CreatedSchema = z.object({ slug: z.string() });

const Refusal = z.object({ error: z.string() });

/** A refusal from the API, with its code (`full`, `locked`, `budget`, …). */
export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
  }
}

/**
 * One of the Worker's routes. Its answer is read as `read` says it should
 * be, and anything else (a page that isn't JSON, from a proxy or a
 * misrouted request, or JSON of another shape) is a refusal like any other,
 * rather than an object whose fields are silently undefined.
 */
async function call<S extends z.ZodMiniType>(
  path: string,
  schema: S,
  init?: { method?: string; body?: object },
): Promise<z.output<S>> {
  const res = await fetch(path, {
    method: init?.method ?? "GET",
    credentials: "same-origin",
    headers: init?.body ? { "Content-Type": "application/json" } : {},
    ...(init?.body ? { body: JSON.stringify(init.body) } : {}),
  });
  const json: unknown = await res.json().catch(() => null);
  if (!res.ok)
    throw new ApiError(
      res.status,
      Refusal.safeParse(json).data?.error ?? String(res.status),
    );
  const value = schema.safeParse(json);
  if (!value.success) throw new ApiError(res.status, "malformed");
  return value.data;
}

export const fetchMe = () => call("/api/me", MeSchema);
export const createRoom = () =>
  call("/api/rooms", CreatedSchema, { method: "POST" });
export const roomStatus = (slug: string) =>
  call(`/api/rooms/${slug}`, RoomStatusSchema);
export const fetchToken = (
  slug: string,
  name: string | null,
  resuming = false,
) =>
  call(`/api/rooms/${slug}/token`, JoinGrantSchema, {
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
