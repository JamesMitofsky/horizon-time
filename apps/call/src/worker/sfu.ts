// The media transport: every call the room makes on the SFU goes through
// this interface, and only `CloudflareSfu` knows Cloudflare Realtime's API
// (https://developers.cloudflare.com/realtime/sfu/api/). Moving to the
// self-hosted fallback is a new implementation of `MediaTransport`, not a
// change to the room.

import * as z from "zod/mini";
import { IceServerSchema, type IceServer } from "../shared/protocol.ts";

export interface TrackResult {
  mid: string | null;
  trackName: string | null;
  sessionId: string | null;
  error: string | null;
}

export interface LocalTrack {
  mid: string;
  trackName: string;
}

export interface RemoteTrack {
  /** The publisher's session. */
  sessionId: string;
  trackName: string;
  /** Simulcast publications only: the layer to prefer. */
  preferredRid?: string;
}

export interface MediaTransport {
  newSession(): Promise<string>;
  /** Publish tracks from the endpoint's offer; returns the SFU's answer. */
  publish(
    sessionId: string,
    offer: string,
    tracks: LocalTrack[],
  ): Promise<{ answer: string; tracks: TrackResult[] }>;
  /** Subscribe to publications. When `offer` is set the endpoint must
   * answer it through `renegotiate` before the session's next mutation. */
  subscribe(
    sessionId: string,
    tracks: RemoteTrack[],
  ): Promise<{ offer: string | null; tracks: TrackResult[] }>;
  renegotiate(sessionId: string, answer: string): Promise<void>;
  /** Close tracks on a session. With the endpoint's offer the close is
   * negotiated and returns the answer; without one it is forced. */
  close(
    sessionId: string,
    mids: string[],
    offer: string | null,
  ): Promise<{ answer: string | null; tracks: TrackResult[] }>;
  /** Change the preferred simulcast layer of existing subscriptions. */
  setLayers(
    sessionId: string,
    layers: { mid: string; rid: string }[],
  ): Promise<TrackResult[]>;
}

export class SfuError extends Error {
  readonly status: number;
  readonly code: string | null;
  constructor(status: number, code: string | null, description: string) {
    super(`SFU ${status}${code ? ` ${code}` : ""}: ${description}`);
    this.status = status;
    this.code = code;
  }
}

/* Cloudflare's answers, checked as they come in. Every field may be
   missing or null, as the API leaves out what doesn't apply; what's checked
   is that a field present is the type the code reads it as. */
const maybe = <T extends z.ZodMiniType>(schema: T) =>
  z.optional(z.nullable(schema));

const ApiTrackSchema = z.object({
  mid: maybe(z.string()),
  trackName: maybe(z.string()),
  sessionId: maybe(z.string()),
  errorCode: maybe(z.string()),
  errorDescription: maybe(z.string()),
});
type ApiTrack = z.infer<typeof ApiTrackSchema>;

const ApiResponseSchema = z.object({
  errorCode: maybe(z.string()),
  errorDescription: maybe(z.string()),
  sessionId: maybe(z.string()),
  requiresImmediateRenegotiation: maybe(z.boolean()),
  sessionDescription: maybe(
    z.object({ type: z.enum(["offer", "answer"]), sdp: z.string() }),
  ),
  tracks: maybe(z.array(ApiTrackSchema)),
});
type ApiResponse = z.infer<typeof ApiResponseSchema>;

const IceServersSchema = z.object({
  iceServers: z.array(IceServerSchema),
});

const result = (t: ApiTrack): TrackResult => ({
  mid: t.mid ?? null,
  trackName: t.trackName ?? null,
  sessionId: t.sessionId ?? null,
  error: t.errorCode
    ? `${t.errorCode}${t.errorDescription ? `: ${t.errorDescription}` : ""}`
    : null,
});

export class CloudflareSfu implements MediaTransport {
  readonly #base: string;
  readonly #secret: string;

  constructor(base: string, appId: string, secret: string) {
    this.#base = `${base.replace(/\/$/, "")}/apps/${encodeURIComponent(appId)}`;
    this.#secret = secret;
  }

