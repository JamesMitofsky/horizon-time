// Capturing camera, mic and screen, with the settings the spec fixes
// (Client requirements: Media settings), and what this browser can do.

import * as z from "zod/mini";
import { isNarrowScreen, portraitCrop } from "../shared/portrait-crop.ts";

export const isMobile = (): boolean =>
  /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
  // iPadOS reports itself as a Mac.
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/** What the call needs from the browser; anything less gets the
 * unsupported-browser page rather than a broken call. */
export function supported(): boolean {
  return (
    typeof RTCPeerConnection === "function" &&
    typeof RTCRtpSender !== "undefined" &&
    typeof RTCRtpSender.prototype.setParameters === "function" &&
    typeof RTCRtpReceiver.prototype.getSynchronizationSources === "function" &&
    !!navigator.mediaDevices?.getUserMedia
  );
}

/** Whether the Permissions API's "granted" for the camera or mic means
 * getUserMedia will open it without a prompt. Gecko reports a persisted
 * "Always Ask" as "granted" too (dom/permission/PermissionUtils.cpp,
 * ActionToPermissionState, PROMPT_ACTION), and nothing a page can read
 * tells the two apart: device labels there come back only after this
 * document's own getUserMedia has succeeded, whatever was stored. Every
 * Gecko browser (Firefox, Zen, LibreWolf, Floorp…) names Firefox in its
 * user agent; Firefox on iOS is WebKit and doesn't. */
export const grantIsSilent = (): boolean =>
  !/\bFirefox\//.test(navigator.userAgent);

export const canShareScreen = (): boolean =>
  !!navigator.mediaDevices?.getDisplayMedia && !isMobile();

export const canPickSpeaker = (): boolean =>
  "setSinkId" in HTMLMediaElement.prototype;

const exact = (deviceId: string | undefined) =>
  deviceId ? { deviceId: { exact: deviceId } } : {};

/** The track a capture asked for one kind of. A capture that resolves
    always has it; a stream without one would otherwise surface later as a
    null track published or shown. */
function onlyTrack(tracks: MediaStreamTrack[]): MediaStreamTrack {
  const [track] = tracks;
  if (!track) throw new DOMException("No track was captured", "NotFoundError");
  return track;
}

/** Whether WebKit refused a device because it has lost track of it, which
 * it reports as NotAllowedError, the error of a refused permission, with
 * only its message to tell them apart (CoreAudioCaptureSource::create, in
 * WebCore's platform/mediastream/cocoa/CoreAudioCaptureSource.cpp). On iOS
 * it's a mic that is neither the audio route's input nor one AVAudioSession
 * still lists: picked before headphones came or went, or remembered by
 * Safari from an earlier capture, or any mic at all after the system's
 * media services reset (WebKit bug 319706). WebKit refreshes its list as it
 * refuses, so asking again can succeed. A refused permission carries
 * the exception's default message instead. */
export const deviceLost = (err: unknown): boolean =>
  err instanceof DOMException &&
  err.name === "NotAllowedError" &&
  /^No (AVAudioSessionCaptureDevice|CoreAudioCaptureSource) device$/.test(
    err.message,
  );

/** Opens a device: the one picked, or the system's default. A picked device
 * that's gone, or that WebKit has lost (`deviceLost`), gives way to the
 * default rather than failing the call's device, and a default WebKit has
 * lost is asked for once more, after its list has been refreshed. Asking
 * again comes after an await, out of the press that asked; WebKit lets it
 * through without a prompt, since the first was granted before it failed. */
async function capture(
  open: (deviceId: string | undefined) => Promise<MediaStreamTrack>,
  deviceId: string | undefined,
): Promise<MediaStreamTrack> {
  try {
    return await open(deviceId);
  } catch (err) {
    const gone =
      deviceLost(err) ||
      (!!deviceId &&
        err instanceof DOMException &&
        (err.name === "OverconstrainedError" || err.name === "NotFoundError"));
    if (!gone) throw err;
    // The list again, so WebKit's refresh has a round trip to land in.
    await navigator.mediaDevices.enumerateDevices().catch(() => undefined);
    return open(undefined);
  }
}

