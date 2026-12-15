// The signaling protocol between the browser and its room's Durable Object:
// every message on the room WebSocket, in both directions, and the parser
// the room runs on what browsers send. The room trusts nothing a browser
// sends until `parseClientMessage` has accepted it.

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

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isString = (v: unknown, max: number): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= max;

const isMid = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_-]{1,32}$/.test(v);

const isParticipantId = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v);

const isRid = (v: unknown): v is Rid => RIDS.includes(v as Rid);

const isTrackName = (v: unknown): v is TrackName =>
  TRACK_NAMES.includes(v as TrackName);

const isQuality = (v: unknown): v is Quality =>
  v === "good" || v === "fair" || v === "poor";

const finiteOrNull = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

const count = (v: unknown): number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0;

function parseSfuRequest(v: unknown): SfuRequest | null {
  if (!isRecord(v)) return null;
  switch (v.op) {
    case "publish": {
      if (!isString(v.offer, MAX_SDP_LENGTH) || !Array.isArray(v.tracks))
        return null;
      if (v.tracks.length === 0 || v.tracks.length > TRACK_NAMES.length)
        return null;
      const tracks: PublishTrack[] = [];
      for (const t of v.tracks) {
        if (!isRecord(t) || !isMid(t.mid) || !isTrackName(t.trackName))
          return null;
        const simulcast = t.simulcast === true;
        // Only the camera is simulcast; a simulcast mic is a confused client.
        if (simulcast && t.trackName !== "camera") return null;
        tracks.push({ mid: t.mid, trackName: t.trackName, simulcast });
      }
      return { op: "publish", offer: v.offer, tracks };
    }
    case "unpublish":
    case "unsubscribe": {
      if (!isString(v.offer, MAX_SDP_LENGTH) || !Array.isArray(v.mids))
        return null;
      if (v.mids.length === 0 || v.mids.length > MAX_TRACKS_PER_REQUEST)
        return null;
      if (!v.mids.every(isMid)) return null;
      return { op: v.op, offer: v.offer, mids: v.mids as string[] };
    }
    case "subscribe": {
      if (!Array.isArray(v.tracks)) return null;
      if (v.tracks.length === 0 || v.tracks.length > MAX_TRACKS_PER_REQUEST)
        return null;
      const tracks: SubscribeTrack[] = [];
      for (const t of v.tracks) {
        if (!isRecord(t) || !isParticipantId(t.participantId)) return null;
        if (!isTrackName(t.trackName)) return null;
        if (t.rid !== undefined && !isRid(t.rid)) return null;
        tracks.push({
          participantId: t.participantId,
          trackName: t.trackName,
          ...(t.rid ? { rid: t.rid } : {}),
        });
      }
      return { op: "subscribe", tracks };
    }
    case "renegotiate":
      return isString(v.answer, MAX_SDP_LENGTH)
        ? { op: "renegotiate", answer: v.answer }
        : null;
    case "layer":
      return isMid(v.mid) && isRid(v.rid)
        ? { op: "layer", mid: v.mid, rid: v.rid }
        : null;
    case "reset":
      return { op: "reset" };
    default:
      return null;
  }
}

function parseSample(v: unknown): StatsSample | null {
  if (!isRecord(v) || typeof v.at !== "number" || !Number.isFinite(v.at))
    return null;
  const candidateTypes = ["host", "srflx", "prflx", "relay"] as const;
  const transports = ["udp", "tcp", "tls"] as const;
  return {
    at: v.at,
    rttMs: finiteOrNull(v.rttMs),
    jitterMs: finiteOrNull(v.jitterMs),
    packetLoss: finiteOrNull(v.packetLoss),
    framesDecoded: count(v.framesDecoded),
    framesDropped: count(v.framesDropped),
    freezeCount: count(v.freezeCount),
    concealment: finiteOrNull(v.concealment),
    bytesReceived: count(v.bytesReceived),
    bytesSent: count(v.bytesSent),
    candidateType: candidateTypes.includes(v.candidateType as never)
      ? (v.candidateType as StatsSample["candidateType"])
      : null,
    transport: transports.includes(v.transport as never)
      ? (v.transport as StatsSample["transport"])
      : null,
  };
}

function parseHostAction(v: unknown): HostAction | null {
  if (!isRecord(v)) return null;
  switch (v.action) {
    case "lock":
      return typeof v.locked === "boolean"
        ? { action: "lock", locked: v.locked }
        : null;
    case "mute":
    case "remove":
      return isParticipantId(v.participantId)
        ? { action: v.action, participantId: v.participantId }
        : null;
    case "end":
      return { action: "end" };
    default:
      return null;
  }
}

/** The room's only way in: a message a browser sent, or null if it isn't
 * one this protocol defines. */
export function parseClientMessage(raw: string): ClientMessage | null {
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(v)) return null;
  switch (v.type) {
    case "request": {
      if (!Number.isSafeInteger(v.id)) return null;
      const request = parseSfuRequest(v.request);
      return request ? { type: "request", id: v.id as number, request } : null;
    }
    case "state": {
      const out: ClientMessage & { type: "state" } = { type: "state" };
      for (const key of ["micOn", "cameraOn"] as const) {
        if (v[key] === undefined) continue;
        if (typeof v[key] !== "boolean") return null;
        out[key] = v[key];
      }
      return out;
    }
    case "live": {
      if (
        !Array.isArray(v.mids) ||
        v.mids.length === 0 ||
        v.mids.length > TRACK_NAMES.length ||
        !v.mids.every(isMid)
      )
        return null;
      return { type: "live", mids: v.mids };
    }
    case "chat": {
      if (typeof v.text !== "string") return null;
      const text = v.text.trim();
      if (text.length === 0 || text.length > MAX_CHAT_LENGTH) return null;
      return { type: "chat", text };
    }
    case "stats": {
      if (!Array.isArray(v.samples) || v.samples.length > MAX_SAMPLES)
        return null;
      const samples: StatsSample[] = [];
      for (const s of v.samples) {
        const sample = parseSample(s);
        if (!sample) return null;
        samples.push(sample);
      }
      return {
        type: "stats",
        samples,
        quality: isQuality(v.quality) ? v.quality : null,
      };
    }
    case "host": {
      const command = parseHostAction(v.command);
      return command ? { type: "host", command } : null;
    }
    case "ping":
      return { type: "ping" };
    default:
      return null;
  }
}

/** A display name as the room shows it: trimmed, inner whitespace
 * collapsed, control characters removed, at most `MAX_NAME_LENGTH`
 * characters. Null when nothing is left. */
/** A place as everyone in the call may see it, or null for anything that
 * isn't one: coordinates in range, rounded, and the city cleaned as a
 * display name is. */
export function cleanPlace(raw: unknown): Place | null {
  if (!isRecord(raw)) return null;
  const { latitude, longitude, city } = raw;
  if (typeof latitude !== "number" || !Number.isFinite(latitude)) return null;
  if (typeof longitude !== "number" || !Number.isFinite(longitude)) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  const round = (n: number) => +n.toFixed(PLACE_DECIMALS);
  return {
    latitude: round(latitude),
    longitude: round(longitude),
    city: cleanName(city),
  };
}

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

/** The ID of a request `parseClientMessage` refused, if it has one, so the
 * refusal can be sent as that request's response. */
export function rejectedRequestId(raw: string): number | null {
  try {
    const v = JSON.parse(raw) as { type?: unknown; id?: unknown } | null;
    return v?.type === "request" && Number.isSafeInteger(v.id)
      ? (v.id as number)
      : null;
  } catch {
    return null;
  }
}
