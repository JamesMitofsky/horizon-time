// What the person is told when something goes wrong: plain words, no codes.
// The technical account goes with it into the toast's "Debug message",
// which copies it, so the words here never need to carry it.

import type { TrackName } from "../shared/protocol.ts";
import { deviceLost } from "./media.ts";

/** For anything with no plainer explanation. */
export const GENERIC =
  "Something went wrong with the call. If it keeps happening, leave and rejoin.";

const NOUN: Record<TrackName, string> = {
  mic: "microphone",
  camera: "camera",
  screen: "screen",
};

const nameOf = (err: unknown): string =>
  err instanceof Error || err instanceof DOMException ? err.name : "";
const messageOf = (err: unknown): string =>
  err instanceof Error || err instanceof DOMException ? err.message : "";

/** Chromium's message for a capture the operating system refused, as
 * opposed to the person (user_media_processor.cc, PERMISSION_DENIED_BY_SYSTEM).
 * Other browsers say nothing to tell them apart. */
const deniedBySystem = (err: unknown) =>
  /denied by system/i.test(messageOf(err));

/** What to say when a device wouldn't open, or null when there's nothing to
 * say: the person closed the browser's screen picker. Told apart by the
 * standard error names of `getUserMedia` and `getDisplayMedia`. */
export function deviceProblem(
  device: TrackName,
  err: unknown,
  { mac, ios = false }: { mac: boolean; ios?: boolean },
): string | null {
  const name = nameOf(err);
  const noun = NOUN[device];
  const setting = device === "mic" ? "Microphone" : "Camera";
  if (device === "screen") {
    if (name === "NotAllowedError" && deniedBySystem(err))
      return mac
        ? "Your Mac isn't letting the browser share your screen. Turn it on in System Settings › Privacy & Security › Screen & System Audio Recording, then try again."
        : "Your computer isn't letting the browser share your screen. Check its privacy settings, then try again.";
    // The picker closed without a choice, which is no failure.
    if (name === "NotAllowedError" || name === "AbortError") return null;
    return "Your screen couldn't be shared. Try again.";
  }
  // WebKit says NotAllowedError for a device it has lost, too.
  if (deviceLost(err))
    return `Your ${noun} isn't available to the browser right now. Try again, and if it keeps happening, quit the browser and open it again.`;
  if (name === "NotAllowedError")
    return deniedBySystem(err)
      ? mac
        ? `Your Mac isn't letting the browser use the ${noun}. Turn it on in System Settings › Privacy & Security › ${setting}, then try again.`
        : `Your computer isn't letting the browser use the ${noun}. Check its privacy settings, then try again.`
      : ios
        ? // No icon in the address bar there: Safari keeps it in Settings.
          `Your browser is blocking the ${noun}. Allow it in Settings › Apps › Safari (or the browser you're using) › ${setting}, then try again.`
        : `Your browser is blocking the ${noun}. Allow it from the icon in the address bar, then try again.`;
  if (name === "NotFoundError" || name === "OverconstrainedError")
    return `We couldn't find a ${noun}. Check that it's connected.`;
  if (name === "NotReadableError" || name === "AbortError")
    return `Your ${noun} is busy or couldn't start. Close other apps that might be using it, then try again.`;
  return `Your ${noun} couldn't start. Try again.`;
}

/** What went wrong in the call's media, as the transport tells it. */
export type Failure =
  /** These couldn't be published, and have been turned off. */
  | { kind: "publish"; tracks: TrackName[] }
  /** Pulls have kept failing (they go on being retried). */
  | { kind: "pull" }
  | { kind: "other" };

export function callProblem(failure: Failure): string {
  switch (failure.kind) {
    case "publish": {
      const { tracks } = failure;
      if (tracks.length === 1 && tracks[0] === "screen")
        return "Your screen couldn't be shared with the call. Try again.";
      if (!tracks.length) return GENERIC;
      const nouns = tracks.map((t) => NOUN[t]);
      const what =
        nouns.length === 1
          ? nouns[0]
          : `${nouns.slice(0, -1).join(", ")} and ${nouns.at(-1)}`;
      return `Your ${what} couldn't be sent to the call. Try turning ${nouns.length === 1 ? "it" : "them"} on again.`;
    }
    case "pull":
      return "Having trouble loading video from the call. Still trying…";
    case "other":
      return GENERIC;
  }
}
