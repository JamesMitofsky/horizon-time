// The built client in headless Chromium with fake camera and mic, against
// the Worker under `wrangler dev` and the fake SFU. The fake answers a
// browser's offers with SDP built from them, so the client's publishing
// runs for real: simulcast encodings, Opus DTX, pausing unused layers,
// unpublishing. It can't invent offers for subscriptions or carry media,
// so receiving video needs the real SFU (AGENTS.md, Testing).
//
//   pnpm --filter @horizon-time/call test:e2e
//
// SCREENSHOTS=<dir> saves a picture of each page.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { after, afterEach, before, test } from "node:test";
import { chromium } from "playwright";
import { root, startStack } from "./harness.mjs";

let stack, browser;
const shots = process.env.SCREENSHOTS;

before(async () => {
  execFileSync(join(root, "node_modules/.bin/astro"), ["build", "--silent"], {
    cwd: root,
    stdio: "inherit",
  });
  stack = await startStack({ subscriptions: false });
  browser = await chromium.launch({
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
    ],
  });
});

after(async () => {
  await browser?.close();
  stack?.stop();
});

afterEach(() => {
  stack.sfu.hooks.intercept = null;
});

/** A page whose RTCPeerConnections and WebSockets the test can reach,
 * without any hook in the app itself; its browser has already granted the
 * camera and mic, unless told it hasn't. */
async function newPage({ granted = true, userAgent } = {}) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    ...(userAgent && { userAgent }),
  });
  if (granted)
    await context.grantPermissions(["camera", "microphone"], {
      origin: stack.base,
    });
  await context.addInitScript(() => {
    const Original = window.RTCPeerConnection;
    window.__pcs = [];
    window.RTCPeerConnection = class extends Original {
      constructor(...args) {
        super(...args);
        window.__pcs.push(this);
      }
    };
    const Socket = window.WebSocket;
    window.__sockets = [];
    window.WebSocket = class extends Socket {
      constructor(...args) {
        super(...args);
        window.__sockets.push(this);
      }
    };
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.error("page error:", e));
  return page;
}

const ROOM_URL = /\/r\/[A-Za-z0-9_-]{22}$/;
const portal = (page) =>
  page.getByRole("button", { name: "Open a Portal To Distant Horizons" });

/** Answers the beta's password gate on the home page, whose button opens
 * the call once the password is right. */
async function enterPassword(page, password = "horizon coordination") {
  await page.getByPlaceholder("Password").fill(password);
  await portal(page).click();
}

/** Turns the mic and then the camera on on the pre-join screen: a device
 * the browser has already granted opens by itself, and one it hasn't is
 * asked for by pressing its button, the camera's offered once the mic has
 * been answered; then, unless told not to, waits for the camera to open. */
async function devicesOn(page, { wait = true, granted = true } = {}) {
  if (!granted)
    await page
      .getByRole("button", { name: "Request microphone", exact: true })
      .click();
  await page.getByRole("button", { name: "Mic on", exact: true }).waitFor();
  if (!granted)
    await page
      .getByRole("button", { name: "Request camera", exact: true })
      .click();
  if (!wait) return;
  await page.getByRole("button", { name: "Camera on", exact: true }).waitFor();
}

/** Opens a new call from the home page, onto its pre-join screen, with the
 * host's name given there, as a host who isn't signed in gives it. */
async function toPreJoin(page, name) {
  await page.goto(stack.base);
  await enterPassword(page);
  await page.waitForURL(ROOM_URL);
  await page.getByPlaceholder("Your name", { exact: true }).fill(name);
}

const shot = (page, name) =>
  shots && page.screenshot({ path: join(shots, `${name}.png`) });

