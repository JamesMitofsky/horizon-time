// A room's state and the rules over it, with no I/O, so the Durable Object
// that owns a room is a thin shell around these functions and the tests
// can drive them directly.

import {
  MAX_PARTICIPANTS,
  RIDS,
  type ChatMessage,
  type ParticipantView,
  type Place,
  type Profile,
  type PublicationView,
  type Quality,
  type Rid,
  type Role,
  type TrackKind,
  type TrackName,
} from "./protocol.ts";

/** How long a participant who lost its WebSocket keeps its seat, its
 * publications and its subscriptions. Matches the SFU's own 30 s window
 * for reusing a session that lost connectivity (F-9, N-8). */
export const RECONNECT_GRACE_MS = 30_000;
/** A room with nobody in it closes after this long. */
export const EMPTY_CLOSE_MS = 5 * 60_000;
/** A link stays valid this long after its room last closed. */
export const LINK_LIFETIME_MS = 30 * 24 * 60 * 60_000;
/** Chat kept for people who join mid-call. Dropped when the room closes. */
export const CHAT_HISTORY = 100;

/** What outlives a call: who owns the room and how long its link lives. */
export interface RoomRecord {
  slug: string;
  hostIdentity: string;
  createdAt: number;
  /** When the room was created or last closed. */
  idleSince: number;
}

export interface Participant {
  id: string;
  /** `user:github:123`, `user:google:…` or `guest:…`: who, across calls. */
  identity: string;
  name: string;
  role: Role;
  /** Where its connection comes from, as the Worker found it on the
   * WebSocket's request: taken again on every reconnect. */
  place: Place | null;
  resume: string;
  /** This participant's SFU session, once it has negotiated one. */
  sessionId: string | null;
  micOn: boolean;
  cameraOn: boolean;
  quality: Quality | null;
  joinedAt: number;
  /** When its WebSocket closed, while it's inside the grace period. */
  disconnectedAt: number | null;
}

export interface Publication {
  participantId: string;
  trackName: TrackName;
  kind: TrackKind;
  simulcast: boolean;
  /** The publisher's SFU session, the track's mid in it, and its name
   * there: unique per publication, since a closed track can linger in the
   * session's records under its old name. */
  sessionId: string;
  mid: string;
  sfuTrackName: string;
  /** Its publisher says its connection to the SFU is up (`markLive`).
   * Missing on publications stored before there was such a flag, which
   * count as live. */
  live?: boolean;
}

export interface Subscription {
  /** The transceiver's mid in the subscriber's own session. */
  mid: string;
  participantId: string;
  trackName: TrackName;
  rid: Rid | null;
}

/** A call in progress: everything that's dropped when the room closes. */
export interface Call {
  startedAt: number;
  participants: Record<string, Participant>;
  publications: Publication[];
  /** By subscriber. */
  subscriptions: Record<string, Subscription[]>;
  locked: boolean;
  /** Identities the host removed; they can't rejoin this call. */
  removed: string[];
  /** Participant IDs of join tokens already used: a token opens one seat,
   * once, so a copied token can't seat a second person. */
  usedTokens: string[];
  profile: Profile;
  chat: ChatMessage[];
  emptySince: number | null;
}

export function newCall(now: number, profile: Profile): Call {
  return {
    startedAt: now,
    participants: {},
    publications: [],
    subscriptions: {},
    locked: false,
    removed: [],
    usedTokens: [],
    profile,
    chat: [],
    emptySince: now,
  };
}

export type Refusal = "full" | "locked" | "removed";

/** Whether someone may take a new seat. The host can enter a locked room,
 * which is theirs; nobody gets past the cap. Participants inside their
 * reconnect grace period still hold their seat. */
export function admission(
  call: Call,
  identity: string,
  role: Role,
): Refusal | null {
  if (call.removed.includes(identity)) return "removed";
  if (call.locked && role !== "host") return "locked";
  if (Object.keys(call.participants).length >= MAX_PARTICIPANTS) return "full";
  return null;
}

export function view(p: Participant): ParticipantView {
  return {
    id: p.id,
    name: p.name,
    role: p.role,
    place: p.place,
    micOn: p.micOn,
    cameraOn: p.cameraOn,
    quality: p.quality,
    reconnecting: p.disconnectedAt !== null,
  };
}

export const roster = (call: Call): ParticipantView[] =>
  Object.values(call.participants)
    .sort((a, b) => a.joinedAt - b.joinedAt || a.id.localeCompare(b.id))
    .map(view);

export const publicationViews = (call: Call): PublicationView[] =>
  call.publications.map(
    ({ sfuTrackName, participantId, trackName, kind, simulcast, live }) => ({
      id: sfuTrackName,
      participantId,
      trackName,
      kind,
      simulcast,
      live: live !== false,
    }),
  );

/** Mark a participant's publications live, by mid. Returns whether any
 * wasn't already, which is when subscribers need telling. */
