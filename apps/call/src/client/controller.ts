// One call, outside Svelte: the signaling connection, the media transport,
// stats, the active speaker, and local devices, with a snapshot the call
// view reads by subscribing. Pages report what they render (tile
// sizes and visibility); the controller decides what to pull.

import { SCREEN_COST, videoPlan, type Tile } from "../shared/layers.ts";
import type {
  ChatMessage,
  HostAction,
  ParticipantView,
  Profile,
  PublicationView,
  Quality,
  ServerMessage,
  TrackName,
} from "../shared/protocol.ts";
import { SpeakerTracker } from "../shared/speaker.ts";
import type { JoinGrant } from "./api.ts";
import { getCamera, getMic, getScreen, type DeviceChoice } from "./media.ts";
import {
  loadStudioChoice,
  saveStudioChoice,
  startStudioAudio,
  type StudioAudio,
} from "./studio-audio.ts";
import {
  callProblem,
  deviceProblem,
  GENERIC,
  type Failure,
} from "./problems.ts";
import { RequestFailed, Signal, type SignalState } from "./signal.ts";
import { STATS_INTERVAL_MS, StatsCollector, qualityOf } from "./stats.ts";
import { CallTransport, type Remote, type Wanted } from "./transport.ts";

const SPEAKER_POLL_MS = 200;
/** Consecutive poor samples before pulling only the speaker's lowest layer. */
const DEGRADE_AFTER = 2;

export interface Snapshot {
  self: ParticipantView | null;
  participants: ParticipantView[];
  publications: PublicationView[];
  remotes: Remote[];
  chat: ChatMessage[];
  locked: boolean;
  profile: Profile;
  budgetWarning: boolean;
  signal: SignalState;
  connection: RTCPeerConnectionState;
  speaker: string | null;
  quality: Quality | null;
  degraded: boolean;
  camera: MediaStreamTrack | null;
  screen: MediaStreamTrack | null;
  micOn: boolean;
  cameraOn: boolean;
  /** Whether studio audio is wanted: the mic treated before it's sent
      (studio-audio.ts), once there's a mic and the treatment runs. */
  studio: boolean;
  /** The latest notice, until its toast is dismissed. */
  notice: Notice | null;
}

export interface Notice {
  /** Each its own, so the same message twice is two toasts. */
  id: number;
  tone: "error" | "info";
  /** In plain words. */
  message: string;
  /** The technical account, for the toast's "Debug message" to copy. */
  debug: string | null;
}

/** On a Mac, rather than an iPad, which also says "Macintosh". */
const onMac = () =>
  /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints <= 1;
// iPadOS reports itself as a Mac, told apart by its touch screen.
const onIOS = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

export class CallController {
  readonly signal: Signal;
  readonly transport: CallTransport;
  readonly #stats: StatsCollector;
  readonly #speakers = new SpeakerTracker();
  #choice: DeviceChoice;
  /** The mic as captured. What's sent is `#studio`'s track while studio
      audio runs, this otherwise. */
  #mic: MediaStreamTrack | null;
  #studio: StudioAudio | null = null;
  /** Every change to what the mic sends, one after another: a device
      switch and studio audio turning on can't interleave, each finding
      the mic the one before it left. */
  #micQueue: Promise<void> = Promise.resolve();
  #tiles = new Map<string, Tile>();
  #wantTimer: ReturnType<typeof setTimeout> | null = null;
  #timers: ReturnType<typeof setInterval>[] = [];
  #poorSamples = 0;
  #listeners = new Set<() => void>();
  #snap: Snapshot;
  /** Controls waiting for their device to open. */
  #opening = new Set<TrackName>();
  #disposed = false;

  constructor(
    slug: string,
    guestName: string | null,
    grant: JoinGrant,
    local: { mic: MediaStreamTrack | null; camera: MediaStreamTrack | null },
    choice: DeviceChoice,
  ) {
    this.#choice = choice;
    this.#mic = local.mic;
    this.#snap = {
      self: null,
      participants: [],
      publications: [],
      remotes: [],
      chat: [],
      locked: false,
      profile: "standard",
      budgetWarning: false,
      signal: { kind: "connecting" },
      connection: "new",
      speaker: null,
      quality: null,
      degraded: false,
      camera: local.camera,
      screen: null,
      micOn: !!local.mic?.enabled,
      cameraOn: !!local.camera,
      studio: loadStudioChoice(),
      notice: null,
    };

