// The signaling protocol between the browser and its room's Durable Object:
// every message on the room WebSocket, in both directions, and the parser
// the room runs on what browsers send. The room trusts nothing a browser
// sends until `parseClientMessage` has accepted it.

import * as z from "zod/mini";

export const MAX_PARTICIPANTS = 12;

/** Simulcast layers, highest first. The SFU's `asciibetical` fallback walks
 * them in this order, so the names must sort from best to worst. */
export const RIDS = ["f", "h", "q"] as const;
export type Rid = (typeof RIDS)[number];

export const TRACK_NAMES = ["mic", "camera", "screen"] as const;
export type TrackName = (typeof TRACK_NAMES)[number];
export type TrackKind = "audio" | "video";

export const TRACK_KINDS: Record<TrackName, TrackKind> = {
  mic: "audio",
  camera: "video",
  screen: "video",
};

export type Role = "host" | "guest";
export type Quality = "good" | "fair" | "poor";
export type Profile = "standard" | "economy" | "audio-first";

/** Where someone roughly is, for the sky their tile is framed in: from
 * the IP geolocation Cloudflare attaches to their connection, so city-level
 * at best and wrong behind a VPN. Rounded to two places (about a
 * kilometre) before anyone else sees it, as the site rounds a place it
 * shares (apps/web's lib/coordinates.ts). */
export interface Place {
  latitude: number;
  longitude: number;
  city: string | null;
}

export const PLACE_DECIMALS = 2;

export interface ParticipantView {
  id: string;
  name: string;
  role: Role;
  /** Null where Cloudflare couldn't place them. */
  place: Place | null;
  micOn: boolean;
  cameraOn: boolean;
  quality: Quality | null;
  /** Lost its WebSocket and is inside the reconnect grace period. */
  reconnecting: boolean;
}

export interface PublicationView {
  /** Unique per publication: a publisher that reconnects publishes anew
   * under the same track name, and subscribers must pull the new one. */
  id: string;
  participantId: string;
  trackName: TrackName;
  kind: TrackKind;
  /** Published with the `f`/`h`/`q` encodings. */
  simulcast: boolean;
  /** Its publisher's connection to the SFU is up, so its media is reaching
   * the SFU. A publication is announced before then, as soon as the SFU
   * accepts it, and pulls of it may be refused until it's live; it's
   * announced again when it goes live, so subscribers can pull it then. */
  live: boolean;
}

/** One 30 s batch of a participant's receive and send stats (C-6). */
export interface StatsSample {
  /** Milliseconds since the epoch, from the browser's clock. */
  at: number;
  rttMs: number | null;
  jitterMs: number | null;
  /** Fraction of inbound packets lost over the batch, 0 to 1. */
  packetLoss: number | null;
  framesDecoded: number;
  framesDropped: number;
  freezeCount: number;
  /** Concealed audio samples over the batch, as a fraction of samples. */
  concealment: number | null;
  /** Bytes received from the SFU since the previous sample: its egress. */
  bytesReceived: number;
  bytesSent: number;
  /** The selected ICE candidate pair, for the relay share. */
  candidateType: "host" | "srflx" | "prflx" | "relay" | null;
  transport: "udp" | "tcp" | "tls" | null;
}

export type HostAction =
  | { action: "lock"; locked: boolean }
  | { action: "mute"; participantId: string }
  | { action: "remove"; participantId: string }
  | { action: "end" };

export interface PublishTrack {
  mid: string;
  trackName: TrackName;
  simulcast: boolean;
}

export interface SubscribeTrack {
  participantId: string;
  trackName: TrackName;
  rid?: Rid;
}

/** Calls the room makes on the SFU for the browser. The browser owns its
 * RTCPeerConnection and sends these one at a time (the SFU requires each
 * session's mutations to be serialized); the room checks each against the
 * caller's permissions and the room's publications before forwarding it. */
