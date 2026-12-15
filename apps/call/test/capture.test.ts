import assert from "node:assert/strict";
import { test } from "node:test";
import { getMic } from "../src/client/media.ts";

const dom = (name: string, message = "") => new DOMException(message, name);

/** A getUserMedia that answers each call in turn, recording what it was
 * asked for. */
function fakeMedia(answers: (Error | "ok")[]) {
  const asked: (string | undefined)[] = [];
  const track = { kind: "audio" } as unknown as MediaStreamTrack;
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      mediaDevices: {
        enumerateDevices: async () => [],
        getUserMedia: async (c: MediaStreamConstraints) => {
          const audio = c.audio as MediaTrackConstraints;
          asked.push((audio.deviceId as { exact?: string })?.exact);
          const answer = answers.shift();
          if (answer !== "ok") throw answer;
          return { getAudioTracks: () => [track] };
        },
      },
    },
  });
  return { asked, track };
}

test("a mic WebKit has lost gives way to the default", async () => {
  const { asked, track } = fakeMedia([
    dom("NotAllowedError", "No AVAudioSessionCaptureDevice device"),
    "ok",
  ]);
  assert.equal(await getMic("airpods"), track);
  assert.deepEqual(asked, ["airpods", undefined]);
});

test("a picked mic that's gone gives way to the default", async () => {
  const { asked } = fakeMedia([dom("OverconstrainedError"), "ok"]);
  await getMic("unplugged");
  assert.deepEqual(asked, ["unplugged", undefined]);
});

test("a lost default is asked for once more", async () => {
  const { asked } = fakeMedia([
    dom("NotAllowedError", "No AVAudioSessionCaptureDevice device"),
    "ok",
  ]);
  await getMic();
  assert.deepEqual(asked, [undefined, undefined]);
});

test("a refused permission is not asked again", async () => {
  const { asked } = fakeMedia([dom("NotAllowedError"), "ok"]);
  await assert.rejects(getMic("airpods"), { name: "NotAllowedError" });
  assert.deepEqual(asked, ["airpods"]);
});
