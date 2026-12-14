// The browser's media transport: one RTCPeerConnection to the SFU, carrying
// this participant's publications and every subscription. The SFU requires
// each session's mutations to run one at a time, each finished (SDP applied
// and, for an SFU offer, the answer accepted) before the next starts, so
// every negotiation goes through one queue here. The room makes the API
// calls; this side owns the SDP.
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
import type { Signal } from "./signal.ts";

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

/** The camera's simulcast encodings: 720p, 360p and 180p, with the
 * planning bitrates from the bandwidth budget. Names sort best first, as
 * the SFU's `asciibetical` fallback expects. */
const CAMERA_ENCODINGS: RTCRtpEncodingParameters[] = [
  { rid: "f", maxBitrate: 1_700_000 },
  { rid: "h", scaleResolutionDownBy: 2, maxBitrate: 450_000 },
  { rid: "q", scaleResolutionDownBy: 4, maxBitrate: 150_000 },
];
const SCREEN_ENCODING: RTCRtpEncodingParameters = { maxBitrate: 2_500_000 };

/** How long a `disconnected` connection gets to come back by itself before
 * it's replaced. ICE consent checks fail after about this long anyway. */
const DISCONNECTED_GRACE_MS = 5000;
const GATHER_TIMEOUT_MS = 2500;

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

function gathered(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      pc.removeEventListener("icegatheringstatechange", check);
      clearTimeout(timer);
      resolve();
    };
    const check = () => pc.iceGatheringState === "complete" && done();
    const timer = setTimeout(done, GATHER_TIMEOUT_MS);
    pc.addEventListener("icegatheringstatechange", check);
  });
}

export class CallTransport {
  readonly #signal: Signal;
  #iceServers: IceServer[];
  #pc!: RTCPeerConnection;
  #epoch = 0;
  #queue: Promise<void> = Promise.resolve();
  #reconcileQueued = false;
  #disconnectTimer: ReturnType<typeof setTimeout> | null = null;
  #local = new Map<
    TrackName,
    { track: MediaStreamTrack; transceiver: RTCRtpTransceiver | null }
  >();
  #encodings = new Map<TrackName, Rid[]>();
  #remote = new Map<string, Remote>();
  #wanted = new Map<string, Wanted>();
  #publications: PublicationView[] = [];
  #selfId = "";
  #closed = false;

