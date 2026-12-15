// The browser's media transport: one RTCPeerConnection to the SFU, carrying
// this participant's publications and every subscription. The SFU requires
// each session's mutations to run one at a time, each finished (SDP applied
// and, for an SFU offer, the answer accepted) before the next starts, so
// every negotiation goes through one queue here. The room makes the API
// calls; this side owns the SDP.
//
// Offers and answers go to the SFU as soon as they're set, without waiting
// for ICE gathering: the SFU takes no candidates from the browser, which
// finds its way to the SFU's own (Cloudflare's examples and its PartyTracks
// client send the SDP straight after setLocalDescription). Waiting for
// gathering to complete only held the first publish back, by as long as the
// slowest TURN server took to answer.
//
// Reconnecting replaces the connection rather than restarting ICE on it:
// Cloudflare documents session replacement for a connection that failed
// (https://developers.cloudflare.com/realtime/sfu/concepts/negotiation/)
// and says nothing of ICE restarts against its SFU.

import type {
  IceServer,
  PublicationView,
  Rid,
  TrackName,
} from "../shared/protocol.ts";
import { LAYER_COST, SCREEN_COST } from "../shared/layers.ts";
import type { Failure } from "./problems.ts";
import { ConnectionLost, RequestFailed, type Signal } from "./signal.ts";

export interface Remote {
  mid: string;
  participantId: string;
  trackName: TrackName;
  publicationId: string;
  rid: Rid | null;
  track: MediaStreamTrack | null;
}

export interface Wanted {
  participantId: string;
  trackName: TrackName;
  /** For simulcast publications: the layer to pull. */
  rid?: Rid;
}

/** The camera's simulcast encodings: the camera's own size (1080p where it
 * has it, else 720p), half and a quarter. Each scale is set rather than
 * left to the browser, since WebKit reported 1 for every layer until 2024
 * (WebKit bug 279193). The caps are ceilings, not targets: libwebrtc holds
 * each lower layer to its own target for its size and gives the top layer
 * what's left (webrtc's video/config/simulcast.cc), and its rate allocator
 * turns off the top layers, from the top down, when the uplink can't carry
 * their minimum, so a slow uplink sends 540p or 270p rather than a
 * starved 1080p. Names sort best first, as the SFU's `asciibetical`
 * fallback expects. shared/layers.ts plans with the same numbers. */
const CAMERA_ENCODINGS: RTCRtpEncodingParameters[] = [
  { rid: "f", scaleResolutionDownBy: 1, maxBitrate: LAYER_COST.f },
  { rid: "h", scaleResolutionDownBy: 2, maxBitrate: LAYER_COST.h },
  { rid: "q", scaleResolutionDownBy: 4, maxBitrate: LAYER_COST.q },
];
const SCREEN_ENCODING: RTCRtpEncodingParameters = { maxBitrate: SCREEN_COST };

/** How long a `disconnected` connection gets to come back by itself before
 * it's replaced. ICE consent checks fail after about this long anyway. */
const DISCONNECTED_GRACE_MS = 5000;
/** Waits between attempts at subscriptions that failed. */
const RETRY_MIN_MS = 500;
const RETRY_MAX_MS = 8000;
/** Pulls the SFU refuses in a row as on a session that's down, while the
 * browser's connection is up, before the session is taken to be gone. */
const NOT_READY_RUNS = 3;
/** Failed pulls in a row before the person hears about it. They go on
 * being retried either way; a few are normal while a publication's media
 * is on its way to the SFU. */
const PULL_FAILURES_SHOWN = 3;

const key = (participantId: string, trackName: TrackName) =>
  `${participantId}/${trackName}`;

/** Ask the sender to use Opus DTX (no packets in silence). The receiver
 * signals it with `usedtx=1` in the answer, so the SFU's answer is the one
 * that has to carry it. */
export function withOpusDtx(sdp: string): string {
  const pt = sdp.match(/a=rtpmap:(\d+) opus\/48000/i)?.[1];
  if (!pt) return sdp;
  return sdp.replace(new RegExp(`(a=fmtp:${pt} [^\\r\\n]*)`, "g"), (line) =>
    /usedtx=/.test(line) ? line : `${line};usedtx=1`,
  );
}

/** The SFU refused a mutation because the session's connection isn't up
 * as it sees it: still connecting (425), or disconnected (410). Its error
 * reference says to finish setup for the one and to replace the session
 * for the other (https://developers.cloudflare.com/realtime/sfu/observability/error-codes/).
 * Neither is a failure to show the person: the transport waits, retries,
 * or replaces the connection. Returns the status, or null for any other
 * error. */