async function until(fn, what, ms = 10_000) {
  const deadline = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

const publishes = () =>
  stack.sfu.calls.filter(
    (c) =>
      c.path.endsWith("/tracks/new") &&
      c.body?.sessionDescription?.type === "offer",
  );

test("a host and a guest in a call", async () => {
  const host = await newPage();
  await host.goto(stack.base);

  // The gate turns a wrong password away and lets the right one through,
  // opening a call with the same press. Back on the home page it's
  // remembered: the field is gone, and the button alone opens a call.
  await enterPassword(host, "horizon");
  await host.getByText("That password isn't right.").waitFor();
  assert.equal(host.url(), new URL("/", stack.base).href);
  await enterPassword(host);
  await host.waitForURL(ROOM_URL);
  await host.goto(stack.base);
  await portal(host).waitFor();
  assert.equal(await host.getByPlaceholder("Password").count(), 0);
  await portal(host).click();
  await host.waitForURL(ROOM_URL);
  const roomUrl = host.url();
  // Not signed in, the host gives a name on the pre-join, as a guest does.
  await host.getByPlaceholder("Your name", { exact: true }).fill("Hana Host");

  // Pre-join: the devices are turned on, the fake camera previews and
  // Join opens up.
  await devicesOn(host);
  const join = host.getByRole("button", { name: "Join", exact: true });
  await until(() => join.isEnabled(), "Join to enable");
  await shot(host, "prejoin");
  await join.click();
  // Alone, the call says it's waiting, and nothing more.
  await host.getByText("Waiting for others…").waitFor();
  assert.equal(
    await host.getByRole("button", { name: "Share", exact: true }).count(),
    0,
  );

  // The camera goes up as three simulcast layers, mic and camera together
  // or one after the other.
  const offer = (
    await until(
      () =>
        publishes().find((c) =>
          c.body.tracks.some((t) => t.trackName.startsWith("camera")),
        ),
      "camera publish",
    )
  ).body;
  assert.match(offer.sessionDescription.sdp, /a=simulcast:send f;h;q/);
  assert.ok(
    publishes().some((c) =>
      c.body.tracks.some((t) => t.trackName.startsWith("mic")),
    ),
    "mic published",
  );

  // Nobody pulls the camera yet, so the room has 720p and 360p paused.
  const encodings = () =>
    host.evaluate(() => {
      const pc = window.__pcs.at(-1);
      const sender = pc.getSenders().find((s) => s.track?.kind === "video");
      return sender
        ? Object.fromEntries(
            sender.getParameters().encodings.map((e) => [e.rid, e.active]),
          )
        : null;
    });
  await until(
    async () =>
      JSON.stringify(await encodings()) ===
      JSON.stringify({ f: false, h: false, q: true }),
    "paused layers",
  );

  // Opus DTX was asked for in the answer the browser applied.
  assert.ok(
    await host.evaluate(() =>
      window.__pcs.at(-1).remoteDescription.sdp.includes("usedtx=1"),
    ),
    "usedtx=1",
  );

  // A guest joins by the link with a name.
  const guest = await newPage();
  // A call's link needs no password, only the home page does.
  await guest.goto(roomUrl);
  await guest.getByPlaceholder("Your name", { exact: true }).fill("Gus");
  await devicesOn(guest);
  await until(
    () => guest.getByRole("button", { name: "Join", exact: true }).isEnabled(),
    "guest Join",
  );
  await guest.getByRole("button", { name: "Join", exact: true }).click();
  await guest.getByRole("button", { name: "Leave", exact: true }).waitFor();
  const gusTile = host.locator("[data-tile]", { hasText: "Gus" });
  await gusTile.waitFor();
  await guest.locator("[data-tile]", { hasText: "Hana Host" }).waitFor();
  // Each sees only the other: no tile of their own.
  assert.equal(await host.locator("[data-tile]").count(), 1);
  assert.equal(await guest.locator("[data-tile]").count(), 1);
  await host.getByText("Waiting for others…").waitFor({ state: "detached" });

  // The page takes the stage's colour, for the browser's bars and
  // overscroll to match it (CallSky.svelte).
  assert.deepEqual(await pageColours(host), {
    canvas: "rgb(28, 29, 32)",
    themeColor: "#1c1d20",
  });

  // Mute shows up for everyone (F-1).
  await guest.getByRole("button", { name: "Mute" }).click();
  await gusTile.locator('[title="Muted"]').waitFor();

  // Chat (F-5).
  // A message marks the chat's button on the closed side only, and opening
  // the chat clears the mark.
  await host.getByRole("button", { name: "Open chat" }).click();
  await host.getByPlaceholder("Message everyone").fill("hello from the host");
  await host.getByPlaceholder("Message everyone").press("Enter");
  const guestChat = guest.getByRole("button", { name: "Open chat" });
  await guest.locator("[data-unread]").waitFor();
  if (shots) await guest.waitForTimeout(400);
  await shot(guest, "call-unread");
  await guestChat.click();
  await guest.getByText("hello from the host").waitFor();
  await shot(host, "call-host");
  await shot(guest, "call-guest");
  // The open chat closes from its own corner, and its button comes back.
  await guest.getByRole("button", { name: "Close chat" }).click();
  await guest
    .getByPlaceholder("Message everyone")
    .waitFor({ state: "detached" });
  await guestChat.waitFor();
  assert.equal(await guest.locator("[data-unread]").count(), 0);
  await shot(guest, "call-chat-closed");

  // The caller's own picture shows only when they peek at it, and isn't a
  // tile: coming onto the camera doesn't show it.
  const pip = host.locator("video.-scale-x-100");
  assert.equal(await pip.count(), 0);
  await host.getByRole("button", { name: "Stop camera" }).hover();
  await host.waitForTimeout(500);
  assert.equal(await pip.count(), 0);
  // Peek self is in the camera's menu, which its caret opens.
  await host.getByRole("button", { name: "Camera options" }).click();
  await host.getByRole("button", { name: "Peek self" }).click();
  await pip.waitFor();
  await host.waitForTimeout(1500);
  assert.equal(await pip.count(), 1);
  assert.equal(await host.locator("[data-tile]").count(), 1);
  // A bar along its bottom runs down the time it has left, and the
  // picture fades away with it.
  const left = () =>
    host
      .locator("[data-peek-left]")
      .evaluate((bar) => new DOMMatrix(getComputedStyle(bar).transform).a);
  const shown = () =>
    host
      .locator("[data-peek-left]")
      .evaluate((bar) => Number(getComputedStyle(bar.parentElement).opacity));
  const [first, firstShown] = [await left(), await shown()];
  await host.waitForTimeout(500);
  const [second, secondShown] = [await left(), await shown()];
  assert.ok(first < 1 && second < first, `bar at ${first}, then ${second}`);
  assert.ok(
    firstShown < 1 && secondShown < firstShown,
    `picture at ${firstShown}, then ${secondShown}`,
  );
  await shot(host, "call-peek");

  // Camera off unpublishes through a negotiated close; on publishes anew.
  const before = publishes().length;
  await host.getByRole("button", { name: "Stop camera" }).click();
  await until(
    () =>
      stack.sfu.calls.some(
        (c) => c.path.endsWith("/tracks/close") && c.body.force === false,
      ),
    "negotiated close",
  );
  await host.getByRole("button", { name: "Start camera" }).click();
  await until(() => publishes().length > before, "camera republished");
  const banners = await host.locator("[data-banner]").allTextContents();
  assert.deepEqual(banners, [], "no error banner");

  // The host is asked whether to leave or end the call for everyone.
  await host.getByRole("button", { name: "Leave", exact: true }).click();
  await host
    .getByRole("button", { name: "End the call for everyone" })
    .waitFor();
  await host.getByRole("button", { name: "Leave the call" }).click();
  await host.getByText("You left the call.").waitFor();
  // and gives it back when the call is gone.
  assert.equal((await pageColours(host)).themeColor, null);
});

/** The page's canvas colour and its `theme-color`, if it has one. */
function pageColours(page) {
  return page.evaluate(() => ({
    canvas: getComputedStyle(document.documentElement).backgroundColor,
    themeColor:
      document
        .querySelector('meta[name="theme-color"]')
        ?.getAttribute("content") ?? null,
  }));
}

/** Stands in for the browser's screen picker, which a test can't press:
 * `getDisplayMedia` answers with a canvas's stream, or, while
 * `window.__screenRefusal` is set, rejects with it. Also lets a test break
 * the camera with `window.__cameraRefusal`. */
function fakeScreen() {
  const refuse = (name, message) => new DOMException(message, name);
  navigator.mediaDevices.getDisplayMedia = async () => {
    const r = window.__screenRefusal;
    if (r) throw refuse(r.name, r.message);
    const canvas = Object.assign(document.createElement("canvas"), {
      width: 640,
      height: 360,
    });
    canvas.getContext("2d").fillRect(0, 0, 640, 360);
    return canvas.captureStream(5);
  };
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (c) => {
    const r = window.__cameraRefusal;
    if (r && c.video) throw refuse(r.name, r.message);
    return real(c);
  };
}

/** A host in a new call, alone, with mic and camera published. */
async function hostInCall(name, { init } = {}) {
  const host = await newPage();
  if (init) await host.addInitScript(init);
  await toPreJoin(host, name);
  await devicesOn(host);
  stack.sfu.calls.length = 0;
  await host.getByRole("button", { name: "Join", exact: true }).click();
  await host.getByRole("button", { name: "Stop camera" }).waitFor();
  await until(() => published("mic") && published("camera"), "both published");
  return host;
}

const published = (kind) =>
  publishes().filter((c) =>
    c.body.tracks.some((t) => t.trackName.startsWith(kind)),
  ).length;

test("Join waits for the camera, not only the microphone", async () => {
  const host = await newPage();
  await host.addInitScript(() => {
    const real = navigator.mediaDevices.getUserMedia.bind(
      navigator.mediaDevices,
    );
    const allowed = new Promise((r) => (window.__allowCamera = r));
    navigator.mediaDevices.getUserMedia = async (c) => {
      if (c.video) await allowed;
      return real(c);
    };
  });
  await toPreJoin(host, "Slow Camera");
  await devicesOn(host, { wait: false });
  await host.getByRole("button", { name: "Starting camera…" }).waitFor();
  // Join isn't offered until the browser has answered for the camera.
  const join = host.getByRole("button", { name: "Join", exact: true });
  assert.equal(await join.count(), 0);
  await host.evaluate(() => window.__allowCamera());
  await until(() => join.isEnabled(), "Join to enable");
  await host.context().close();
});

test("devices already granted open by themselves; others wait to be asked for", async () => {
  // Granted: no request is offered, and both devices open on their own.
  const granted = await newPage();
  await toPreJoin(granted, "Granted");
  await devicesOn(granted);
  for (const name of ["Request microphone", "Request camera"])
    assert.equal(
      await granted.getByRole("button", { name, exact: true }).count(),
      0,
    );
  await granted.context().close();

  // Not yet granted: nothing is asked of the browser until a button is
  // pressed. The page's own query is answered once the app's, made as the
  // screen opened, has been.
  const asked = await newPage({ granted: false });
  await asked.addInitScript(() => {
    const real = navigator.mediaDevices.getUserMedia.bind(
      navigator.mediaDevices,
    );
    window.__asked = 0;
    navigator.mediaDevices.getUserMedia = (c) => {
      window.__asked++;
      return real(c);
    };
  });
  await toPreJoin(asked, "Not Granted");
  await asked
    .getByRole("button", { name: "Request microphone", exact: true })
    .waitFor();
  assert.equal(
    await asked.evaluate(() =>
      navigator.permissions.query({ name: "microphone" }).then((p) => p.state),
    ),
    "prompt",
  );
  assert.equal(await asked.evaluate(() => window.__asked), 0);
  await devicesOn(asked, { granted: false });
  await asked.context().close();

  // Granted in Gecko, whose "granted" can be a remembered "Always Ask":
  // nothing opens until asked for, and no preview waits for a camera.
  const gecko = await newPage({
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:146.0) Gecko/20100101 Firefox/146.0",
  });
  await gecko.addInitScript(() => {
    const real = navigator.mediaDevices.getUserMedia.bind(
      navigator.mediaDevices,
    );
    window.__asked = 0;
    navigator.mediaDevices.getUserMedia = (c) => {
      window.__asked++;
      return real(c);
    };
  });
  await toPreJoin(gecko, "Gecko");
  await gecko
    .getByRole("button", { name: "Request microphone", exact: true })
    .waitFor();
  assert.equal(
    await gecko.evaluate(() =>
      navigator.permissions.query({ name: "microphone" }).then((p) => p.state),
    ),
    "granted",
  );
  assert.equal(await gecko.evaluate(() => window.__asked), 0);
  assert.equal(await gecko.locator("video").count(), 0);
  await devicesOn(gecko, { granted: false });
  await gecko.context().close();
});

