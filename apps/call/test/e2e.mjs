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
 * without any hook in the app itself. */
async function newPage() {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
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

/** Asks for the camera and then the mic on the pre-join screen, where
 * nothing is asked of the browser until its button is pressed and the mic
 * is offered once the camera has been answered; then, unless told not to,
 * waits for the mic to open. */
async function devicesOn(page, { wait = true } = {}) {
  await page
    .getByRole("button", { name: "Request camera", exact: true })
    .click();
  await page.getByRole("button", { name: "Camera on", exact: true }).waitFor();
  await page
    .getByRole("button", { name: "Request microphone", exact: true })
    .click();
  if (!wait) return;
  await page.getByRole("button", { name: "Mic on", exact: true }).waitFor();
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
  // "Open a Portal To Distant Horizons" is offered signed out too, so wait for the sign-in to land.
  await host.getByText(/^Signed in as /).waitFor();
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
  await host.getByRole("button", { name: "Share", exact: true }).waitFor();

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
  await guest.getByRole("button", { name: "Share", exact: true }).waitFor();
  const gusTile = host.locator("[data-tile]", { hasText: "Gus" });
  await gusTile.waitFor();
  await guest.locator("[data-tile]", { hasText: "Hana Host" }).waitFor();

  // Mute and a raised hand show up for everyone (F-1, F-6).
  await guest.getByRole("button", { name: "Mute" }).click();
  await gusTile.locator('[title="Muted"]').waitFor();
  await guest.getByRole("button", { name: "Raise hand" }).click();
  await gusTile.locator('[title="Hand raised"]').waitFor();

  // Chat (F-5).
  await host.getByRole("button", { name: "Chat" }).click();
  await host.getByPlaceholder("Message everyone").fill("hello from the host");
  await host.getByPlaceholder("Message everyone").press("Enter");
  await guest.getByRole("button", { name: "Chat" }).click();
  await guest.getByText("hello from the host").waitFor();
  await shot(host, "call-host");
  await shot(guest, "call-guest");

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

  // The host removes the guest (H-3).
  await gusTile.hover();
  await gusTile.getByRole("button", { name: "Remove" }).click();
  await guest.getByText("The host removed you from this call.").waitFor();
  await gusTile.waitFor({ state: "detached" });

  await host.getByRole("button", { name: "Leave" }).click();
  await host.getByText("You left the call.").waitFor();
});

/** A signed-in host in a new call, alone, with mic and camera published. */
async function hostInCall(name) {
  const host = await newPage();
  await host.goto(stack.base);
  await enterPassword(host);
  await host.getByPlaceholder("Local sign-in name").fill(name);
  await host.getByRole("button", { name: "Sign in locally" }).click();
  // "Open a Portal To Distant Horizons" is offered signed out too, so wait for the sign-in to land.
  await host.getByText(/^Signed in as /).waitFor();
  await host
    .getByRole("button", { name: "Open a Portal To Distant Horizons" })
    .click();
  await host.waitForURL(/\/r\/[A-Za-z0-9_-]{22}$/);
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

test("Join waits for the microphone, not only the camera", async () => {
  const host = await newPage();
  await host.addInitScript(() => {
    const real = navigator.mediaDevices.getUserMedia.bind(
      navigator.mediaDevices,
    );
    const allowed = new Promise((r) => (window.__allowMic = r));
    navigator.mediaDevices.getUserMedia = async (c) => {
      if (c.audio) await allowed;
      return real(c);
    };
  });
  await host.goto(stack.base);
  await enterPassword(host);
  await host.getByPlaceholder("Local sign-in name").fill("Slow Mic");
  await host.getByRole("button", { name: "Sign in locally" }).click();
  // "Open a Portal To Distant Horizons" is offered signed out too, so wait for the sign-in to land.
  await host.getByText(/^Signed in as /).waitFor();
  await host
    .getByRole("button", { name: "Open a Portal To Distant Horizons" })
    .click();
  await devicesOn(host, { wait: false });
  await host.getByRole("button", { name: "Starting mic…" }).waitFor();
  // Join isn't offered until the browser has answered for the mic.
  const join = host.getByRole("button", { name: "Join", exact: true });
  assert.equal(await join.count(), 0);
  await host.evaluate(() => window.__allowMic());
  await until(() => join.isEnabled(), "Join to enable");
  await host.context().close();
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
  await guest.getByPlaceholder("Name", { exact: true }).fill("Gus");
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
