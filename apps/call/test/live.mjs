// A real call: Chromium browsers with fake cameras and mics, through
// Cloudflare's SFU, checking that media arrives. Everything the fake SFU
// can't show: subscriptions, ICE, simulcast layers, recovery. Needs
// .dev.vars filled in, and uses a few megabytes of the month's free
// traffic, so CI doesn't run it.
//
//   pnpm --filter @horizon-time/call test:live

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { root, startStack } from "./harness.mjs";

let stack, browser, host, guest, roomUrl;

before(async () => {
  execFileSync(join(root, "node_modules/.bin/astro"), ["build", "--silent"], {
    cwd: root,
    stdio: "inherit",
  });
  stack = await startStack({ live: true });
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

async function newPage(label) {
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
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.error(label, "page error:", e));
  page.on("console", (m) => {
    if (m.type() === "error") console.error(label, "console:", m.text());
  });
  return page;
}

async function until(fn, what, ms = 20_000) {
  const deadline = Date.now() + ms;
  let last;
  for (;;) {
    last = await fn();
    if (last) return last;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

/** What the page's current connection is receiving. */
const receiving = (page) =>
  page.evaluate(async () => {
    const pc = window.__pcs.at(-1);
    if (!pc) return { video: [], audio: [] };
    const stats = [...(await pc.getStats()).values()];
    const inbound = stats.filter((s) => s.type === "inbound-rtp");
    return {
      video: inbound
        .filter((s) => s.kind === "video" && s.framesDecoded)
        .map((s) => ({
          id: s.id,
          frames: s.framesDecoded,
          width: s.frameWidth,
        })),
      audio: inbound
        .filter((s) => s.kind === "audio" && s.totalAudioEnergy > 0)
        .map((s) => ({ id: s.id, energy: s.totalAudioEnergy })),
    };
  });

/** Wait until `count` cameras and mics are all advancing for three seconds
 * running. Each sample is compared with the one before, as a publisher that
 * reconnects is received on new tracks. */
async function flowing(page, count, what, ms = 20_000) {
  const deadline = Date.now() + ms;
  let before = await receiving(page);
  let steady = 0;
  while (steady < 3) {
    if (Date.now() > deadline)
      throw new Error(
        `${what}: media isn't flowing: ${JSON.stringify(before)}`,
      );
    await new Promise((r) => setTimeout(r, 1000));
    const now = await receiving(page);
    const advancing = (kind, key) =>
      now[kind].filter((s) => {
        const was = before[kind].find((x) => x.id === s.id);
        return was && s[key] > was[key];
      }).length;
    steady =
      advancing("video", "frames") >= count &&
      advancing("audio", "energy") >= count
        ? steady + 1
        : 0;
    before = now;
  }
}

/** Asks for the mic and then the camera, which the pre-join screen asks
 * the browser for only when pressed, and one after the other, then joins. */
async function clickJoin(page) {
  await page
    .getByRole("button", { name: "Request microphone", exact: true })
    .click();
  await page.getByRole("button", { name: "Mic on", exact: true }).waitFor();
  await page
    .getByRole("button", { name: "Request camera", exact: true })
    .click();
  await page.getByRole("button", { name: "Camera on", exact: true }).waitFor();
  await page.getByRole("button", { name: "Join", exact: true }).click();
}

async function joinAs(name) {
  const page = await newPage(name);
  await page.goto(roomUrl);
  await page.getByPlaceholder("Name", { exact: true }).fill(name);
  await clickJoin(page);
  return page;
}

test("two people see and hear each other", async () => {
  host = await newPage("host");
  await host.goto(stack.base);
  // The beta's password gate in front of the home page.
  await host.getByPlaceholder("Password").fill("horizon coordination");
  await host.getByRole("button", { name: "Continue" }).click();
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
  roomUrl = host.url();
  await clickJoin(host);
  guest = await joinAs("Gus");
  await Promise.all([
    flowing(host, 1, "host from guest"),
    flowing(guest, 1, "guest from host"),
  ]);
});

test("a lone large tile pulls the sharpest layer, two tiles a smaller one", async () => {
  const widths = async () => (await receiving(host)).video.map((v) => v.width);
  // The guest is the host's only tile, nearly the window's width.
  await until(async () => (await widths())[0] >= 1280, "720p", 30_000);
  const third = await joinAs("Tara");
  await until(
    async () => {
      const w = await widths();
      return w.length === 2 && w.every((x) => x > 0 && x < 1280);
    },
    "smaller layers beside each other",
    30_000,
  );
  await third.getByRole("button", { name: "Leave", exact: true }).click();
  await host.locator("[data-tile]", { hasText: "Tara" }).waitFor({
    state: "detached",
  });
  await until(async () => (await widths())[0] >= 1280, "720p again", 30_000);
});

test("a third person joining gets everyone, and everyone gets them", async () => {
  const third = await joinAs("Tess");
  await Promise.all([
    flowing(third, 2, "third"),
    flowing(host, 2, "host"),
    flowing(guest, 2, "guest"),
  ]);
  await third.getByRole("button", { name: "Leave", exact: true }).click();
  await host.locator("[data-tile]", { hasText: "Tess" }).waitFor({
    state: "detached",
  });
  await third.context().close();
  await flowing(host, 1, "host after they left");
});

test("a camera turned off and on again comes back", async () => {
  await guest.getByRole("button", { name: "Stop camera" }).click();
  const tile = host.locator("[data-tile]", { hasText: "Gus" });
  await tile.locator("video").waitFor({ state: "detached" });
  await guest.getByRole("button", { name: "Start camera" }).click();
  await tile.locator("video").waitFor();
  await until(
    () => tile.locator("video").evaluate((v) => v.videoWidth > 0 && !v.paused),
    "the new video to play",
  );
  await flowing(host, 1, "host after the camera came back");
});

test("a lost media connection is replaced and media resumes", async () => {
  const before = await guest.evaluate(() => {
    // What the app sees when ICE gives up.
    const count = window.__pcs.length;
    const pc = window.__pcs.at(-1);
    Object.defineProperty(pc, "connectionState", { value: "failed" });
    pc.dispatchEvent(new Event("connectionstatechange"));
    return count;
  });
  await until(
    () => guest.evaluate((n) => window.__pcs.length > n, before),
    "a replacement connection",
  );
  await Promise.all([
    flowing(guest, 1, "guest on the new connection", 30_000),
    flowing(host, 1, "host from the new connection", 30_000),
  ]);
});

test("someone the host removes stops receiving", async () => {
  const tile = host.locator("[data-tile]", { hasText: "Gus" });
  await tile.hover();
  await tile.getByRole("button", { name: "Remove" }).click();
  await guest.getByText("The host removed you from this call.").waitFor();
  assert.equal(
    await guest.evaluate(() => window.__pcs.at(-1).signalingState),
    "closed",
  );
  // The host is asked whether to leave or end the call for everyone.
  await host.getByRole("button", { name: "Leave", exact: true }).click();
  await host.getByRole("button", { name: "Leave the call" }).click();
  await host.getByText("You left the call.").waitFor();
});
