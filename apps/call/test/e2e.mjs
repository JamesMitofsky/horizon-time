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
async function newPage({ granted = true } = {}) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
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

/** Gets past the beta's password gate in front of the home page. */
async function enterPassword(page, password = "horizon coordination") {
  await page.getByPlaceholder("Password").fill(password);
  await page.getByRole("button", { name: "Continue" }).click();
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

/** Signs a page in and opens a new call, onto its pre-join screen. */
async function toPreJoin(page, name) {
  await page.goto(stack.base);
  await enterPassword(page);
  await page.getByPlaceholder("Local sign-in name").fill(name);
  await page.getByRole("button", { name: "Sign in locally" }).click();
  // "Open a Portal To Distant Horizons" is offered signed out too, so wait for
  // the sign-in to land: the sign-in options go once it has.
  await page
    .getByPlaceholder("Local sign-in name")
    .waitFor({ state: "detached" });
  await page
    .getByRole("button", { name: "Open a Portal To Distant Horizons" })
    .click();
  await page.waitForURL(/\/r\/[A-Za-z0-9_-]{22}$/);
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

  // The gate turns a wrong password away, lets the right one through, and
  // remembers it across a reload.
  await enterPassword(host, "horizon");
  await host.getByText("That password isn't right.").waitFor();
  await enterPassword(host);
  await host.getByPlaceholder("Local sign-in name").waitFor();
  await host.reload();
  await host.getByPlaceholder("Local sign-in name").fill("Hana Host");
  await host.getByRole("button", { name: "Sign in locally" }).click();
  // "Open a Portal To Distant Horizons" is offered signed out too, so wait for
  // the sign-in to land: the sign-in options go once it has.
  await host
    .getByPlaceholder("Local sign-in name")
    .waitFor({ state: "detached" });
  await host
    .getByRole("button", { name: "Open a Portal To Distant Horizons" })
    .click();
  await host.waitForURL(/\/r\/[A-Za-z0-9_-]{22}$/);
  const roomUrl = host.url();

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
  await guest.getByPlaceholder("Name", { exact: true }).fill("Gus");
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

  // The host locks the call from the bar, and everyone is told (H-1).
  await host.getByRole("button", { name: "Lock the call" }).click();
  await guest.getByText("Locked", { exact: true }).waitFor();
  await host.getByRole("button", { name: "Unlock the call" }).click();
  await guest
    .getByText("Locked", { exact: true })
    .waitFor({ state: "detached" });

  // Mute shows up for everyone (F-1).
  await guest.getByRole("button", { name: "Mute" }).click();
  await gusTile.locator('[title="Muted"]').waitFor();

  // Chat (F-5).
  await host.getByRole("button", { name: "Chat" }).click();
  await host.getByPlaceholder("Message everyone").fill("hello from the host");
  await host.getByPlaceholder("Message everyone").press("Enter");
  await guest.getByRole("button", { name: "Chat" }).click();
  await guest.getByText("hello from the host").waitFor();
  await shot(host, "call-host");
  await shot(guest, "call-guest");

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
  // A bar along its bottom runs down the time it has left.
  const left = () =>
    host
      .locator("[data-peek-left]")
      .evaluate((bar) => new DOMMatrix(getComputedStyle(bar).transform).a);
  const first = await left();
  await host.waitForTimeout(500);
  const second = await left();
  assert.ok(first < 1 && second < first, `bar at ${first}, then ${second}`);
  // Past its fade, so the picture is seen whole.
  if (shots) await host.waitForTimeout(500);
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
});

/** A signed-in host in a new call, alone, with mic and camera published. */
async function hostInCall(name) {
  const host = await newPage();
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
  await host.locator("[data-banner]").waitFor();
  const before = published("camera");
  await host.getByRole("button", { name: "Start camera" }).click();
  await until(() => published("camera") > before, "camera published again");
  await host.getByRole("button", { name: "Stop camera" }).waitFor();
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

test("a subscription the SFU isn't ready for is tried again", async () => {
  const host = await hostInCall("Early");
  const url = host.url();
  const guest = await newPage();
  await guest.goto(url);
  await guest.getByPlaceholder("Name", { exact: true }).fill("Gus");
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