export type SfuRequest =
  | { op: "publish"; offer: string; tracks: PublishTrack[] }
  | { op: "unpublish"; offer: string; mids: string[] }
  | { op: "subscribe"; tracks: SubscribeTrack[] }
  | { op: "unsubscribe"; offer: string; mids: string[] }
  | { op: "renegotiate"; answer: string }
  | { op: "layer"; mid: string; rid: Rid }
  /** The browser replaced its RTCPeerConnection: forget the old session. */
  | { op: "reset" };

export interface TrackFailure {
  mid: string;
  error: string;
}

export type SfuResult =
  | { op: "publish"; answer: string; failed: TrackFailure[] }
  | { op: "unpublish"; answer: string | null; failed: TrackFailure[] }
  | {
      op: "subscribe";
      offer: string | null;
      tracks: Array<SubscribeTrack & { mid: string | null; error?: string }>;
    }
  | { op: "unsubscribe"; answer: string | null; failed: TrackFailure[] }
  | { op: "renegotiate" }
  | { op: "layer"; failed: TrackFailure[] }
  | { op: "reset" };

export type ClientMessage =
  | { type: "request"; id: number; request: SfuRequest }
  | {
      type: "state";
      micOn?: boolean;
      cameraOn?: boolean;
    }
  /** These publications of the sender's (by mid) are live: its
   * connection to the SFU is up. */
  | { type: "live"; mids: string[] }
  | { type: "chat"; text: string }
  | { type: "stats"; samples: StatsSample[]; quality: Quality | null }
  | { type: "host"; command: HostAction }
  | { type: "ping" };

export interface ChatMessage {
  from: string;
  name: string;
  text: string;
  at: number;
}

export type EndReason = "removed" | "ended" | "closed" | "replaced";

export type ServerMessage =
  | {
      type: "welcome";
      self: ParticipantView;
      /** Present with `resume` on the next connection to keep this
       * participant, its publications and its subscriptions. */
      resume: string;
      participants: ParticipantView[];
      publications: PublicationView[];
      locked: boolean;
      profile: Profile;
      budgetWarning: boolean;
      chat: ChatMessage[];
    }
  | { type: "roster"; participants: ParticipantView[]; locked: boolean }
  | { type: "publications"; publications: PublicationView[] }
  | { type: "chat"; message: ChatMessage }
  /** Encodings of one of your publications that someone is pulling. Pause
   * the rest with `RTCRtpSender.setParameters()`. */
  | { type: "encodings"; trackName: TrackName; active: Rid[] }
  | { type: "muted-by-host" }
  /** Someone else started sharing their screen, which ends yours: the room
   * has already closed it at the SFU. `by` is the new sharer. */
  | { type: "screen-taken"; by: string }
  | { type: "profile"; profile: Profile }
  | {
      type: "response";
      id: number;
      ok: true;
      result: SfuResult;
    }
  | {
      type: "response";
      id: number;
      ok: false;
      error: string;
      /** The SFU's own answer, when it was the SFU that refused, so the
       * browser can tell a session that isn't ready from a real failure. */
      sfu?: { status: number; code: string | null };
    }
  | { type: "error"; error: string }
  | { type: "end"; reason: EndReason }
  | { type: "pong" };

/** Close codes the room uses on the WebSocket, in the 4000-4999 range the
 * WebSocket spec leaves to applications. */
export const CLOSE = {
  /** Removed by the host; do not reconnect. */
  removed: 4001,
  /** The host ended the call for everyone; do not reconnect. */
  ended: 4002,
  /** Replaced by a newer connection for the same participant. */
  replaced: 4003,
  /** The join token or resume secret was refused; get a new token. */
  unauthorized: 4004,
  /** Full, locked, or the month's budget is spent; do not reconnect. */
  refused: 4005,
  /** The room closed (it sat empty, or expired); do not reconnect. */
  closed: 4006,
} as const;