function notReady(err: unknown): 410 | 425 | null {
  if (!(err instanceof RequestFailed) || err.sfu?.code !== "session_error")
    return null;
  const { status } = err.sfu;
  return status === 410 || status === 425 ? status : null;
}

interface Local {
  track: MediaStreamTrack;
  /** Its sender on the current connection, once it has been offered. */
  transceiver: RTCRtpTransceiver | null;
  /** The SFU has accepted it on the current connection. */
  published: boolean;
}

export class CallTransport {
  readonly #signal: Signal;
  #iceServers: IceServer[];
  #pc!: RTCPeerConnection;
  #epoch = 0;
  #queue: Promise<void> = Promise.resolve();
  #reconcileQueued = false;
  #disconnectTimer: ReturnType<typeof setTimeout> | null = null;
  #retryTimer: ReturnType<typeof setTimeout> | null = null;
  #retries = 0;
  /** Negotiations waiting for the connection, woken by any change in it. */
  #waiting = new Set<() => void>();
  /** Set once the SFU has refused a mutation as too early (425): from then
   * on mutations wait for `connected` instead of going out while
   * connecting. Kept across replaced connections, or each replacement
   * would be refused the same way and replaced again. */
  #awaitConnected = false;
  /** Pulls refused in a row as on a session that's down. */
  #notReadyRuns = 0;
  /** Pulls refused in a row for any other reason. */
  #pullFailures = 0;
  /** What this participant wants to publish. Changed as soon as it's asked
   * for, ahead of the negotiation, so a replacement connection publishes
   * it even if that negotiation never ran. */
  #local = new Map<TrackName, Local>();
  #encodings = new Map<TrackName, Rid[]>();
  #remote = new Map<string, Remote>();
  #wanted = new Map<string, Wanted>();
  #publications: PublicationView[] = [];
  #selfId = "";
  #closed = false;

  onRemotes: (remotes: Remote[]) => void = () => {};
  onConnection: (state: RTCPeerConnectionState) => void = () => {};
  /** A track couldn't be published and has been given up on. */
  onUnpublished: (trackName: TrackName) => void = () => {};
  /** Something went wrong that the person should hear about: what it was,
   * and the error behind it for the debug message. Failures the transport
   * recovers from by itself go to the console instead. */
  onError: (err: Error, failure: Failure) => void = (err) => console.error(err);

  constructor(signal: Signal, iceServers: IceServer[]) {
    this.#signal = signal;
    this.#iceServers = iceServers;
    this.#open();
  }

  get pc(): RTCPeerConnection {
    return this.#pc;
  }

  set selfId(id: string) {
    this.#selfId = id;
  }

  #open(): void {
    const pc = new RTCPeerConnection({
      iceServers: this.#iceServers,
      bundlePolicy: "max-bundle",
    });
    this.#pc = pc;
    pc.ontrack = (e) => {
      const remote = e.transceiver.mid
        ? this.#remote.get(e.transceiver.mid)
        : undefined;
      if (!remote) return;
      remote.track = e.track;
      this.#emit();
    };
    pc.onconnectionstatechange = () => {
      if (pc !== this.#pc) return;
      this.#wake();
      this.onConnection(pc.connectionState);
      if (this.#disconnectTimer) clearTimeout(this.#disconnectTimer);
      this.#disconnectTimer = null;
      if (pc.connectionState === "connected") this.#announceLive();
      else if (pc.connectionState === "failed") this.restart();
      else if (pc.connectionState === "disconnected")
        this.#disconnectTimer = setTimeout(() => {
          if (pc === this.#pc && pc.connectionState !== "connected")
            this.restart();
        }, DISCONNECTED_GRACE_MS);
    };
  }