export function markLive(
  call: Call,
  participantId: string,
  mids: readonly string[],
): boolean {
  let changed = false;
  for (const p of call.publications) {
    if (p.participantId !== participantId || !mids.includes(p.mid)) continue;
    if (p.live === false) {
      p.live = true;
      changed = true;
    }
  }
  return changed;
}

export const findPublication = (
  call: Call,
  participantId: string,
  trackName: TrackName,
): Publication | undefined =>
  call.publications.find(
    (p) => p.participantId === participantId && p.trackName === trackName,
  );

/** Who is sharing their screen, if anyone (F-4: one at a time). */
export const screenSharer = (call: Call): string | null =>
  call.publications.find((p) => p.trackName === "screen")?.participantId ??
  null;

/**
 * The encodings of a simulcast publication that should stay on: every RID
 * a subscriber prefers, and always `q`. Keeping `q` running means the
 * SFU's fallback has a layer to drop to under bandwidth pressure, and the
 * track never goes silent: the SFU garbage-collects a track that receives
 * no packets for 30 s. A subscription with no preference keeps every layer.
 */
export function activeEncodings(
  call: Call,
  participantId: string,
  trackName: TrackName,
): Rid[] {
  const wanted = new Set<Rid>(["q"]);
  for (const subs of Object.values(call.subscriptions)) {
    for (const s of subs) {
      if (s.participantId !== participantId || s.trackName !== trackName)
        continue;
      if (s.rid === null) return [...RIDS];
      wanted.add(s.rid);
    }
  }
  return RIDS.filter((r) => wanted.has(r));
}

/** Drop every subscription to the given publications. Subscribers learn
 * from the next `publications` message and close those transceivers. */
function dropSubscriptionsTo(call: Call, gone: readonly Publication[]): void {
  for (const [subscriber, subs] of Object.entries(call.subscriptions)) {
    call.subscriptions[subscriber] = subs.filter(
      (s) =>
        !gone.some(
          (p) =>
            p.participantId === s.participantId && p.trackName === s.trackName,
        ),
    );
  }
}

/** Remove a participant's publications by mid. */
export function removePublications(
  call: Call,
  participantId: string,
  mids: readonly string[],
): Publication[] {
  const gone = call.publications.filter(
    (p) => p.participantId === participantId && mids.includes(p.mid),
  );
  call.publications = call.publications.filter((p) => !gone.includes(p));
  dropSubscriptionsTo(call, gone);
  return gone;
}

/** Forget a participant's SFU session: its publications and its
 * subscriptions go with it. Used when the browser replaces its
 * RTCPeerConnection, and when the participant leaves. */
export function dropSession(call: Call, participantId: string): Publication[] {
  const gone = call.publications.filter(
    (p) => p.participantId === participantId,
  );
  call.publications = call.publications.filter((p) => !gone.includes(p));
  dropSubscriptionsTo(call, gone);
  delete call.subscriptions[participantId];
  const p = call.participants[participantId];
  if (p) p.sessionId = null;
  return gone;
}

/** Take a participant out of the call. Returns their publications, whose
 * SFU tracks the room should close. */
export function leave(
  call: Call,
  participantId: string,
  now: number,
): Publication[] {
  const gone = dropSession(call, participantId);
  delete call.participants[participantId];
  if (Object.keys(call.participants).length === 0) call.emptySince = now;
  return gone;
}

export function addChat(call: Call, message: ChatMessage): void {
  call.chat.push(message);
  if (call.chat.length > CHAT_HISTORY)
    call.chat.splice(0, call.chat.length - CHAT_HISTORY);
}

/** Participants whose grace period has run out. */
export const expiredReconnects = (call: Call, now: number): string[] =>
  Object.values(call.participants)
    .filter(
      (p) =>
        p.disconnectedAt !== null &&
        now - p.disconnectedAt >= RECONNECT_GRACE_MS,
    )
    .map((p) => p.id);

export const shouldClose = (call: Call, now: number): boolean =>
  call.emptySince !== null && now - call.emptySince >= EMPTY_CLOSE_MS;

export const linkExpired = (record: RoomRecord, now: number): boolean =>
  now - record.idleSince >= LINK_LIFETIME_MS;

/** When the room next has something to do on its own: a reconnect grace
 * period running out, an empty room closing, or a link expiring. */
export function nextDeadline(record: RoomRecord, call: Call | null): number {
  if (!call) return record.idleSince + LINK_LIFETIME_MS;
  const deadlines: number[] = [];
  for (const p of Object.values(call.participants)) {
    if (p.disconnectedAt !== null)
      deadlines.push(p.disconnectedAt + RECONNECT_GRACE_MS);
  }
  if (call.emptySince !== null)
    deadlines.push(call.emptySince + EMPTY_CLOSE_MS);
  // A call always has one or the other: someone is connected, someone is
  // in their grace period, or it's empty. With only connected participants
  // nothing is due.
  return deadlines.length ? Math.min(...deadlines) : Infinity;
}