/** WebSocket close reasons are limited to 123 bytes of UTF-8. */
export const MAX_CHAT_LENGTH = 2000;
export const MAX_NAME_LENGTH = 40;
/** A session description larger than this is not a browser's. */
const MAX_SDP_LENGTH = 64 * 1024;
const MAX_TRACKS_PER_REQUEST = 3 * MAX_PARTICIPANTS;
const MAX_SAMPLES = 10;

const Mid = z.string().check(z.regex(/^[A-Za-z0-9_-]{1,32}$/));
const ParticipantId = z.string().check(z.regex(/^[A-Za-z0-9_-]{1,64}$/));
const Sdp = z.string().check(z.minLength(1), z.maxLength(MAX_SDP_LENGTH));
const RidSchema = z.enum(RIDS);
const TrackNameSchema = z.enum(TRACK_NAMES);

/* Stats are a browser's own reading, so a field it couldn't fill in, or
   filled with junk, is kept as unknown (null) or none (0) rather than
   throwing the whole batch away. */
const finiteOrNull = z.catch(z.nullable(z.number()), null);
const count = z.catch(z.number().check(z.gte(0)), 0);

const PublishTrackSchema = z
  .object({
    mid: Mid,
    trackName: TrackNameSchema,
    simulcast: z.catch(z.boolean(), false),
  })
  // Only the camera is simulcast; a simulcast mic is a confused client.
  .check(
    z.refine(
      ({ simulcast, trackName }) => !simulcast || trackName === "camera",
      "Only the camera is simulcast",
    ),
  );

const Mids = z
  .array(Mid)
  .check(z.minLength(1), z.maxLength(MAX_TRACKS_PER_REQUEST));

const SfuRequestSchema: z.ZodMiniType<SfuRequest> = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("publish"),
    offer: Sdp,
    tracks: z
      .array(PublishTrackSchema)
      .check(z.minLength(1), z.maxLength(TRACK_NAMES.length)),
  }),
  z.object({ op: z.literal("unpublish"), offer: Sdp, mids: Mids }),
  z.object({ op: z.literal("unsubscribe"), offer: Sdp, mids: Mids }),
  z.object({
    op: z.literal("subscribe"),
    tracks: z
      .array(
        z.object({
          participantId: ParticipantId,
          trackName: TrackNameSchema,
          rid: z.exactOptional(RidSchema),
        }),
      )
      .check(z.minLength(1), z.maxLength(MAX_TRACKS_PER_REQUEST)),
  }),
  z.object({ op: z.literal("renegotiate"), answer: Sdp }),
  z.object({ op: z.literal("layer"), mid: Mid, rid: RidSchema }),
  z.object({ op: z.literal("reset") }),
]);

const StatsSampleSchema: z.ZodMiniType<StatsSample> = z.object({
  at: z.number(),
  rttMs: finiteOrNull,
  jitterMs: finiteOrNull,
  packetLoss: finiteOrNull,
  framesDecoded: count,
  framesDropped: count,
  freezeCount: count,
  concealment: finiteOrNull,
  bytesReceived: count,
  bytesSent: count,
  candidateType: z.catch(
    z.nullable(z.enum(["host", "srflx", "prflx", "relay"])),
    null,
  ),
  transport: z.catch(z.nullable(z.enum(["udp", "tcp", "tls"])), null),
});

const HostActionSchema: z.ZodMiniType<HostAction> = z.discriminatedUnion(
  "action",
  [
    z.object({ action: z.literal("lock"), locked: z.boolean() }),
    z.object({ action: z.literal("mute"), participantId: ParticipantId }),
    z.object({ action: z.literal("remove"), participantId: ParticipantId }),
    z.object({ action: z.literal("end") }),
  ],
);

/** Every message a browser may send. The type above is the protocol's
 * statement and this schema the room's check of it; the annotation keeps the
 * two in step, as a schema whose output strays from the type won't compile.
 * Unknown fields are dropped. */