  #emit(): void {
    this.onRemotes([...this.#remote.values()]);
  }

  #wake(): void {
    for (const wake of this.#waiting) wake();
    this.#waiting.clear();
  }

  /** Hold a negotiation while the connection is down. The SFU refuses a
   * session's mutations then, and Cloudflare says to pause them while
   * recovering; the connection either comes back or, after
   * DISCONNECTED_GRACE_MS, is replaced, which makes the negotiation stale.
   * A new connection, with nothing negotiated yet, never waits. */
  async #ready(stale: () => boolean): Promise<void> {
    while (!stale()) {
      const state = this.#pc.connectionState;
      const down =
        state === "disconnected" ||
        (state === "connecting" && this.#awaitConnected);
      if (!down) return;
      await new Promise<void>((wake) => this.#waiting.add(wake));
    }
  }

  /** Note a refusal for a session that wasn't up, which goes to the
   * console rather than to the person. */
  #notReady(status: 410 | 425, err: unknown): void {
    console.warn("SFU session not ready, recovering:", err);
    if (status === 425) this.#awaitConnected = true;
  }

  /** A pull or layer change refused for a session that wasn't up. It
   * changed nothing at the SFU and no SDP is waiting on it, so it's tried
   * again with the next reconcile. But a session the SFU goes on calling
   * down while the browser's connection is up is gone, and is replaced.
   * Returns whether that was the refusal. */
  #pullNotReady(err: unknown): boolean {
    const status = notReady(err);
    if (!status) return false;
    this.#notReady(status, err);
    if (
      ++this.#notReadyRuns >= NOT_READY_RUNS &&
      this.#pc.connectionState === "connected"
    )
      this.restart();
    return true;
  }

