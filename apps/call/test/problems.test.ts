import assert from "node:assert/strict";
import { test } from "node:test";
import {
  callProblem,
  deviceProblem,
  GENERIC,
  type Failure,
} from "../src/client/problems.ts";

const dom = (name: string, message = "") => new DOMException(message, name);
const mac = { mac: true };
const pc = { mac: false };

test("a camera or mic the browser blocks says where to allow it", () => {
  assert.match(
    deviceProblem("camera", dom("NotAllowedError", "Permission denied"), pc)!,
    /browser is blocking the camera/,
  );
  assert.match(
    deviceProblem("mic", dom("NotAllowedError"), pc)!,
    /blocking the microphone/,
  );
});

test("on iOS, where there's no icon in the address bar, it points at Settings", () => {
  assert.match(
    deviceProblem("mic", dom("NotAllowedError"), { mac: false, ios: true })!,
    /blocking the microphone\. Allow it in Settings › Apps › Safari .*› Microphone/,
  );
});

test("a device WebKit has lost isn't called blocked", () => {
  for (const message of [
    "No AVAudioSessionCaptureDevice device",
    "No CoreAudioCaptureSource device",
  ]) {
    const problem = deviceProblem("mic", dom("NotAllowedError", message), {
      mac: false,
      ios: true,
    })!;
    assert.match(problem, /microphone isn't available/);
    assert.doesNotMatch(problem, /blocking/);
  }
});

test("one the system blocks points at the system's settings", () => {
  assert.match(
    deviceProblem(
      "camera",
      dom("NotAllowedError", "Permission denied by system"),
      mac,
    )!,
    /Privacy & Security › Camera/,
  );
  assert.match(
    deviceProblem(
      "mic",
      dom("NotAllowedError", "Permission denied by system"),
      pc,
    )!,
    /privacy settings/,
  );
});

test("a missing or busy device", () => {
  assert.match(
    deviceProblem("camera", dom("NotFoundError"), pc)!,
    /couldn't find a camera/,
  );
  assert.match(
    deviceProblem("mic", dom("OverconstrainedError"), pc)!,
    /couldn't find a microphone/,
  );
  assert.match(
    deviceProblem("camera", dom("NotReadableError", "Device in use"), pc)!,
    /busy/,
  );
  assert.match(
    deviceProblem("camera", new Error("??"), pc)!,
    /camera couldn't start/,
  );
});

test("a closed screen picker says nothing; a system refusal says where", () => {
  assert.equal(
    deviceProblem("screen", dom("NotAllowedError", "Permission denied"), mac),
    null,
  );
  assert.equal(deviceProblem("screen", dom("AbortError"), mac), null);
  assert.match(
    deviceProblem(
      "screen",
      dom("NotAllowedError", "Permission denied by system"),
      mac,
    )!,
    /Screen & System Audio Recording/,
  );
  assert.match(
    deviceProblem("screen", dom("NotReadableError"), pc)!,
    /screen couldn't be shared/,
  );
});

test("the call's own failures, without codes", () => {
  assert.equal(
    callProblem({ kind: "publish", tracks: ["camera"] }),
    "Your camera couldn't be sent to the call. Try turning it on again.",
  );
  assert.equal(
    callProblem({ kind: "publish", tracks: ["mic", "camera"] }),
    "Your microphone and camera couldn't be sent to the call. Try turning them on again.",
  );
  assert.match(
    callProblem({ kind: "publish", tracks: ["screen"] }),
    /screen couldn't be shared/,
  );
  assert.match(callProblem({ kind: "pull" }), /Still trying/);
  assert.equal(callProblem({ kind: "other" }), GENERIC);
  const failures: Failure[] = [
    { kind: "publish", tracks: ["camera"] },
    { kind: "pull" },
    { kind: "other" },
  ];
  for (const f of failures)
    assert.doesNotMatch(callProblem(f), /SFU|\d{3}|_error/);
});