const ClientMessageSchema: z.ZodMiniType<ClientMessage> = z.discriminatedUnion(
  "type",
  [
    z.object({
      type: z.literal("request"),
      id: z.int(),
      request: SfuRequestSchema,
    }),
    z.object({
      type: z.literal("state"),
      micOn: z.exactOptional(z.boolean()),
      cameraOn: z.exactOptional(z.boolean()),
    }),
    z.object({
      type: z.literal("live"),
      // One per track a participant can publish.
      mids: z.array(Mid).check(z.minLength(1), z.maxLength(TRACK_NAMES.length)),
    }),
    z.object({
      type: z.literal("chat"),
      text: z
        .string()
        .check(z.trim(), z.minLength(1), z.maxLength(MAX_CHAT_LENGTH)),
    }),
    z.object({
      type: z.literal("stats"),
      samples: z.array(StatsSampleSchema).check(z.maxLength(MAX_SAMPLES)),
      quality: z.catch(z.nullable(z.enum(["good", "fair", "poor"])), null),
    }),
    z.object({ type: z.literal("host"), command: HostActionSchema }),
    z.object({ type: z.literal("ping") }),
  ],
);

const parseJson = (raw: string): unknown => {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
};

/** The room's only way in: a message a browser sent, or null if it isn't
 * one this protocol defines. */
export const parseClientMessage = (raw: string): ClientMessage | null =>
  ClientMessageSchema.safeParse(parseJson(raw)).data ?? null;

const RawPlace = z.object({
  latitude: z.number().check(z.gte(-90), z.lte(90)),
  longitude: z.number().check(z.gte(-180), z.lte(180)),
  city: z.unknown(),
});

/** A place as everyone in the call may see it, or null for anything that
 * isn't one: coordinates in range, rounded, and the city cleaned as a
 * display name is. */
export function cleanPlace(raw: unknown): Place | null {
  const place = RawPlace.safeParse(raw).data;
  if (!place) return null;
  const round = (n: number) => +n.toFixed(PLACE_DECIMALS);
  return {
    latitude: round(place.latitude),
    longitude: round(place.longitude),
    city: cleanName(place.city),
  };
}

/* What the room sends, checked by the browser as it arrives (`signal.ts`).
   The page and the room ship together, but a tab can outlive a deploy and
   reconnect to a newer room, so a message is checked rather than trusted
   to be this build's shape. Each schema is annotated with the type it
   checks, so the two can't drift. */

const PlaceSchema: z.ZodMiniType<Place> = z.object({
  latitude: z.number(),
  longitude: z.number(),
  city: z.nullable(z.string()),
});

const QualitySchema = z.enum(["good", "fair", "poor"]);

const ParticipantViewSchema: z.ZodMiniType<ParticipantView> = z.object({
  id: z.string(),
  name: z.string(),
  role: z.enum(["host", "guest"]),
  place: z.nullable(PlaceSchema),
  micOn: z.boolean(),
  cameraOn: z.boolean(),
  quality: z.nullable(QualitySchema),
  reconnecting: z.boolean(),
});

const PublicationViewSchema: z.ZodMiniType<PublicationView> = z.object({
  id: z.string(),
  participantId: z.string(),
  trackName: TrackNameSchema,
  kind: z.enum(["audio", "video"]),
  simulcast: z.boolean(),
  // From a room deployed before there was such a flag, which announced
  // nothing it didn't treat as pullable.
  live: z.catch(z.boolean(), true),
});

const ChatMessageSchema: z.ZodMiniType<ChatMessage> = z.object({
  from: z.string(),
  name: z.string(),
  text: z.string(),
  at: z.number(),
});

const ProfileSchema = z.enum(["standard", "economy", "audio-first"]);

const TrackFailureSchema: z.ZodMiniType<TrackFailure> = z.object({
  mid: z.string(),
  error: z.string(),
});
const Failures = z.array(TrackFailureSchema);