    this.signal = new Signal(slug, guestName);
    this.transport = new CallTransport(this.signal, grant.iceServers);
    this.#stats = new StatsCollector(() => this.transport.pc);
    this.signal.onMessage = (m) => this.#onMessage(m);
    this.signal.onState = (state) => this.#set({ signal: state });
    this.transport.onRemotes = (remotes) => this.#set({ remotes });
    this.transport.onConnection = (connection) => this.#set({ connection });
    this.transport.onUnpublished = (name) => this.#unpublished(name);
    this.transport.onError = (err, failure) => this.#failed(err, failure);

    // Publish what the pre-join screen captured. These queue behind the
    // signaling connection, which the transport waits for.
    if (local.mic) {
      void this.transport.setLocal("mic", local.mic);
      // Swapped in once it runs, rather than holding the publish for it.
      if (this.#snap.studio) this.#treatMic();
    }
    if (local.camera) void this.transport.setLocal("camera", local.camera);
    this.signal.connect(grant);

    this.#timers.push(setInterval(() => this.#pollSpeaker(), SPEAKER_POLL_MS));
    this.#timers.push(
      setInterval(() => void this.#sendStats(), STATS_INTERVAL_MS),
    );
    navigator.mediaDevices.addEventListener(
      "devicechange",
      this.#onDeviceChange,
    );
    document.addEventListener("visibilitychange", this.#updateWanted);
  }

  // ---- Store -------------------------------------------------------------

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  getSnapshot = (): Snapshot => this.#snap;

  #set(patch: Partial<Snapshot>): void {
    this.#snap = { ...this.#snap, ...patch };
    for (const l of this.#listeners) l();
  }

  // ---- From the room -----------------------------------------------------

  #onMessage(msg: ServerMessage): void {
    switch (msg.type) {
      case "welcome": {
        const previous = this.#snap.self?.id;
        this.transport.selfId = msg.self.id;
        this.#set({
          self: msg.self,
          participants: msg.participants,
          publications: msg.publications,
          locked: msg.locked,
          profile: msg.profile,
          budgetWarning: msg.budgetWarning,
          chat: msg.chat,
        });
        // Back as a different participant: the old seat expired with
        // everything published on it. Start the media over.
        if (previous && previous !== msg.self.id) this.transport.restart();
        this.transport.setPublications(msg.publications);
        this.#sendState();
        this.transport.restateLive();
        this.#updateWanted();
        return;
      }
      case "roster":
        this.#set({
          participants: msg.participants,
          locked: msg.locked,
          self:
            msg.participants.find((p) => p.id === this.#snap.self?.id) ??
            this.#snap.self,
        });
        return;
      case "publications":
        this.#set({ publications: msg.publications });
        this.transport.setPublications(msg.publications);
        this.#updateWanted();
        return;
      case "chat":
        this.#set({ chat: [...this.#snap.chat, msg.message] });
        return;
      case "encodings":
        this.transport.setEncodings(msg.trackName, msg.active);
        return;
      case "muted-by-host":
        this.#setMicEnabled(false);
        this.#set({ micOn: false });
        this.#sendState();
        return;
      case "profile":
        this.#set({ profile: msg.profile });
        this.#updateWanted();
        return;
      case "error":
        this.showError(new Error(msg.error), "a refusal from the room");
        return;
      case "screen-taken":
        this.#screenTaken(msg.by);
        return;
      case "end":
      case "pong":
      case "response":
        return;
    }
  }

  #sendState(): void {
    const { micOn, cameraOn } = this.#snap;
    this.signal.send({ type: "state", micOn, cameraOn });
  }

  // ---- What to pull --------------------------------------------------------

  /** A tile's rendered size and visibility, from the page. */
  reportTile(tile: Tile | { participantId: string; gone: true }): void {
    if ("gone" in tile) this.#tiles.delete(tile.participantId);
    else this.#tiles.set(tile.participantId, tile);
    // Resizes come in bursts; decide once they settle.
    if (this.#wantTimer) clearTimeout(this.#wantTimer);
    this.#wantTimer = setTimeout(this.#updateWanted, 150);
  }

  #updateWanted = (): void => {
    const hidden = document.visibilityState !== "visible";
    const tiles = [...this.#tiles.values()].map((t) => ({
      ...t,
      visible: t.visible && !hidden,
    }));
    const watchingScreen =
      !hidden &&
      this.#snap.publications.some(
        (p) =>
          p.trackName === "screen" && p.participantId !== this.#snap.self?.id,
      );
    const plan = videoPlan(tiles, this.#snap.profile, this.#speakers.speakers, {
      degraded: this.#snap.degraded,
      reserved: watchingScreen ? SCREEN_COST : 0,
    });
    const wanted: Wanted[] = [];
    for (const p of this.#snap.publications) {
      if (p.participantId === this.#snap.self?.id) continue;
      if (p.trackName === "mic")
        wanted.push({ participantId: p.participantId, trackName: "mic" });
      else if (p.trackName === "screen") {
        if (!hidden)
          wanted.push({ participantId: p.participantId, trackName: "screen" });
      } else {
        const rid = plan.get(p.participantId);
        if (rid)
          wanted.push({
            participantId: p.participantId,
            trackName: "camera",
            rid,
          });
      }
    }
    this.transport.setWanted(wanted);
  };

  #pollSpeaker(): void {
    const levels = new Map<string, number>();
    const byMid = new Map(this.#snap.remotes.map((r) => [r.mid, r]));
    for (const t of this.transport.pc.getTransceivers()) {
      const r = t.mid ? byMid.get(t.mid) : undefined;
      if (!r || r.trackName !== "mic") continue;
      const level = t.receiver.getSynchronizationSources()[0]?.audioLevel ?? 0;
      levels.set(r.participantId, level);
    }
    const before = this.#speakers.speakers.join();
    const speaker = this.#speakers.update(levels, performance.now());
    if (speaker !== this.#snap.speaker) this.#set({ speaker });
    // Audio-first and degraded plans follow the speakers.
    if (
      this.#speakers.speakers.join() !== before &&
      (this.#snap.profile === "audio-first" || this.#snap.degraded)
    )
      this.#updateWanted();
  }

  async #sendStats(): Promise<void> {
    if (this.#snap.signal.kind !== "open") return;
    try {
      const sample = await this.#stats.sample();
      const quality = qualityOf(sample);
      this.#poorSamples = quality === "poor" ? this.#poorSamples + 1 : 0;
      const degraded = this.#poorSamples >= DEGRADE_AFTER;
      if (degraded !== this.#snap.degraded || quality !== this.#snap.quality) {
        this.#set({ quality, degraded });
        this.#updateWanted();
      }
      this.signal.send({ type: "stats", samples: [sample], quality });
    } catch (err) {
      console.warn("stats", err);
    }
  }

  #noticeId = 0;

  #notify(tone: Notice["tone"], message: string, debug: string | null): void {
    this.#set({ notice: { id: ++this.#noticeId, tone, message, debug } });
  }

  /** Show an error nothing more specific explains. */
  showError = (err: unknown, what = "an unexpected error"): void => {
    console.error(err);
    this.#notify("error", GENERIC, this.#debug(err, what));
  };

  #failed(err: Error, failure: Failure): void {
    console.error(err);
    const what =
      failure.kind === "publish"
        ? `publishing ${failure.tracks.join(", ") || "tracks"}`
        : failure.kind === "pull"
          ? "receiving media (pulls keep failing)"
          : "a negotiation with the media server";
    this.#notify("error", callProblem(failure), this.#debug(err, what));
  }

  /** A device that wouldn't open, said plainly or, for a screen picker
   * that was closed, not at all. */
  #deviceFailed(device: TrackName, err: unknown): void {
    const message = deviceProblem(device, err, {
      mac: onMac(),
      ios: onIOS(),
    });
    if (!message) return console.info(`${device} not opened:`, err);
    console.error(err);
    this.#notify("error", message, this.#debug(err, `opening the ${device}`));
  }

  #debug(err: unknown, what: string): string {
    const e = err instanceof Error || err instanceof DOMException ? err : null;
    const sfu = err instanceof RequestFailed ? err.sfu : null;
    const { connection, signal, self } = this.#snap;
    return [
      `What: ${what}`,
      `Error: ${e ? `${e.name}: ${e.message}` : String(err)}`,
      ...(sfu ? [`SFU: ${sfu.status}${sfu.code ? ` ${sfu.code}` : ""}`] : []),
      `Time: ${new Date().toISOString()}`,
      `Room: ${this.signal.slug}`,
      `Participant: ${self?.id ?? "not yet seated"}`,
      `Media connection: ${connection}; signaling: ${signal.kind}`,
      `Browser: ${navigator.userAgent}`,
    ].join("\n");
  }

  /** Dismiss a notice, if it's still the one shown: a toast on its way out
   * mustn't take a newer notice with it. */
  dismissNotice = (id: number): void => {
    if (this.#snap.notice?.id === id) this.#set({ notice: null });
  };

  /** Someone else's screen share took over from ours. The room has closed
   * it at the SFU already, so it goes without a negotiation. */
  #screenTaken(by: string): void {
    const track = this.#snap.screen;
    if (!track) return;
    track.stop();
    this.#set({ screen: null });
    this.transport.dropLocal("screen");
    const name = this.#snap.participants.find((p) => p.id === by)?.name;
    this.#notify(
      "info",
      `${name ?? "Someone else"} is sharing their screen now, so yours has stopped.`,
      null,
    );
  }

  // ---- Controls ------------------------------------------------------------

  /** Open a device for a control. Null if there's nothing to do with it:
   * it's already opening (a second click would open it twice, and nothing
   * would stop the first), the call was left meanwhile, or it wouldn't
   * open, which the person is told. */
  async #open(
    name: TrackName,
    open: () => Promise<MediaStreamTrack>,
  ): Promise<MediaStreamTrack | null> {
    if (this.#opening.has(name)) return null;
    this.#opening.add(name);
    try {
      const track = await open();
      if (!this.#disposed) return track;
      track.stop();
      return null;
    } catch (err) {
      if (!this.#disposed) this.#deviceFailed(name, err);
      return null;
    } finally {
      this.#opening.delete(name);
    }
  }

  /** The transport gave up on one of our tracks, so show it as off rather
   * than as on with nobody receiving it. Turning it on tries again. */
  #unpublished(name: TrackName): void {
    if (name === "mic") {
      this.#studio?.close();
      this.#studio = null;
      this.#mic?.stop();
      this.#mic = null;
      this.#set({ micOn: false });
    } else if (name === "camera") {
      this.#snap.camera?.stop();
      this.#set({ camera: null, cameraOn: false });
    } else {
      this.#snap.screen?.stop();
      this.#set({ screen: null });
    }
    this.#sendState();
  }

  async toggleMic(): Promise<void> {
    if (!this.#mic) {
      const mic = await this.#open("mic", () =>
        getMic(this.#choice.mic || undefined),
      );
      if (!mic) return;
      this.#set({ micOn: true });
      this.#sendState();
      await this.#putMic(mic);
    } else {
      const on = !this.#mic.enabled;
      this.#setMicEnabled(on);
      this.#set({ micOn: on });
      this.#sendState();
    }
  }

  /** Mutes or unmutes: the capture, and the treated track when studio
   * audio runs, so the treatment's output is silenced at the sender and
   * not only by the silence going into it. */
  #setMicEnabled(on: boolean): void {
    if (this.#mic) this.#mic.enabled = on;
    if (this.#studio) this.#studio.track.enabled = on;
  }

  /** Puts a newly captured mic on the call, treated if studio audio is
   * wanted, in place of the one before, which is then released. */
  #putMic(next: MediaStreamTrack): Promise<void> {
    return this.#queueMic(async () => {
      if (this.#disposed) return next.stop();
      const studio = this.#snap.studio ? await this.#startStudio(next) : null;
      if (this.#disposed) {
        studio?.close();
        return next.stop();
      }
      const [oldMic, oldStudio] = [this.#mic, this.#studio];
      this.#mic = next;
      this.#studio = studio;
      this.#setMicEnabled(this.#snap.micOn);
      await this.transport.setLocal("mic", studio?.track ?? next);
      oldStudio?.close();
      if (oldMic !== next) oldMic?.stop();
    });
  }

  /** Brings what the mic sends in line with whether studio audio is
   * wanted, on the mic there is. */
  #treatMic(): void {
    void this.#queueMic(async () => {
      const mic = this.#mic;
      if (!mic || this.#disposed || this.#snap.studio === !!this.#studio)
        return;
      if (this.#studio) {
        const old = this.#studio;
        this.#studio = null;
        await this.transport.setLocal("mic", mic);
        old.close();
        return;
      }
      const studio = await this.#startStudio(mic);
      // Turned off, or the mic replaced or released, while it started.
      if (!studio) return;
      if (this.#disposed || mic !== this.#mic || !this.#snap.studio)
        return studio.close();
      this.#studio = studio;
      this.#setMicEnabled(this.#snap.micOn);
      await this.transport.setLocal("mic", studio.track);
    });
  }

  #queueMic(run: () => Promise<void>): Promise<void> {
    const next = this.#micQueue.then(run);
    this.#micQueue = next.catch(() => undefined);
    return next;
  }

  /** Studio audio for a mic, or null, having said so, where it won't run:
   * the call goes on with the mic untreated rather than without it. */
  async #startStudio(mic: MediaStreamTrack): Promise<StudioAudio | null> {
    try {
      const studio: StudioAudio = await startStudioAudio(mic, (reason) =>
        this.#studioStopped(studio, reason),
      );
      return studio;
    } catch (err) {
      this.#studioFailed(
        "Studio audio couldn't start in this browser, so your mic is on without it.",
        err,
        "starting studio audio",
      );
      return null;
    }
  }

  /** A running treatment stopped (the system took the audio, on iOS a
   * phone call): the untreated mic goes back on the call. */
  #studioStopped(studio: StudioAudio, reason: string): void {
    void this.#queueMic(async () => {
      if (this.#studio !== studio) return;
      this.#studio = null;
      if (this.#mic) await this.transport.setLocal("mic", this.#mic);
      studio.close();
      this.#studioFailed(
        "Studio audio stopped, so your mic is on without it.",
        new Error(reason),
        "running studio audio",
      );
    });
  }

  /** Studio audio is off for this call, not for the next: what stopped it
   * may not be there then. */
  #studioFailed(message: string, err: unknown, what: string): void {
    console.error(err);
    this.#set({ studio: false });
    this.#notify("info", message, this.#debug(err, what));
  }

  /** Studio audio on or off, here and for the calls after. */
  toggleStudio(): void {
    const on = !this.#snap.studio;
    saveStudioChoice(on);
    this.#set({ studio: on });
    this.#treatMic();
  }

  /** Off releases the camera and unpublishes it, so the light goes out and
   * no black frames are sent. */
  async toggleCamera(): Promise<void> {
    const current = this.#snap.camera;
    if (current) {
      current.stop();
      this.#set({ camera: null, cameraOn: false });
      this.#sendState();
      await this.transport.setLocal("camera", null);
    } else {
      const track = await this.#open("camera", () =>
        getCamera(this.#choice.camera || undefined),
      );
      if (!track) return;
      this.#set({ camera: track, cameraOn: true });
      this.#sendState();
      await this.transport.setLocal("camera", track);
    }
  }

  async shareScreen(): Promise<void> {
    const track = await this.#open("screen", () => getScreen());
    if (!track) return;
    track.addEventListener("ended", () => void this.stopScreen());
    this.#set({ screen: track });
    await this.transport.setLocal("screen", track);
  }

  async stopScreen(): Promise<void> {
    const track = this.#snap.screen;
    if (!track) return;
    track.stop();
    this.#set({ screen: null });
    await this.transport.setLocal("screen", null);
  }

  /** Switch a device mid-call (F-7), without renegotiating. */
  async switchDevice(kind: "camera" | "mic", deviceId: string): Promise<void> {
    this.#choice = { ...this.#choice, [kind]: deviceId };
    if (kind === "mic" && this.#mic) {
      await this.#putMic(await getMic(deviceId || undefined));
    }
    if (kind === "camera" && this.#snap.camera) {
      const old = this.#snap.camera;
      const next = await getCamera(deviceId || undefined);
      this.#set({ camera: next });
      await this.transport.setLocal("camera", next);
      old.stop();
    }
  }

  setSpeakerDevice(deviceId: string): void {
    this.#choice = { ...this.#choice, speaker: deviceId };
  }

  get choice(): DeviceChoice {
    return this.#choice;
  }

  /** On "system default", follow the system when a headset is plugged in or
   * out (C-3): reopen the mic and swap it in if it's now another device. */
  #onDeviceChange = async (): Promise<void> => {
    if (this.#choice.mic || !this.#mic) return;
    // Out of any press, so a refusal has no one to tell: keep the mic there is.
    const next = await getMic().catch(() => null);
    if (!next || !this.#mic) return next?.stop();
    if (next.getSettings().deviceId === this.#mic.getSettings().deviceId) {
      next.stop();
      return;
    }
    await this.#putMic(next);
  };

  sendChat(text: string): void {
    this.signal.send({ type: "chat", text });
  }

  host(command: HostAction): void {
    this.signal.send({ type: "host", command });
  }

  leave(): void {
    this.signal.leave();
    this.dispose();
  }

  dispose(): void {
    this.#disposed = true;
    if (this.#wantTimer) clearTimeout(this.#wantTimer);
    for (const t of this.#timers) clearInterval(t);
    navigator.mediaDevices.removeEventListener(
      "devicechange",
      this.#onDeviceChange,
    );
    document.removeEventListener("visibilitychange", this.#updateWanted);
    this.#snap.screen?.stop();
    this.#snap.camera?.stop();
    this.#studio?.close();
    this.#mic?.stop();
    this.transport.close();
  }
}