test("a refused publish turns the control off, and it can be tried again", async () => {
  const host = await hostInCall("Refused");
  await host.getByRole("button", { name: "Stop camera" }).click();
  await host.getByRole("button", { name: "Start camera" }).waitFor();
  let refusals = 0;
  stack.sfu.hooks.intercept = (c) => {
    if (!c.path.endsWith("/tracks/new") || !c.body.sessionDescription) return;
    stack.sfu.hooks.intercept = null;
    refusals++;
    return { status: 500, body: { errorCode: "internal_error" } };
  };
  await host.getByRole("button", { name: "Start camera" }).click();
  await until(() => refusals === 1, "the refusal");
  await host
    .locator("[data-banner]")
    .getByText("Your camera couldn't be sent to the call")
    .waitFor();
  const before = published("camera");
  await host.getByRole("button", { name: "Start camera" }).click();
  await until(() => published("camera") > before, "camera published again");
  await host.getByRole("button", { name: "Stop camera" }).waitFor();
  await host.context().close();
});

test("studio audio is on from the start, and swaps in place without republishing", async () => {
  const host = await hostInCall("Studio");
  const sent = () =>
    host.evaluate(() => {
      const track = window.__pcs
        .at(-1)
        .getSenders()
        .find((s) => s.track?.kind === "audio")?.track;
      return (
        track && {
          id: track.id,
          enabled: track.enabled,
          live: track.readyState === "live",
          // The capture has the fake device's label; the treated track,
          // from a MediaStreamAudioDestinationNode, has none of it.
          label: track.label,
        }
      );
    });
  const capture = await host.evaluate(
    () =>
      new Promise((resolve) =>
        navigator.mediaDevices
          .enumerateDevices()
          .then((d) =>
            resolve(d.find((x) => x.kind === "audioinput")?.label ?? ""),
          ),
      ),
  );
  // Its menu stays hidden until opened, so it's found hidden too.
  const studio = host.getByRole("switch", {
    name: "Studio audio",
    includeHidden: true,
  });
  // On by default: the treated track replaces the capture once it runs.
  await until(async () => {
    const t = await sent();
    return t && t.live && t.label !== capture;
  }, "the treated mic sent");
  assert.equal(await studio.getAttribute("aria-checked"), "true");
  const mics = published("mic");
  const treated = await sent();

  // Muting silences what's sent, not only what goes into the treatment.
  await host.getByRole("button", { name: "Mute" }).click();
  assert.equal((await sent()).enabled, false);
  await host.getByRole("button", { name: "Unmute" }).click();
  assert.equal((await sent()).enabled, true);

  // Off: the capture goes back, swapped rather than published again, and
  // the choice is kept for the next call.
  await host.getByRole("button", { name: "Mic options" }).click();
  await shot(host, "studio-audio");
  await studio.click();
  await until(
    async () => (await sent())?.id !== treated.id,
    "the capture sent again",
  );
  assert.equal((await sent()).label, capture);
  assert.equal(await studio.getAttribute("aria-checked"), "false");
  await host.getByRole("button", { name: "Mic options" }).click();
  await shot(host, "studio-audio-off");
  await host.keyboard.press("Escape");
  assert.equal(published("mic"), mics, "swapped, not published again");
  assert.equal(
    await host.evaluate(() => localStorage.getItem("call.studio-audio")),
    "false",
  );

  // And on again.
  await host.getByRole("button", { name: "Mic options" }).click();
  await studio.click();
  await until(
    async () => (await sent())?.label !== capture,
    "the treated mic sent again",
  );
  assert.equal(published("mic"), mics);
  await host.context().close();
});