const SfuResultSchema: z.ZodMiniType<SfuResult> = z.discriminatedUnion("op", [
  z.object({ op: z.literal("publish"), answer: z.string(), failed: Failures }),
  z.object({
    op: z.literal("unpublish"),
    answer: z.nullable(z.string()),
    failed: Failures,
  }),
  z.object({
    op: z.literal("subscribe"),
    offer: z.nullable(z.string()),
    tracks: z.array(
      z.object({
        participantId: z.string(),
        trackName: TrackNameSchema,
        rid: z.exactOptional(RidSchema),
        mid: z.nullable(z.string()),
        error: z.exactOptional(z.string()),
      }),
    ),
  }),
  z.object({
    op: z.literal("unsubscribe"),
    answer: z.nullable(z.string()),
    failed: Failures,
  }),
  z.object({ op: z.literal("renegotiate") }),
  z.object({ op: z.literal("layer"), failed: Failures }),
  z.object({ op: z.literal("reset") }),
]);

const ServerMessageSchema: z.ZodMiniType<ServerMessage> = z.discriminatedUnion(
  "type",
  [
    z.object({
      type: z.literal("welcome"),
      self: ParticipantViewSchema,
      resume: z.string(),
      participants: z.array(ParticipantViewSchema),
      publications: z.array(PublicationViewSchema),
      locked: z.boolean(),
      profile: ProfileSchema,
      budgetWarning: z.boolean(),
      chat: z.array(ChatMessageSchema),
    }),
    z.object({
      type: z.literal("roster"),
      participants: z.array(ParticipantViewSchema),
      locked: z.boolean(),
    }),
    z.object({
      type: z.literal("publications"),
      publications: z.array(PublicationViewSchema),
    }),
    z.object({ type: z.literal("chat"), message: ChatMessageSchema }),
    z.object({
      type: z.literal("encodings"),
      trackName: TrackNameSchema,
      active: z.array(RidSchema),
    }),
    z.object({ type: z.literal("muted-by-host") }),
    z.object({ type: z.literal("screen-taken"), by: z.string() }),
    z.object({ type: z.literal("profile"), profile: ProfileSchema }),
    z.discriminatedUnion("ok", [
      z.object({
        type: z.literal("response"),
        id: z.number(),
        ok: z.literal(true),
        result: SfuResultSchema,
      }),
      z.object({
        type: z.literal("response"),
        id: z.number(),
        ok: z.literal(false),
        error: z.string(),
        sfu: z.exactOptional(
          z.object({ status: z.number(), code: z.nullable(z.string()) }),
        ),
      }),
    ]),
    z.object({ type: z.literal("error"), error: z.string() }),
    z.object({
      type: z.literal("end"),
      reason: z.enum(["removed", "ended", "closed", "replaced"]),
    }),
    z.object({ type: z.literal("pong") }),
  ],
);

/** A message from the room, or null for one this build can't read: text
 * that isn't JSON, a type it doesn't know, or a known type of another
 * shape. */
export const parseServerMessage = (raw: string): ServerMessage | null =>
  ServerMessageSchema.safeParse(parseJson(raw)).data ?? null;

/** A display name as the room shows it: trimmed, inner whitespace
 * collapsed, control characters removed, at most `MAX_NAME_LENGTH`
 * characters. Null when nothing is left. */
export function cleanName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.replace(/\p{C}/gu, "").replace(/\s+/g, " ").trim();
  if (!name) return null;
  return [...name].slice(0, MAX_NAME_LENGTH).join("");
}

/** An ICE server as `RTCPeerConnection` takes it, as the token route
 * returns them (the Worker's types have no WebRTC). */
export interface IceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export const IceServerSchema: z.ZodMiniType<IceServer> = z.object({
  urls: z.union([z.string(), z.array(z.string())]),
  username: z.exactOptional(z.string()),
  credential: z.exactOptional(z.string()),
});

/** The ID of a request `parseClientMessage` refused, if it has one, so the
 * refusal can be sent as that request's response. */
export const rejectedRequestId = (raw: string): number | null =>
  z
    .object({ type: z.literal("request"), id: z.int() })
    .safeParse(parseJson(raw)).data?.id ?? null;