  /** Run a negotiation after every earlier one. An operation queued before
   * the connection was replaced is dropped, and one it interrupted doesn't
   * count as failed: its SDP belongs to a dead connection, and the new one
   * starts from what's wanted now. The promise never rejects: failures go
   * to `onError`. */
  #enqueue(op: () => Promise<void>): Promise<void> {
    const epoch = this.#epoch;
    const stale = () => epoch !== this.#epoch || this.#closed;
    const run = this.#queue.then(async () => {
      await this.#ready(stale);
      if (stale()) return;
      try {
        await op();
      } catch (err) {
        if (stale()) return;
        // Whether the room carried the request out is unknown, so the two
        // sides may disagree about the session. Start it over.
        if (err instanceof ConnectionLost) return this.restart();
        // The SFU took the session for down in the middle of an exchange,
        // with SDP on one side it never accepted: there's no going on
        // from there, and Cloudflare's recovery is a new session.
        const status = notReady(err);
        if (status) {
          this.#notReady(status, err);
          return this.restart();
        }
        throw err;
      }
    });
    this.#queue = run.catch((err: unknown) =>
      this.#report(err, { kind: "other" }),
    );
    return this.#queue;
  }

  #report(err: unknown, failure: Failure): void {
    this.onError(err instanceof Error ? err : new Error(String(err)), failure);
  }

  /** A negotiation that failed halfway, leaving SDP on one side that the
   * other never took: replace the connection, which is the recovery, and
   * which the person needn't hear about. */
  #recover(what: string, err: unknown): void {
    console.warn(`${what} failed, replacing the connection:`, err);
    this.restart();
  }

  // ---- Publishing ------------------------------------------------------

  /** Publish, swap or stop a local track. Swapping a device (F-7) needs no
   * negotiation: `replaceTrack` keeps the same sender. A track that can't
   * be published goes to `onUnpublished`. */
  setLocal(
    trackName: TrackName,
    track: MediaStreamTrack | null,
  ): Promise<void> {
    const current = this.#local.get(trackName);
    if (track && current) {
      current.track = track;
      return this.#enqueue(async () => {
        await current.transceiver?.sender.replaceTrack(current.track);
      });
    }
    if (track) {
      this.#local.set(trackName, {
        track,
        transceiver: null,
        published: false,
      });
      return this.#enqueue(() => this.#publish([trackName]));
    }
    this.#local.delete(trackName);
    return this.#enqueue(async () => {
      if (current?.transceiver) await this.#unpublish(current.transceiver);
    });
  }

  /** Forget a local track the room has already closed at the SFU (a
   * screen share someone else's took over). There's nothing left to close,
   * so its sender stops without a negotiation, as a refused publish's
   * does; it stops in the queue, so not in the middle of one. */
  dropLocal(trackName: TrackName): void {
    const local = this.#local.get(trackName);
    if (!local) return;
    this.#local.delete(trackName);
    void this.#enqueue(async () => {
      local.transceiver?.stop();
      local.transceiver = null;
      local.published = false;
    });
  }

  async #publish(names: TrackName[]): Promise<void> {
    const pc = this.#pc;
    const added: {
      name: TrackName;
      local: Local;
      transceiver: RTCRtpTransceiver;
    }[] = [];
    for (const name of names) {
      const local = this.#local.get(name);
      // Turned off again, or already published, since this was queued.
      if (!local || local.transceiver) continue;
      const transceiver = pc.addTransceiver(local.track, {
        direction: "sendonly",
        ...(name === "camera"
          ? { sendEncodings: CAMERA_ENCODINGS.map((e) => ({ ...e })) }
          : name === "screen"
            ? { sendEncodings: [{ ...SCREEN_ENCODING }] }
            : {}),
      });
      local.transceiver = transceiver;
      added.push({ name, local, transceiver });
    }
    if (!added.length) return;
    const giveUp = (tracks: typeof added) => {
      for (const { name, local, transceiver } of tracks) {
        transceiver.stop();
        local.transceiver = null;
        local.published = false;
        if (this.#local.get(name) !== local) continue;
        this.#local.delete(name);
        this.onUnpublished(name);
      }
    };
    let failed;
    try {
      await pc.setLocalDescription(await pc.createOffer());
      const res = await this.#signal.request({
        op: "publish",
        offer: pc.localDescription!.sdp,
        tracks: added.map(({ name, transceiver }) => ({
          mid: transceiver.mid!,
          trackName: name,
          simulcast: name === "camera",
        })),
      });
      if (pc !== this.#pc) return;
      failed = res.failed;
      await pc.setRemoteDescription({
        type: "answer",
        sdp: withOpusDtx(res.answer),
      });
    } catch (err) {
      // Not refused, only early or late: a new session publishes them all
      // again, these included.
      if (pc !== this.#pc || err instanceof ConnectionLost || notReady(err))
        throw err;
      // Refused, with no answer to this connection's offer. Rolling it back
      // isn't enough: Chromium then leaves the next sender without a mid.
      // Cloudflare's recovery is a new session, here without these tracks.
      this.#report(err, { kind: "publish", tracks: added.map((a) => a.name) });
      giveUp(added);
      this.restart();
      return;
    }
    const refused = added.filter((a) =>
      failed.some((f) => f.mid === a.transceiver.mid),
    );
    giveUp(refused);
    for (const a of added) if (a.local.transceiver) a.local.published = true;
    this.#announceLive();
    for (const { name } of added) {
      const active = this.#encodings.get(name);
      if (active) await this.#applyEncodings(name, active);
    }
    if (failed.length)
      this.#report(
        new Error(`publish failed: ${failed.map((f) => f.error).join(", ")}`),
        { kind: "publish", tracks: refused.map((a) => a.name) },
      );
  }

  async #unpublish(transceiver: RTCRtpTransceiver): Promise<void> {
    const pc = this.#pc;
    const mid = transceiver.mid;
    transceiver.stop();
    if (!mid) return;
    try {
      await pc.setLocalDescription(await pc.createOffer());
      const { answer } = await this.#signal.request({
        op: "unpublish",
        offer: pc.localDescription!.sdp,
        mids: [mid],
      });
      if (pc !== this.#pc) return;
      if (answer)
        await pc.setRemoteDescription({ type: "answer", sdp: answer });
    } catch (err) {
      if (pc !== this.#pc || err instanceof ConnectionLost || notReady(err))
        throw err;
      // A close that failed may still have closed the track. Left alone, the
      // room would go on listing it, and refuse it when it's turned back on.
      this.#recover("unpublish", err);
    }
  }

  /** Pause the camera encodings nobody pulls (the room says which). */
  setEncodings(trackName: TrackName, active: Rid[]): void {
    this.#encodings.set(trackName, active);
    void this.#enqueue(() => this.#applyEncodings(trackName, active));
  }

  async #applyEncodings(trackName: TrackName, active: Rid[]): Promise<void> {
    const sender = this.#local.get(trackName)?.transceiver?.sender;
    if (!sender) return;
    const params = sender.getParameters();
    if (!params.encodings?.length) return;
    let changed = false;
    for (const enc of params.encodings) {
      const on = enc.rid ? active.some((rid) => rid === enc.rid) : true;
      if (enc.active !== on) {
        enc.active = on;
        changed = true;
      }
    }
    if (changed) await sender.setParameters(params);
  }

  /** Tell the room which of our publications are live: accepted by the SFU
   * on a connection that's up, so their media is reaching it. The room
   * announces a publication as soon as the SFU accepts it, while the
   * publisher's connection is still being set up, and the SFU refuses pulls
   * until its media arrives (Cloudflare's own example waits for the
   * connection before others pull). Others pull again the moment it's
   * live, rather than at their next retry. Sent each time the connection
   * comes up and after each publish on one that's up; the room ignores a
   * publication already live, and a reconnect restates it (`restateLive`). */
  #announceLive(): void {
    if (this.#closed || this.#pc.connectionState !== "connected") return;
    const mids: string[] = [];
    for (const local of this.#local.values()) {
      const mid = local.published ? local.transceiver?.mid : null;
      if (mid) mids.push(mid);
    }
    if (mids.length) this.#signal.send({ type: "live", mids });
  }

  /** The signaling connection came back: say again what's live, in case it
   * was lost with the old socket. */
  restateLive(): void {
    this.#announceLive();
  }

  // ---- Subscribing -----------------------------------------------------

  /** The room's publications changed. One that has just gone live is
   * pulled now: anything still backing off from refused pulls (refused
   * because that media hadn't reached the SFU) starts over. */
  setPublications(publications: PublicationView[]): void {
    const wasLive = new Set(
      this.#publications.filter((p) => p.live).map((p) => p.id),
    );
    this.#publications = publications;
    if (
      publications.some(
        (p) => p.live && p.participantId !== this.#selfId && !wasLive.has(p.id),
      )
    )
      this.#cancelRetry();
    this.#scheduleReconcile();
  }

  /** What this participant wants to receive. Audio is always wanted;
   * the call page decides which cameras, at which layer. */
  setWanted(wanted: Wanted[]): void {
    this.#wanted = new Map(
      wanted.map((w) => [key(w.participantId, w.trackName), w]),
    );
    this.#scheduleReconcile();
  }

  #scheduleReconcile(): void {
    if (this.#reconcileQueued) return;
    this.#reconcileQueued = true;
    void this.#enqueue(async () => {
      this.#reconcileQueued = false;
      await this.#reconcile();
    });
  }

  async #reconcile(): Promise<void> {
    const current = new Map(
      this.#publications
        .filter((p) => p.participantId !== this.#selfId)
        .map((p) => [key(p.participantId, p.trackName), p]),
    );
    const desired = [...this.#wanted.entries()].filter(([k]) => current.has(k));

    // Close subscriptions nobody wants any more, or to publications that
    // ended or were replaced by a reconnecting publisher.
    const stale = [...this.#remote.values()].filter((r) => {
      const k = key(r.participantId, r.trackName);
      return !this.#wanted.has(k) || current.get(k)?.id !== r.publicationId;
    });
    const pc = this.#pc;
    if (stale.length) await this.#unsubscribe(stale);
    // Replaced, if the close failed: the new connection's own reconcile
    // takes it from here.
    if (pc !== this.#pc) return;

    const held = new Map(
      [...this.#remote.values()].map((r) => [
        key(r.participantId, r.trackName),
        r,
      ]),
    );
    for (const [k, w] of desired) {
      const r = held.get(k);
      if (r && w.rid && r.rid && r.rid !== w.rid) {
        let failed;
        try {
          ({ failed } = await this.#signal.request({
            op: "layer",
            mid: r.mid,
            rid: w.rid,
          }));
        } catch (err) {
          if (err instanceof ConnectionLost) throw err;
          // The layer stays as it was meanwhile, which is no failure to
          // show.
          if (!this.#pullNotReady(err))
            console.warn("layer change failed, trying again:", err);
          this.#retryLater();
          return;
        }
        this.#notReadyRuns = 0;
        if (!failed.length) r.rid = w.rid;
      }
    }

    const add = desired
      .filter(([k]) => !held.has(k))
      .map(([k, w]) => ({ w, pub: current.get(k)! }));
    if (!add.length) {
      this.#retries = 0;
      return;
    }
    const missing = await this.#subscribe(add);
    if (missing) this.#retryLater();
    else this.#retries = 0;
  }

  /** Try failed subscriptions again. A publication is announced as soon as
   * the SFU accepts it, which is before its publisher's media arrives, and
   * the SFU refuses a pull until then: its error reference says to retry
   * `not_found_track_error` and `empty_track_error`. */
  #retryLater(): void {
    if (this.#retryTimer || this.#closed) return;
    const delay = Math.min(RETRY_MIN_MS * 2 ** this.#retries++, RETRY_MAX_MS);
    this.#retryTimer = setTimeout(() => {
      this.#retryTimer = null;
      this.#scheduleReconcile();
    }, delay);
  }

  #cancelRetry(): void {
    if (this.#retryTimer) clearTimeout(this.#retryTimer);
    this.#retryTimer = null;
    this.#retries = 0;
  }

  /** Returns whether any of them failed and should be tried again. */
  async #subscribe(
    add: { w: Wanted; pub: PublicationView }[],
  ): Promise<boolean> {
    const pc = this.#pc;
    let result;
    try {
      result = await this.#signal.request({
        op: "subscribe",
        tracks: add.map(({ w }) => ({
          participantId: w.participantId,
          trackName: w.trackName,
          ...(w.rid ? { rid: w.rid } : {}),
        })),
      });
    } catch (err) {
      if (pc !== this.#pc || err instanceof ConnectionLost) throw err;
      if (!this.#pullNotReady(err)) {
        console.warn("pull failed, trying again:", err);
        if (++this.#pullFailures === PULL_FAILURES_SHOWN)
          this.#report(err, { kind: "pull" });
      }
      return true;
    }
    this.#notReadyRuns = 0;
    this.#pullFailures = 0;
    // These belong to the session of a connection since replaced.
    if (pc !== this.#pc) return false;
    const { offer, tracks } = result;
    let held = 0;
    for (const t of tracks) {
      if (!t.mid) continue;
      const pub = add.find(
        ({ w }) =>
          w.participantId === t.participantId && w.trackName === t.trackName,
      )?.pub;
      if (!pub) continue;
      held++;
      this.#remote.set(t.mid, {
        mid: t.mid,
        participantId: t.participantId,
        trackName: t.trackName,
        publicationId: pub.id,
        rid: pub.simulcast ? (t.rid ?? "h") : null,
        track: null,
      });
    }
    if (offer) {
      try {
        await pc.setRemoteDescription({ type: "offer", sdp: offer });
        await pc.setLocalDescription(await pc.createAnswer());
        await this.#signal.request({
          op: "renegotiate",
          answer: pc.localDescription!.sdp,
        });
      } catch (err) {
        if (pc !== this.#pc || err instanceof ConnectionLost || notReady(err))
          throw err;
        // The SFU waits on an answer it may never have taken.
        this.#recover("renegotiation", err);
        return false;
      }
    }
    this.#emit();
    return held < add.length;
  }

  async #unsubscribe(stale: Remote[]): Promise<void> {
    const pc = this.#pc;
    const mids: string[] = [];
    for (const r of stale) {
      this.#remote.delete(r.mid);
      const t = pc.getTransceivers().find((x) => x.mid === r.mid);
      if (t && t.currentDirection !== "stopped") {
        t.stop();
        mids.push(r.mid);
      }
    }
    this.#emit();
    if (!mids.length) return;
    try {
      await pc.setLocalDescription(await pc.createOffer());
      const { answer } = await this.#signal.request({
        op: "unsubscribe",
        offer: pc.localDescription!.sdp,
        mids,
      });
      if (pc !== this.#pc) return;
      if (answer)
        await pc.setRemoteDescription({ type: "answer", sdp: answer });
    } catch (err) {
      if (pc !== this.#pc || err instanceof ConnectionLost || notReady(err))
        throw err;
      // The offer is left without an answer.
      this.#recover("unsubscribe", err);
    }
  }

  // ---- Recovery --------------------------------------------------------

  /** Replace the connection: a new SFU session, everything republished and
   * resubscribed. For a connection that failed, and for a reconnect that
   * came back as a new participant (its seat had expired). */
  restart(): void {
    if (this.#closed) return;
    this.#epoch++;
    this.#wake();
    this.#notReadyRuns = 0;
    this.#pullFailures = 0;
    this.#queue = Promise.resolve();
    this.#reconcileQueued = false;
    this.#cancelRetry();
    this.#pc.close();
    this.#remote.clear();
    this.#emit();
    for (const local of this.#local.values()) {
      local.transceiver = null;
      local.published = false;
    }
    this.#open();
    void this.#enqueue(async () => {
      await this.#signal.request({ op: "reset" });
    });
    // One at a time, so that one the room refuses (a screen, when someone
    // else has started sharing) doesn't take the others with it.
    for (const name of this.#local.keys())
      void this.#enqueue(() => this.#publish([name]));
    this.#scheduleReconcile();
  }

  close(): void {
    this.#closed = true;
    this.#wake();
    this.#cancelRetry();
    if (this.#disconnectTimer) clearTimeout(this.#disconnectTimer);
    this.#pc.close();
    for (const { track } of this.#local.values()) track.stop();
  }
}