/** The camera's size: 1080p on a computer, whose camera mostly has it and
 * whose encoder can afford three layers from it, and 720p on a phone,
 * where encoding 1080p simulcast in software costs battery and heat for a
 * picture shown small. `ideal` rather than `min`, so a camera without it
 * opens at the nearest size it has rather than failing. The layers are
 * scaled from whatever it gives (transport.ts). */
export const cameraSize = (): { width: number; height: number } =>
  isMobile() ? { width: 1280, height: 720 } : { width: 1920, height: 1080 };

export const getCamera = (deviceId?: string): Promise<MediaStreamTrack> =>
  capture(async (id) => {
    const { width, height } = cameraSize();
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        ...exact(id),
        width: { ideal: width },
        height: { ideal: height },
        frameRate: { ideal: 30 },
      },
    });
    return cropTallPortrait(onlyTrack(stream.getVideoTracks()));
  }, deviceId);

/** A narrow phone's camera, held upright, as everyone sees it: a 9:16
 * frame from a 19.5:9 phone is taller than a tile has room for, so the
 * top of it is dropped (`portraitCrop`). It's cropped here, where it's
 * captured, rather than by each receiver, so the pixels dropped are never
 * encoded or sent, every layer and every receiver has the same picture,
 * and the preview and the peek show what's sent.
 *
 * Drawn through a canvas from a `<video>`, because that's where the
 * browser has already turned the frame upright. iOS hands
 * MediaStreamTrackProcessor (worker-only in WebKit) the sensor's
 * sideways buffer with no `rotation` on the VideoFrame, and the camera
 * can't be asked for the shape: WebKit has no `resizeMode`, and
 * `aspectRatio` in portrait is refused or cropped from the middle only
 * after repeated `applyConstraints` (WebKit bug 214689). One draw per
 * camera frame (`requestVideoFrameCallback`), at the frame's own size, and
 * the whole frame once the phone is turned on its side. Where any of it is
 * missing the camera is sent as it is.
 *
 * The track handed back is the canvas's, so stopping it must stop the
 * camera behind it too: `stop` is replaced to do both, and `getSettings`
 * answers with the camera's settings at the size sent, which the preview
 * and the peek shape themselves by before the first frame. */
export function cropTallPortrait(camera: MediaStreamTrack): MediaStreamTrack {
  if (
    !isMobile() ||
    !isNarrowScreen(screen.width, screen.height) ||
    typeof HTMLCanvasElement.prototype.captureStream !== "function" ||
    typeof HTMLVideoElement.prototype.requestVideoFrameCallback !== "function"
  )
    return camera;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { alpha: false });
  const sent = canvas.captureStream().getVideoTracks()[0];
  if (!ctx || !sent) return camera;

  const size = (width: number, height: number) => {
    const crop = portraitCrop(width, height);
    if (canvas.width !== crop.width) canvas.width = crop.width;
    if (canvas.height !== crop.height) canvas.height = crop.height;
    return crop;
  };
  const { width, height } = camera.getSettings();
  if (width && height) size(width, height);

  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.srcObject = new MediaStream([camera]);
  // In the document, though not to be seen: WebKit is surest to play, and
  // to call back with frames, for a video that's in it.
  video.style.cssText =
    "position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none";
  document.body.append(video);
  let callback = 0;
  let stopped = false;
  const draw = () => {
    if (stopped) return;
    const { videoWidth: w, videoHeight: h } = video;
    if (w && h) {
      const c = size(w, h);
      ctx.drawImage(
        video,
        c.x,
        c.y,
        c.width,
        c.height,
        0,
        0,
        c.width,
        c.height,
      );
    }
    callback = video.requestVideoFrameCallback(draw);
  };
  callback = video.requestVideoFrameCallback(draw);

  const stopSent = sent.stop.bind(sent);
  const stop = () => {
    if (stopped) return;
    stopped = true;
    video.cancelVideoFrameCallback(callback);
    video.srcObject = null;
    video.remove();
    camera.stop();
    stopSent();
  };
  sent.stop = stop;
  camera.addEventListener("ended", stop);
  const sentSettings = sent.getSettings.bind(sent);
  sent.getSettings = () => ({
    ...sentSettings(),
    ...camera.getSettings(),
    width: canvas.width,
    height: canvas.height,
    aspectRatio: canvas.width / canvas.height,
  });
  video.play().catch(() => {
    // A muted capture plays without a gesture; one that won't sends nothing
    // new, so the canvas's last frame stands until the camera is stopped.
  });
  return sent;
}