  onRemotes: (remotes: Remote[]) => void = () => {};
  onConnection: (state: RTCPeerConnectionState) => void = () => {};
  onError: (err: Error) => void = (err) => console.error(err);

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
      iceServers: this.#iceServers as RTCIceServer[],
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
      this.onConnection(pc.connectionState);
      if (this.#disconnectTimer) clearTimeout(this.#disconnectTimer);
      this.#disconnectTimer = null;
      if (pc.connectionState === "failed") this.restart();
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

  /** Run a negotiation after every earlier one. An operation queued before
   * the connection was replaced is dropped: its SDP belongs to a dead
   * connection. */
  #enqueue(op: () => Promise<void>): Promise<void> {
    const epoch = this.#epoch;
    const run = this.#queue.then(async () => {
      if (epoch !== this.#epoch || this.#closed) return;
      await op();
    });
    this.#queue = run.catch((err: unknown) => {
      if (epoch === this.#epoch && !this.#closed)
        this.onError(err instanceof Error ? err : new Error(String(err)));
    });
    return run;
  }

  // ---- Publishing ------------------------------------------------------

  /** Publish, swap or stop a local track. Swapping a device (F-7) needs no
   * negotiation: `replaceTrack` keeps the same sender. */
  setLocal(
    trackName: TrackName,
    track: MediaStreamTrack | null,
  ): Promise<void> {
    return this.#enqueue(async () => {
      const current = this.#local.get(trackName);
      if (track && current?.transceiver) {
        await current.transceiver.sender.replaceTrack(track);
        current.track = track;
      } else if (track) {
        this.#local.set(trackName, { track, transceiver: null });
        await this.#publish([trackName]);
      } else if (current) {
        this.#local.delete(trackName);
        if (current.transceiver) await this.#unpublish(current.transceiver);
      }
    });
  }

  async #publish(names: TrackName[]): Promise<void> {
    const pc = this.#pc;
    const added: { name: TrackName; transceiver: RTCRtpTransceiver }[] = [];
    for (const name of names) {
      const local = this.#local.get(name)!;
      const transceiver = pc.addTransceiver(local.track, {
        direction: "sendonly",
        ...(name === "camera"
          ? { sendEncodings: CAMERA_ENCODINGS.map((e) => ({ ...e })) }
          : name === "screen"
            ? { sendEncodings: [{ ...SCREEN_ENCODING }] }
            : {}),
      });
      local.transceiver = transceiver;
      added.push({ name, transceiver });
    }
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc);
    const { answer, failed } = await this.#signal.request({
      op: "publish",
      offer: pc.localDescription!.sdp,
      tracks: added.map(({ name, transceiver }) => ({
        mid: transceiver.mid!,
        trackName: name,
        simulcast: name === "camera",
      })),
    });
    await pc.setRemoteDescription({ type: "answer", sdp: withOpusDtx(answer) });
    for (const { name } of added) {
      const active = this.#encodings.get(name);
      if (active) await this.#applyEncodings(name, active);
    }
    if (failed.length)
      throw new Error(
        `publish failed: ${failed.map((f) => f.error).join(", ")}`,
      );
  }

  async #unpublish(transceiver: RTCRtpTransceiver): Promise<void> {
    const pc = this.#pc;
    const mid = transceiver.mid;
    transceiver.stop();
    if (!mid) return;
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc);
    const { answer } = await this.#signal.request({
      op: "unpublish",
      offer: pc.localDescription!.sdp,
      mids: [mid],
    });
    if (answer) await pc.setRemoteDescription({ type: "answer", sdp: answer });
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
      const on = enc.rid ? active.includes(enc.rid as Rid) : true;
      if (enc.active !== on) {
        enc.active = on;
        changed = true;
      }
    }
    if (changed) await sender.setParameters(params);
  }

  // ---- Subscribing -----------------------------------------------------

  /** The room's publications changed. */
  setPublications(publications: PublicationView[]): void {
    this.#publications = publications;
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
    if (stale.length) await this.#unsubscribe(stale);

    const held = new Map(
      [...this.#remote.values()].map((r) => [
        key(r.participantId, r.trackName),
        r,
      ]),
    );
    for (const [k, w] of desired) {
      const r = held.get(k);
      if (r && w.rid && r.rid && r.rid !== w.rid) {
        const { failed } = await this.#signal.request({
          op: "layer",
          mid: r.mid,
          rid: w.rid,
        });
        if (!failed.length) r.rid = w.rid;
      }
    }

    const add = desired
      .filter(([k]) => !held.has(k))
      .map(([k, w]) => ({ w, pub: current.get(k)! }));
    if (add.length) await this.#subscribe(add);
  }

  async #subscribe(add: { w: Wanted; pub: PublicationView }[]): Promise<void> {
    const pc = this.#pc;
    const { offer, tracks } = await this.#signal.request({
      op: "subscribe",
      tracks: add.map(({ w }) => ({
        participantId: w.participantId,
        trackName: w.trackName,
        ...(w.rid ? { rid: w.rid } : {}),
      })),
    });
    for (const t of tracks) {
      if (!t.mid) continue;
      const pub = add.find(
        ({ w }) =>
          w.participantId === t.participantId && w.trackName === t.trackName,
      )?.pub;
      if (!pub) continue;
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
      await pc.setRemoteDescription({ type: "offer", sdp: offer });
      await pc.setLocalDescription(await pc.createAnswer());
      await gathered(pc);
      await this.#signal.request({
        op: "renegotiate",
        answer: pc.localDescription!.sdp,
      });
    }
    this.#emit();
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
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc);
    const { answer } = await this.#signal.request({
      op: "unsubscribe",
      offer: pc.localDescription!.sdp,
      mids,
    });
    if (answer) await pc.setRemoteDescription({ type: "answer", sdp: answer });
  }

  // ---- Recovery --------------------------------------------------------

  /** Replace the connection: a new SFU session, everything republished and
   * resubscribed. For a connection that failed, and for a reconnect that
   * came back as a new participant (its seat had expired). */
  restart(): void {
    if (this.#closed) return;
    this.#epoch++;
    this.#queue = Promise.resolve();
    this.#reconcileQueued = false;
    this.#pc.close();
    this.#remote.clear();
    this.#emit();
    for (const local of this.#local.values()) local.transceiver = null;
    this.#open();
    void this.#enqueue(async () => {
      await this.#signal.request({ op: "reset" });
      const names = [...this.#local.keys()];
      if (names.length) await this.#publish(names);
      await this.#reconcile();
    });
  }

  close(): void {
    this.#closed = true;
    this.#pc.close();
    for (const { track } of this.#local.values()) track.stop();
  }
}