test("a signaling drop in the middle of publishing starts the media over", async () => {
  const host = await hostInCall("Dropped");
  await host.getByRole("button", { name: "Stop camera" }).click();
  await host.getByRole("button", { name: "Start camera" }).waitFor();
  let release;
  const released = new Promise((r) => (release = r));
  let held = false;
  stack.sfu.hooks.intercept = async (c) => {
    if (held || !c.path.endsWith("/tracks/new") || !c.body.sessionDescription)
      return;
    held = true;
    await released;
  };
  await host.getByRole("button", { name: "Start camera" }).click();
  await until(() => held, "the publish to reach the SFU");
  stack.sfu.calls.length = 0;
  await host.evaluate(() => window.__sockets.at(-1).close(4000, "network"));
  release();
  await until(
    () => published("mic") && published("camera"),
    "mic and camera published on a new session",
  );
  stack.sfu.hooks.intercept = null;
  await host.getByRole("button", { name: "Stop camera" }).waitFor();
  await host.context().close();
});

/** Note any error toast that shows on a page from now on, however briefly. */
async function watchToasts(page) {
  await page.evaluate(() => {
    window.__toasts = 0;
    new MutationObserver(() => {
      if (document.querySelector("[data-banner]")) window.__toasts++;
    }).observe(document.body, { childList: true, subtree: true });
  });
  return () => page.evaluate(() => window.__toasts);
}