  async #call(
    method: "GET" | "POST" | "PUT",
    path: string,
    body?: object,
  ): Promise<ApiResponse> {
    const res = await fetch(`${this.#base}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.#secret}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      // `sessions/new` takes no body at all, not an empty object.
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    let json: unknown = {};
    const text = await res.text();
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        throw new SfuError(res.status, null, text.slice(0, 200));
      }
    }
    const parsed = ApiResponseSchema.safeParse(json);
    if (!res.ok || parsed.data?.errorCode) {
      throw new SfuError(
        res.status,
        parsed.data?.errorCode ?? null,
        parsed.data?.errorDescription ?? res.statusText,
      );
    }
    if (!parsed.success)
      throw new SfuError(res.status, null, "unexpected response");
    return parsed.data;
  }

  async newSession(): Promise<string> {
    const res = await this.#call("POST", "/sessions/new");
    if (!res.sessionId) throw new SfuError(200, null, "no sessionId");
    return res.sessionId;
  }

  async publish(sessionId: string, offer: string, tracks: LocalTrack[]) {
    const res = await this.#call(
      "POST",
      `/sessions/${encodeURIComponent(sessionId)}/tracks/new`,
      {
        sessionDescription: { type: "offer", sdp: offer },
        tracks: tracks.map((t) => ({ location: "local", ...t })),
      },
    );
    if (res.sessionDescription?.type !== "answer")
      throw new SfuError(200, null, "publish returned no answer");
    return {
      answer: res.sessionDescription.sdp,
      tracks: (res.tracks ?? []).map(result),
    };
  }

  async subscribe(sessionId: string, tracks: RemoteTrack[]) {
    const res = await this.#call(
      "POST",
      `/sessions/${encodeURIComponent(sessionId)}/tracks/new`,
      {
        tracks: tracks.map((t) => ({
          location: "remote",
          sessionId: t.sessionId,
          trackName: t.trackName,
          ...(t.preferredRid
            ? {
                simulcast: {
                  preferredRid: t.preferredRid,
                  // Fall back through h and q under bandwidth pressure, and
                  // when the publisher pauses the preferred layer.
                  priorityOrdering: "asciibetical",
                  ridNotAvailable: "asciibetical",
                },
              }
            : {}),
        })),
      },
    );
    const offer =
      res.requiresImmediateRenegotiation &&
      res.sessionDescription?.type === "offer"
        ? res.sessionDescription.sdp
        : null;
    return { offer, tracks: (res.tracks ?? []).map(result) };
  }

  async renegotiate(sessionId: string, answer: string): Promise<void> {
    await this.#call(
      "PUT",
      `/sessions/${encodeURIComponent(sessionId)}/renegotiate`,
      { sessionDescription: { type: "answer", sdp: answer } },
    );
  }

  async close(sessionId: string, mids: string[], offer: string | null) {
    const res = await this.#call(
      "PUT",
      `/sessions/${encodeURIComponent(sessionId)}/tracks/close`,
      {
        tracks: mids.map((mid) => ({ mid })),
        force: offer === null,
        ...(offer ? { sessionDescription: { type: "offer", sdp: offer } } : {}),
      },
    );
    return {
      answer:
        res.sessionDescription?.type === "answer"
          ? res.sessionDescription.sdp
          : null,
      tracks: (res.tracks ?? []).map(result),
    };
  }

  async setLayers(sessionId: string, layers: { mid: string; rid: string }[]) {
    const res = await this.#call(
      "PUT",
      `/sessions/${encodeURIComponent(sessionId)}/tracks/update`,
      {
        // The whole simulcast object, fallbacks included: the docs don't
        // say whether an update merges with the subscription's or replaces
        // it, and a replaced one would default to no fallback.
        tracks: layers.map(({ mid, rid }) => ({
          mid,
          simulcast: {
            preferredRid: rid,
            priorityOrdering: "asciibetical",
            ridNotAvailable: "asciibetical",
          },
        })),
      },
    );
    return (res.tracks ?? []).map(result);
  }
}

/** Short-lived ICE servers (STUN, and TURN over UDP, TCP and TLS on 443)
 * for one participant. The TURN key never leaves the Worker. */
export async function iceServers(
  base: string,
  keyId: string,
  keyToken: string,
  ttlSeconds: number,
): Promise<IceServer[]> {
  const res = await fetch(
    `${base.replace(/\/$/, "")}/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${keyToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ttl: ttlSeconds }),
    },
  );
  if (!res.ok) throw new SfuError(res.status, null, "TURN credentials");
  const parsed = IceServersSchema.safeParse(await res.json().catch(() => null));
  if (!parsed.success) throw new SfuError(res.status, null, "TURN credentials");
  return parsed.data.iceServers;
}