export const getMic = (deviceId?: string): Promise<MediaStreamTrack> =>
  capture(async (id) => {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        ...exact(id),
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    return onlyTrack(stream.getAudioTracks());
  }, deviceId);

/** A screen at its native resolution and 5 fps, kept sharp over smooth. */
export async function getScreen(): Promise<MediaStreamTrack> {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: { ideal: 5, max: 5 } },
    audio: false,
  });
  const track = onlyTrack(stream.getVideoTracks());
  track.contentHint = "detail";
  return track;
}

export interface Devices {
  cameras: MediaDeviceInfo[];
  mics: MediaDeviceInfo[];
  speakers: MediaDeviceInfo[];
}

/** Labels are empty until the page has been granted a device. */
export async function listDevices(): Promise<Devices> {
  const all = await navigator.mediaDevices.enumerateDevices();
  return {
    cameras: all.filter((d) => d.kind === "videoinput" && d.deviceId),
    mics: all.filter((d) => d.kind === "audioinput" && d.deviceId),
    speakers: all.filter((d) => d.kind === "audiooutput" && d.deviceId),
  };
}

/** The devices picked on the pre-join screen, each a device ID. Empty means
 * the system's default, which the call follows when it changes (C-3). Kept
 * in `localStorage`, so read back field by field: one a former build wrote
 * in another shape is the default. */
const DeviceChoiceSchema = z.object({
  camera: z.catch(z.string(), ""),
  mic: z.catch(z.string(), ""),
  speaker: z.catch(z.string(), ""),
});
export type DeviceChoice = z.infer<typeof DeviceChoiceSchema>;

const STORAGE_KEY = "call.devices";

export function loadChoice(): DeviceChoice {
  let stored: unknown = null;
  try {
    stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
  } catch {
    // Unreadable: the defaults.
  }
  return (
    DeviceChoiceSchema.safeParse(stored).data ?? {
      camera: "",
      mic: "",
      speaker: "",
    }
  );
}

export const saveChoice = (c: DeviceChoice): void =>
  localStorage.setItem(STORAGE_KEY, JSON.stringify(c));

/** A level meter for a mic track, 0 to 1, read on demand. */
export function levelMeter(track: MediaStreamTrack): {
  level: () => number;
  close: () => void;
} {
  const ctx = new AudioContext();
  const source = ctx.createMediaStreamSource(new MediaStream([track]));
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  source.connect(analyser);
  const data = new Float32Array(analyser.fftSize);
  return {
    level() {
      analyser.getFloatTimeDomainData(data);
      let sum = 0;
      for (const v of data) sum += v * v;
      return Math.min(1, Math.sqrt(sum / data.length) * 4);
    },
    close: () => void ctx.close(),
  };
}

/** A short tone, to check the speaker. */
export async function playTestTone(sinkId: string): Promise<void> {
  const ctx = new AudioContext();
  if (sinkId && "setSinkId" in ctx)
    await (
      ctx as AudioContext & { setSinkId(id: string): Promise<void> }
    ).setSinkId(sinkId);
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.frequency.value = 440;
  gain.gain.setValueAtTime(0.2, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
  osc.connect(gain).connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + 0.6);
  osc.onended = () => void ctx.close();
}