test("a new screen share takes over from the current one", async () => {
  const host = await hostInCall("Sharer", { init: fakeScreen });
  const guest = await newPage();
  await guest.addInitScript(fakeScreen);
  await guest.goto(host.url());
  await guest.getByPlaceholder("Your name", { exact: true }).fill("Gus");
  await devicesOn(guest);
  await guest.getByRole("button", { name: "Join", exact: true }).click();
  await guest.getByRole("button", { name: "Stop camera" }).waitFor();
  const hostToasts = await watchToasts(host);
  const guestToasts = await watchToasts(guest);

  await host.getByRole("button", { name: "Share screen" }).click();
  await host.getByRole("button", { name: "Stop sharing" }).waitFor();
  // Not refused while someone shares: Gus's share replaces the host's.
  await guest.getByRole("button", { name: "Share screen" }).click();
  await guest.getByRole("button", { name: "Stop sharing" }).waitFor();
  await host.getByRole("button", { name: "Share screen" }).waitFor();
  await host.getByText("Gus is sharing their screen now").waitFor();
  assert.equal(await hostToasts(), 0, "no error for the host");
  assert.equal(await guestToasts(), 0, "no error for Gus");
  await host.context().close();
  await guest.context().close();
});

test("a device that won't open is explained, with its details to copy", async () => {
  const host = await hostInCall("Devices", { init: fakeScreen });
  await host.context().grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: stack.base,
  });
  await host.getByRole("button", { name: "Stop camera" }).click();
  await host.evaluate(() => {
    window.__cameraRefusal = {
      name: "NotReadableError",
      message: "Device in use",
    };
  });
  await host.getByRole("button", { name: "Start camera" }).click();
  const toast = host.locator("[data-banner]");
  await toast.getByText("Your camera is busy or couldn't start").waitFor();
  assert.doesNotMatch(await toast.innerText(), /NotReadable|Device in use/);
  await toast.getByRole("button", { name: "Debug message" }).click();
  await toast.getByText("Copied").waitFor();
  const copied = await host.evaluate(() => navigator.clipboard.readText());
  assert.match(copied, /What: opening the camera/);
  assert.match(copied, /NotReadableError: Device in use/);
  await toast.getByRole("button", { name: "Dismiss" }).click();
  await toast.waitFor({ state: "detached" });

  // Closing the screen picker is no failure, and says nothing.
  const toasts = await watchToasts(host);
  await host.evaluate(() => {
    window.__screenRefusal = {
      name: "NotAllowedError",
      message: "Permission denied",
    };
  });
  await host.getByRole("button", { name: "Share screen" }).click();
  await host.waitForTimeout(500);
  assert.equal(await toasts(), 0, "no toast for a closed picker");
  await host.context().close();
});

