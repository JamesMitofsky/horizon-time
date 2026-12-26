// Studio audio: the mic passed through a speech-enhancement model before
// it's sent, so the call hears the speaker and not the room. It runs on
// top of what getUserMedia already does (echo cancellation, the browser's
// own noise suppression, gain control; `getMic` in media.ts), which stays
// on: the browser's suppressor is a classic statistical one that steadies
// a hum or a fan, and the model is what takes out what it leaves, a
// keyboard, a dog, a siren.
//
// The model is GTCRN (Rong et al., ICASSP 2024, MIT), as built for an
// AudioWorklet by @sapphi-red/web-noise-suppressor (MIT). At 48.2 K
// parameters and 33 MMACs a second it costs about what RNNoise does, the
// usual choice in a browser, and beats it plainly on both of its authors'
// test sets (DNSMOS background 3.90 to RNNoise's 3.45 on DNS3; PESQ 2.87 to
// 2.29 on VCTK-DEMAND). It works at 16 kHz, so what the call hears of the
// speaker stops at 8 kHz while it's on: the price of the stronger
// suppression, and why it can be turned off, though it starts on. The library
// resamples from and to the 48 kHz context itself.
//
// Its code and its model load only when studio audio is first turned on
// (the import below and the fetch), not with the call page.

import * as z from "zod/mini";
import workletUrl from "@sapphi-red/web-noise-suppressor/gtcrnWorklet.js?url";
import wasmUrl from "@sapphi-red/web-noise-suppressor/gtcrn.wasm?url";

/** The rate the model's library runs at besides 16 kHz, and the one
    WebRTC's Opus captures at, so nothing is resampled but in the model. */
const SAMPLE_RATE = 48_000;
/** How long a context gets to start, or to come back after the system
    took it (a phone call on iOS, say), before studio audio gives up and the
    mic goes on the call untreated rather than sending silence. */
const RESUME_MS = 1500;

export interface StudioAudio {
  /** The treated mic, to publish in place of the capture. */
  readonly track: MediaStreamTrack;
  /** Stops the treatment. The capture is the caller's and stays open. */
  close(): void;
}

/** The model, fetched once for every chain this page builds. */
let model: Promise<ArrayBuffer> | null = null;

/** Builds the chain for a captured mic: the mic into the model, the model
 * into a track. `onFail` is called once if the chain stops running after
 * it started, so the caller can put the untreated mic back. Rejects when
 * the chain can't run here (no AudioWorklet, a context the browser won't
 * start, the model not loading), having released what it made. */
export async function startStudioAudio(
  mic: MediaStreamTrack,
  onFail: (reason: string) => void,
): Promise<StudioAudio> {
  if (typeof AudioWorkletNode !== "function")
    throw new Error("This browser has no AudioWorklet");
  const { GtcrnWorkletNode, loadGtcrn } =
    await import("@sapphi-red/web-noise-suppressor");
  const ctx = new AudioContext({
    sampleRate: SAMPLE_RATE,
    latencyHint: "interactive",
  });
  let closed = false;
  try {
    model ??= loadGtcrn({ url: wasmUrl }).catch((err: unknown) => {
      model = null;
      throw err;
    });
    const [wasmBinary] = await Promise.all([
      model,
      ctx.audioWorklet.addModule(workletUrl),
    ]);
    const source = ctx.createMediaStreamSource(new MediaStream([mic]));
    const node = new GtcrnWorkletNode(ctx, { maxChannels: 1, wasmBinary });
    // A stereo mic is mixed down to the one channel the model treats,
    // rather than its second passing through untreated.
    node.channelCount = 1;
    node.channelCountMode = "explicit";
    const out = ctx.createMediaStreamDestination();
    out.channelCount = 1;
    source.connect(node).connect(out);
    /* A context that isn't running sends silence, so the chain is only
       handed over running. A press started it (AudioContexts may start
       only from one, though WebKit lets a capturing page's start), but the
       awaits since may have used up its activation. */
    if (!(await running(ctx)))
      throw new Error(`The audio context won't start (${ctx.state})`);
    const [track] = out.stream.getAudioTracks();
    if (!track) throw new Error("The audio context gave no track");

    let failed = false;
    ctx.onstatechange = () => {
      if (closed || failed || ctx.state === "running") return;
      void running(ctx).then((ok) => {
        if (ok || closed || failed) return;
        failed = true;
        onFail(`The audio context stopped (${ctx.state})`);
      });
    };
    return {
      track,
      close() {
        if (closed) return;
        closed = true;
        track.stop();
        source.disconnect();
        node.disconnect();
        node.destroy();
        void ctx.close();
      },
    };
  } catch (err) {
    closed = true;
    void ctx.close();
    throw err;
  }
}

/** Whether a context is running, resuming it if it isn't, within
    RESUME_MS: a resume the browser holds back never settles. */
async function running(ctx: AudioContext): Promise<boolean> {
  if (ctx.state === "running") return true;
  await Promise.race([
    ctx.resume().catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, RESUME_MS)),
  ]);
  // Read again: the awaits above change it, which TypeScript can't see.
  return stateOf(ctx) === "running";
}

const stateOf = (ctx: AudioContext): AudioContextState => ctx.state;

/** Whether studio audio is wanted, kept in `localStorage` for the next
    call. It's on until turned off: nothing stored, or anything
    unreadable there, is on. */
const STORAGE_KEY = "call.studio-audio";
const StudioChoiceSchema = z.boolean();

export function loadStudioChoice(): boolean {
  try {
    return (
      StudioChoiceSchema.safeParse(
        JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null"),
      ).data ?? true
    );
  } catch {
    return true;
  }
}

export const saveStudioChoice = (on: boolean): void =>
  localStorage.setItem(STORAGE_KEY, JSON.stringify(on));