/** The SFU's refusal for a session whose connection it takes for down. */
const SESSION_DOWN = {
  status: 410,
  body: {
    errorCode: "session_error",
    errorDescription:
      "Session appears to be disconnected. Please check if the PeerConnection is connected.",
  },
};

test("a publish refused as on a session that's down starts over, unseen", async () => {
  const host = await hostInCall("Down");
  await host.getByRole("button", { name: "Stop camera" }).click();
  await host.getByRole("button", { name: "Start camera" }).waitFor();
  const toasts = await watchToasts(host);
  let refusals = 0;
  stack.sfu.hooks.intercept = (c) => {
    if (!c.path.endsWith("/tracks/new") || !c.body.sessionDescription) return;
    stack.sfu.hooks.intercept = null;
    refusals++;
    return SESSION_DOWN;
  };
  stack.sfu.calls.length = 0;
  await host.getByRole("button", { name: "Start camera" }).click();
  await until(() => refusals === 1, "the refusal");
  // Not given up, as a refused publish is: republished on a new session,
  // with the camera's control left on.
  await until(
    () => published("mic") && published("camera"),
    "mic and camera published on a new session",
  );
  await host.getByRole("button", { name: "Stop camera" }).waitFor();
  assert.equal(await toasts(), 0, "no toast");
  await host.context().close();
});

test("a pull refused as on a session that's down is tried again, unseen", async () => {
  const host = await hostInCall("Down Pull");
  const guest = await newPage();
  await guest.goto(host.url());
  await guest.getByPlaceholder("Your name", { exact: true }).fill("Gus");
  await devicesOn(guest);
  const hostToasts = await watchToasts(host);
  const guestToasts = await watchToasts(guest);
  let refusals = 0;
  stack.sfu.hooks.intercept = (c) => {
    if (!c.path.endsWith("/tracks/new") || c.body.sessionDescription) return;
    if (refusals++ >= 2) stack.sfu.hooks.intercept = null;
    return SESSION_DOWN;
  };
  stack.sfu.calls.length = 0;
  await guest.getByRole("button", { name: "Join", exact: true }).click();
  await until(() => refusals >= 3, "three refusals");
  // Every request is recorded, the refused ones too.
  await until(
    () =>
      stack.sfu.calls.filter(
        (c) => c.path.endsWith("/tracks/new") && !c.body.sessionDescription,
      ).length > 3,
    "a pull past the refusals",
  );
  assert.equal(await hostToasts(), 0, "no toast for the host");
  assert.equal(await guestToasts(), 0, "no toast for the guest");
  stack.sfu.hooks.intercept = null;
  await host.context().close();
  await guest.context().close();
});

test("a subscription the SFU isn't ready for is tried again", async () => {
  const host = await hostInCall("Early");
  const url = host.url();
  const guest = await newPage();
  await guest.goto(url);
  await guest.getByPlaceholder("Your name", { exact: true }).fill("Gus");
  await devicesOn(guest);
  stack.sfu.calls.length = 0;
  await guest.getByRole("button", { name: "Join", exact: true }).click();
  // The fake refuses every pull, so one that isn't retried is asked once.
  const pulls = () => {
    const asked = stack.sfu.calls
      .filter(
        (c) => c.path.endsWith("/tracks/new") && !c.body.sessionDescription,
      )
      .flatMap((c) => c.body.tracks.map((t) => t.trackName));
    return Math.max(
      0,
      ...asked.map((name) => asked.filter((n) => n === name).length),
    );
  };
  await until(() => pulls() >= 3, "the same track pulled three times");
  await host.context().close();
  await guest.context().close();
});
