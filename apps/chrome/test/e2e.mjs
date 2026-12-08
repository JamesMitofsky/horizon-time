/**
 * Loads the built extension into Chromium and runs it against the mock
 * calendar (`mock-calendar.mjs`), served at calendar.google.com so the
 * content script's match applies as it would there:
 *
 *   pnpm --filter @horizon-time/chrome test:e2e
 *   SCREENSHOTS=dir pnpm --filter @horizon-time/chrome test:e2e
 *
 * It checks what the script promises: the column covers Calendar's hours,
 * padding the layout only where they're too narrow and never misaligning the
 * columns from their headers, the lines sit at their instants on Calendar's
 * clock and follow its scrolling, nothing is drawn or padded outside the
 * timed views, the options page sets a place from the device's location, and
 * the service worker's hourly refresh does too.
 *
 * It can't check Google's real markup, which needs a signed-in account;
 * the mock holds only what the script relies on. Nor can it sign in to
 * Google: the extension is built for it against a fake of Calendar's API
 * (`fake-calendar-api.mjs`), with a fixed token standing in for Chrome's
 * sign-in, so everything from the event sheet to the keeper runs as built
 * but for where its requests go.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { horizonFlipside, horizonTime, sunCycleOn } from "@horizon-time/core";
import { snapToSun } from "@horizon-time/core/sun-tether";
import { badgeFor } from "../src/badge.ts";
import { encodeEventId } from "../src/event-ids.ts";
import { endAt } from "../src/sheet-model.ts";
import { readRecord } from "../src/tethers.ts";
import { columnDay, readout, TINTS } from "../src/columns.ts";
import { gutterDay, MINIMUM_SPACING, shownLines } from "../src/gutter.ts";
import { instantAt, offsetMinutes, wallClock } from "../src/zoned.ts";
import { chromium } from "playwright";
import { fakeCalendarApi, PRIMARY } from "./fake-calendar-api.mjs";
import { GOOGLE_GUTTER, HOUR_HEIGHT, mockCalendar } from "./mock-calendar.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** The build under test, apart from `dist/`, as it's made for the fake API. */
const DIST = mkdtempSync(path.join(tmpdir(), "htz-e2e-dist-"));
const ZONE = "Europe/Paris";
const LYON = { latitude: 45.76, longitude: 4.84 };
const TOKYO = { latitude: 35.68, longitude: 139.65 };
const SCREENSHOTS = process.env.SCREENSHOTS;

// The week holding today in Paris, Monday first.
const today = wallClock(Date.now(), ZONE).date;
const todayUTC = Date.UTC(today.year, today.month - 1, today.day);
const monday = todayUTC - ((new Date(todayUTC).getUTCDay() + 6) % 7) * 864e5;
const week = Array.from({ length: 7 }, (_, i) => {
  const d = new Date(monday + i * 864e5);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
});

/** A connection to Chromium's DevTools protocol, for what Playwright doesn't
    reach: the extension's offscreen documents and its service worker's life. */
async function devtools() {
  const [port, browserPath] = readFileSync(
    path.join(userDataDir, "DevToolsActivePort"),
    "utf8",
  ).split("\n");
  const socket = new WebSocket(`ws://127.0.0.1:${port}${browserPath}`);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  let id = 0;
  const pending = new Map();
  const listeners = [];
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    } else for (const listener of listeners) listener(message);
  };
  return {
    send: (method, params = {}, sessionId) =>
      new Promise((resolve, reject) => {
        pending.set(++id, { resolve, reject });
        socket.send(JSON.stringify({ id, method, params, sessionId }));
      }),
    on: (listener) => listeners.push(listener),
    close: () => socket.close(),
  };
}

/**
 * Gives the offscreen documents the extension opens a geolocation, as
 * `context.setGeolocation` does for pages, which Playwright doesn't track:
 * each new target is held at its start until the override is set. Returns
 * a function that stops it.
 */
async function overrideOffscreenGeolocation({ latitude, longitude }) {
  const cdp = await devtools();
  cdp.on(({ method, params }) => {
    if (method !== "Target.attachedToTarget") return;
    // An offscreen document attaches as an `other` target, before it has
    // loaded its URL.
    if (params.targetInfo.type === "other")
      void cdp.send(
        "Emulation.setGeolocationOverride",
        { latitude, longitude, accuracy: 100 },
        params.sessionId,
      );
    void cdp.send("Runtime.runIfWaitingForDebugger", {}, params.sessionId);
  });
  await cdp.send("Target.setAutoAttach", {
    autoAttach: true,
    waitForDebuggerOnStart: true,
    flatten: true,
  });
  return () => cdp.close();
}

let failures = 0;
async function check(name, run) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failures++;
    console.log(
      `FAIL ${name}\n     ${error.message.split("\n").join("\n     ")}`,
    );
  }
}

const api = await fakeCalendarApi();
execFileSync(
  process.execPath,
  [path.join(ROOT, "scripts/build.mjs"), "--out", DIST],
  { env: { ...process.env, HORIZON_E2E_API: api.base }, stdio: "inherit" },
);

const userDataDir = mkdtempSync(path.join(tmpdir(), "htz-e2e-"));
const context = await chromium.launchPersistentContext(userDataDir, {
  channel: "chromium",
  headless: true,
  args: [
    `--disable-extensions-except=${DIST}`,
    `--load-extension=${DIST}`,
    // For `devtools`, below.
    "--remote-debugging-port=0",
  ],
  timezoneId: ZONE,
  locale: "en-US",
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: SCREENSHOTS ? 2 : 1,
});

try {
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker"));
  const extensionId = new URL(worker.url()).host;
  const setSettings = (settings) =>
    worker.evaluate((s) => chrome.storage.local.set({ settings: s }), settings);
  const getSettings = () =>
    worker.evaluate(
      async () => (await chrome.storage.local.get("settings")).settings,
    );

  // The worker asks for the device's place as it's installed, and where
  // Chromium can find one (GitHub's runners can) it would replace the place
  // set here once it does. Asking again waits for that ask to end, since the
  // worker shares one ask among its callers.
  {
    const options = await context.newPage();
    await options.goto(`chrome-extension://${extensionId}/options.html`);
    await options.evaluate(() =>
      chrome.runtime.sendMessage({ type: "refresh-location" }),
    );
    await options.close();
  }
  await setSettings({
    place: { ...LYON, at: Date.now() },
    timeZone: "",
  });

  let html = mockCalendar({ dates: week });
  await context.route("https://calendar.google.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: html }),
  );
  const page = await context.newPage();

  /** Everything the checks measure, in one read of the page. */
  const measure = () =>
    page.evaluate(() => {
      const rect = (el) => el && el.getBoundingClientRect().toJSON();
      const root = document.getElementById("horizon-time-gutter");
      return {
        root: root && !root.hidden ? rect(root) : null,
        background: root && getComputedStyle(root).backgroundColor,
        lines: [...(root?.querySelectorAll(".htz-line") ?? [])].map((el) => ({
          text: el.querySelector(".htz-primary").textContent,
          clock: el.querySelector(".htz-clock").textContent,
          ...rect(el),
        })),
        padded: [...document.querySelectorAll("[style]")].some((el) =>
          el.style.getPropertyValue("padding-left"),
        ),
        googleGutter: rect(
          document.querySelector('[data-test="google-gutter"]'),
        ),
        heads: [...document.querySelectorAll('[role="columnheader"]')].map(
          rect,
        ),
        days: [...document.querySelectorAll('[role="gridcell"].day')].map(rect),
        main: rect(document.querySelector('[role="main"]')),
        mainPadding: getComputedStyle(document.querySelector('[role="main"]'))
          .paddingLeft,
      };
    });
  const settle = () =>
    page.evaluate(
      () =>
        new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r)),
        ),
    );
  const centre = (line) => line.top + line.height / 2;
  const todayIndex = week.findIndex(
    (d) => d.day === today.day && d.month === today.month,
  );
  const expected = gutterDay(today, ZONE, LYON);
  const expectedSunrise = expected.find((l) => l.crossing === "sunrise");
  const sunriseHours = expectedSunrise.hours;
  const sunriseClock = new Intl.DateTimeFormat("en-US", {
    timeZone: ZONE,
    hour: "numeric",
    minute: "2-digit",
  }).format(expectedSunrise.instant);

  for (const { layout, gutter } of [
    { layout: "flow", gutter: GOOGLE_GUTTER },
    { layout: "absolute", gutter: GOOGLE_GUTTER },
    // Wide enough for the column's labels, so nothing need be padded.
    { layout: "flow", gutter: 80 },
  ]) {
    const name = `${layout}, ${gutter}px hours`;
    html = mockCalendar({ dates: week, layout, gutter });
    await page.goto("https://calendar.google.com/calendar/u/0/r/week");
    await page.waitForSelector("#horizon-time-gutter .htz-line");
    await settle();

    await check(`${name}: covers Calendar's hours`, async () => {
      const m = await measure();
      assert.ok(m.root, "the column is drawn");
      assert.ok(m.root.left >= m.main.left - 0.5, "inside the view");
      assert.ok(
        m.root.left <= m.googleGutter.left + 0.5 &&
          Math.abs(m.root.right - m.days[0].left) < 0.5,
        `column spans ${m.root.left}–${m.root.right}, Calendar's hours ${m.googleGutter.left}–${m.days[0].left}`,
      );
      assert.ok(m.root.width >= 63.5, `${m.root.width}px wide`);
      assert.equal(m.background, "rgb(255, 255, 255)", "on Calendar's white");
      assert.equal(m.padded, gutter < 64, "padded only where too narrow");
      m.heads.forEach((head, i) =>
        assert.ok(
          Math.abs(head.left - m.days[i].left) < 0.5,
          `header ${i} aligned`,
        ),
      );
      assert.ok(
        m.days.at(-1).right <= m.main.right + 0.5,
        "nothing spills right",
      );
    });

    await check(
      `${name}: lines sit at their instants on Calendar's clock`,
      async () => {
        const m = await measure();
        const sunrise = m.lines.find((l) => l.text === "Sunrise");
        assert.ok(
          sunrise,
          `a sunrise line among ${m.lines.map((l) => l.text)}`,
        );
        const y = m.days[todayIndex].top + sunriseHours * HOUR_HEIGHT;
        assert.ok(
          Math.abs(centre(sunrise) - y) < 1,
          `sunrise at ${centre(sunrise)}, expected ${y}`,
        );
        assert.equal(sunrise.clock, sunriseClock, "its clock time beneath");
        const mark = m.lines.find(
          (l) => l.text !== "Sunrise" && l.text !== "Sunset",
        );
        assert.match(mark.text, /^\d+:00 (PR|TS|PS|TR)$/);
      },
    );

    await check(`${name}: follows the grid as it scrolls`, async () => {
      const before = await measure();
      await page.evaluate(() => {
        document.querySelector('[data-test="scroller"]').scrollTop = 300;
      });
      await settle();
      const after = await measure();
      const was = before.lines.find((l) => l.text === "Sunrise");
      const now = after.lines.find((l) => l.text === "Sunrise");
      assert.ok(
        Math.abs(centre(was) - centre(now) - 300) < 1,
        `moved ${centre(was) - centre(now)}px for 300px of scrolling`,
      );
    });
  }

  /** Each column's light and crossing rules as drawn, in page pixels. */
  const measureSky = () =>
    page.evaluate(() => {
      const sky = document.getElementById("horizon-time-sky");
      if (!sky || sky.hidden) return null;
      return {
        blend: getComputedStyle(sky).mixBlendMode,
        days: [...sky.querySelectorAll(".htz-column")].map((day) => ({
          ...day.getBoundingClientRect().toJSON(),
          bands: [...day.querySelectorAll(".htz-band")].map((b) => ({
            phase: [...b.classList].find((c) => c !== "htz-band").slice(4),
            colour: getComputedStyle(b).backgroundColor,
            ...b.getBoundingClientRect().toJSON(),
          })),
          rules: [...day.querySelectorAll(".htz-crossing-rule")].map((r) => ({
            kind: r.classList.contains("htz-sunrise") ? "sunrise" : "sunset",
            top: r.getBoundingClientRect().top,
          })),
          hours: [...day.querySelectorAll(".htz-hour-rule")].map(
            (r) => r.getBoundingClientRect().top,
          ),
        })),
      };
    });
  /** How many of Calendar's own hour lines are drawn. */
  const calendarLines = () =>
    page.evaluate(
      () =>
        [
          ...document.querySelectorAll('[role="row"] > .hour-lines > div'),
        ].filter((row) => getComputedStyle(row, "::after").display !== "none")
          .length,
    );
  /** A day's Horizon Time hours as the gutter would label them. */
  const hourRules = (date) =>
    shownLines(
      columnDay(date, ZONE, LYON).lines,
      (line) => line.hours * HOUR_HEIGHT,
      MINIMUM_SPACING,
    ).filter((line) => !line.crossing);
  const hex = (colour) =>
    "#" +
    colour
      .match(/\d+/g)
      .slice(0, 3)
      .map((n) => Number(n).toString(16).padStart(2, "0"))
      .join("");

  await check("each day carries its own light and crossings", async () => {
    await page.evaluate(() => {
      document.querySelector('[data-test="scroller"]').scrollTop = 0;
    });
    await settle();
    const m = await measure();
    const sky = await measureSky();
    assert.ok(sky, "the sky is drawn");
    assert.equal(sky.blend, "darken", "darkens over a light grid");
    assert.equal(sky.days.length, week.length);
    sky.days.forEach((day, i) => {
      assert.ok(Math.abs(day.left - m.days[i].left) < 0.5, `day ${i} placed`);
      assert.ok(Math.abs(day.width - m.days[i].width) < 0.5, `day ${i} wide`);
      const want = columnDay(week[i], ZONE, LYON);
      assert.deepEqual(
        day.bands.map((b) => b.phase),
        want.bands.map((b) => b.phase),
        `day ${i}'s light`,
      );
      day.bands.forEach((band, j) => {
        const y = m.days[i].top + want.bands[j].from * HOUR_HEIGHT;
        assert.ok(Math.abs(band.top - y) < 1, `band ${j} of day ${i}`);
        assert.equal(hex(band.colour), TINTS.light[band.phase]);
      });
      assert.deepEqual(
        day.rules.map((r) => r.kind),
        want.crossings.map((c) => c.kind),
      );
      day.rules.forEach((rule, j) => {
        const y = m.days[i].top + want.crossings[j].hours * HOUR_HEIGHT;
        assert.ok(Math.abs(rule.top - y) < 1, `${rule.kind} on day ${i}`);
      });
    });
    // Calendar's clock hours give way to each day's Horizon Time hours.
    assert.equal(await calendarLines(), 0, "Calendar's hour lines are hidden");
    sky.days.forEach((day, i) => {
      const want = hourRules(week[i]);
      assert.ok(want.length > 0, `day ${i} has hours`);
      assert.equal(day.hours.length, want.length, `day ${i}'s hours`);
      day.hours.forEach((top, j) => {
        const y = m.days[i].top + want[j].hours * HOUR_HEIGHT;
        assert.ok(Math.abs(top - y) < 1, `hour ${j} of day ${i}`);
      });
    });
    // Today's fall on the gutter's labels, which are centred on theirs.
    const labels = m.lines
      .filter((l) => !/Sunrise|Sunset/.test(l.text))
      .map((l) => l.top + l.height / 2);
    const todays = sky.days[todayIndex].hours;
    assert.equal(todays.length, labels.length);
    todays.forEach((top, j) =>
      assert.ok(Math.abs(top - labels[j]) < 1, `today's hour ${j}`),
    );
    // A week's days don't share a sunrise: the rules aren't the gutter's.
    const sunrises = sky.days.map(
      (d, i) => d.rules.find((r) => r.kind === "sunrise").top - m.days[i].top,
    );
    assert.ok(new Set(sunrises.map((y) => y.toFixed(1))).size > 1);
  });

  await check("reads the moment under the pointer", async () => {
    const m = await measure();
    const day = m.days[todayIndex];
    const x = Math.round(day.left + day.width / 2);
    const y = Math.round(day.top + 9.4 * HOUR_HEIGHT);
    await page.mouse.move(x, y);
    await settle();
    const shown = await page.evaluate(() => {
      const el = document.getElementById("horizon-time-pointer");
      const box = el.getBoundingClientRect();
      const gutter = document
        .getElementById("horizon-time-gutter")
        .getBoundingClientRect();
      return el.hidden
        ? null
        : {
            lines: [...el.children].map((c) => c.textContent),
            centre: box.top + box.height / 2,
            left: box.left,
            right: box.right,
            overGutter: box.left < gutter.right,
            caught: getComputedStyle(el).pointerEvents !== "none",
          };
    });
    assert.ok(shown, "a reading is shown");
    const want = readout(
      instantAt(today, (y - day.top) / HOUR_HEIGHT, ZONE),
      LYON,
      ZONE,
    );
    assert.deepEqual(shown.lines, [want.reading, want.flipside, want.clock]);
    assert.ok(Math.abs(shown.centre - y) < 1, "at the pointer's height");
    const inset = day.right - shown.right;
    assert.ok(inset > 0 && inset < 8, "against the day's inner right edge");
    assert.equal(shown.overGutter, false, "clear of the gutter's labels");
    assert.equal(shown.caught, false, "never in the way of the pointer");
    // Anywhere across the day, it stays put.
    await page.mouse.move(Math.round(day.left + 4), y);
    await settle();
    const moved = await page.$eval("#horizon-time-pointer", (el) =>
      el.getBoundingClientRect().toJSON(),
    );
    assert.ok(
      Math.abs(moved.right - shown.right) < 0.5,
      "same place in the day",
    );
    // While a button is held, as Calendar drags out an event that fills the
    // day's width, it sits outside the day, clear of the event's chip.
    await page.mouse.down();
    await page.mouse.move(x, y + HOUR_HEIGHT, { steps: 3 });
    await settle();
    const dragged = await page.$eval("#horizon-time-pointer", (el) => ({
      box: el.getBoundingClientRect().toJSON(),
      lines: el.children.length,
    }));
    await page.mouse.up();
    assert.equal(dragged.lines, 2, "Horizon Time alone while dragging");
    assert.ok(
      dragged.box.left >= day.right || dragged.box.right <= day.left,
      "outside the day while dragging",
    );
    await page.mouse.move(5, 5);
    await settle();
    assert.equal(
      await page.$eval("#horizon-time-pointer", (el) => el.hidden),
      true,
      "gone once the pointer leaves the grid",
    );
  });

  await check("reads each event's times in Horizon Time", async () => {
    const from = 13.25;
    const to = 15.25;
    await page.evaluate(
      (weekHtml) => {
        const doc = new DOMParser().parseFromString(weekHtml, "text/html");
        document
          .querySelector('[role="main"]')
          .replaceWith(doc.querySelector('[role="main"]'));
      },
      mockCalendar({
        dates: week,
        chips: [
          {
            date: today,
            from,
            to,
            eventId: encodeEventId({ eventId: "x", calendarId: PRIMARY }),
            title: "(No title)",
          },
        ],
      }),
    );
    await page.locator("[data-eventid]").scrollIntoViewIfNeeded();
    await page.waitForSelector("#horizon-time-chips .htz-chip-time");
    await settle();
    const readingOf = (hours) =>
      readout(instantAt(today, hours, ZONE), LYON, ZONE).reading;
    const shown = () =>
      page.evaluate(() => {
        const time = document.querySelector("[data-eventid] .time");
        const chip = time.closest("[data-eventid]");
        const labels = [
          ...document.querySelectorAll("#horizon-time-chips .htz-chip-time"),
        ];
        const label = labels[0]?.getBoundingClientRect();
        // The text itself, as it's the text that's covered.
        const text = document.createRange();
        text.selectNodeContents(time);
        const covered = text.getBoundingClientRect();
        return {
          count: labels.length,
          text: labels[0]?.textContent,
          overTime:
            label &&
            Math.abs(label.top - covered.top) < 1 &&
            Math.abs(label.left - covered.left) < 1,
          withinChip:
            label && label.right <= chip.getBoundingClientRect().right + 0.5,
          background: labels[0] && getComputedStyle(labels[0]).backgroundColor,
          chipBackground: getComputedStyle(chip).backgroundColor,
        };
      });
    const first = await shown();
    assert.equal(first.count, 1, "the screen reader's text is left alone");
    assert.equal(first.text, `${readingOf(from)} – ${readingOf(to)}`);
    assert.ok(first.overTime, "over Calendar's clock times");
    assert.ok(first.withinChip, "inside the chip");
    assert.equal(
      first.background,
      first.chipBackground,
      "on the chip's colour",
    );
    // As Calendar retimes a chip in place, a draft as it's dragged out.
    await page.evaluate(() => {
      document.querySelector("[data-eventid] .time").firstChild.data =
        "1:30 – 3:15pm";
    });
    await page.waitForFunction(
      (want) =>
        document.querySelector("#horizon-time-chips .htz-chip-time")
          ?.textContent === want,
      `${readingOf(13.5)} – ${readingOf(to)}`,
    );
    // Calendar draws a chip being dragged out in a layer of its own, hung
    // off the body outside [role="main"], over the day it's on.
    await page.evaluate(() => {
      const day = document
        .querySelector("[data-eventid]")
        .closest('[role="gridcell"]')
        .getBoundingClientRect();
      const hour = day.height / 24;
      const layer = document.createElement("div");
      layer.id = "drag-layer";
      layer.innerHTML = `<div class="event" style="position:fixed;left:${day.left}px;width:${day.width}px;top:${day.top + 16 * hour}px;height:${hour}px"><div class="time">4 – 5pm</div></div>`;
      document.body.append(layer);
    });
    await page.waitForFunction(
      (want) =>
        [
          ...document.querySelectorAll("#horizon-time-chips .htz-chip-time"),
        ].some((l) => l.textContent === want),
      `${readingOf(16)} – ${readingOf(17)}`,
    );
    await page.evaluate(() => document.getElementById("drag-layer").remove());
    await page.evaluate(
      (weekHtml) => {
        const doc = new DOMParser().parseFromString(weekHtml, "text/html");
        document
          .querySelector('[role="main"]')
          .replaceWith(doc.querySelector('[role="main"]'));
      },
      mockCalendar({ dates: week }),
    );
    await page.waitForFunction(
      () => !document.querySelector("#horizon-time-chips .htz-chip-time"),
    );
  });

  await check(
    "draws nothing where Calendar's clock disagrees, and says where to fix it",
    async () => {
      await setSettings({
        place: { ...LYON, at: Date.now() },
        timeZone: "Asia/Tokyo",
      });
      await page.waitForSelector("#horizon-time-gutter .htz-set-zone", {
        state: "visible",
      });
      const m = await measure();
      assert.equal(m.lines.length, 0, "no lines");
      assert.equal(await measureSky(), null, "no sky");
      assert.equal(await calendarLines(), 24, "Calendar's hour lines are back");
      const clock = await worker.evaluate(
        async () =>
          (await chrome.storage.local.get("calendarClock")).calendarClock,
      );
      assert.equal(clock.agrees, false);
      assert.equal(clock.offsetMinutes, offsetMinutes(Date.now(), ZONE));

      const options = await context.newPage();
      await options.goto(`chrome-extension://${extensionId}/options.html`);
      await options.waitForSelector("#time-zone.disagrees");
      // The zones that would agree are offered first, after the browser's.
      const offered = await options.$$eval("#time-zone option", (all) =>
        all.slice(1, 4).map((o) => o.value),
      );
      for (const zone of offered)
        assert.equal(
          offsetMinutes(Date.now(), zone),
          offsetMinutes(Date.now(), ZONE),
          `${zone} is offered first`,
        );
      if (SCREENSHOTS)
        await options.screenshot({
          path: path.join(SCREENSHOTS, "options-disagrees.png"),
        });
      await options.close();

      await setSettings({ place: { ...LYON, at: Date.now() }, timeZone: "" });
      await page.waitForSelector("#horizon-time-gutter .htz-line");
      assert.ok(await measureSky(), "back once they agree");
    },
  );

  if (SCREENSHOTS) {
    // Morning in view, where sunrise and the first marks are.
    await page.evaluate((h) => {
      document.querySelector('[data-test="scroller"]').scrollTop = 5 * h;
    }, HOUR_HEIGHT);
    await settle();
    await page.screenshot({ path: path.join(SCREENSHOTS, "week.png") });
  }

  await check("lightens over Calendar's dark theme", async () => {
    html = mockCalendar({ dates: week, theme: "dark" });
    await page.goto("https://calendar.google.com/calendar/u/0/r/week");
    await page.waitForSelector("#horizon-time-gutter .htz-line");
    await settle();
    const sky = await measureSky();
    assert.equal(sky.blend, "lighten");
    for (const band of sky.days[0].bands)
      assert.equal(hex(band.colour), TINTS.dark[band.phase]);
    if (SCREENSHOTS) {
      await page.evaluate((h) => {
        document.querySelector('[data-test="scroller"]').scrollTop = 5 * h;
      }, HOUR_HEIGHT);
      await settle();
      await page.screenshot({ path: path.join(SCREENSHOTS, "week-dark.png") });
    }
    html = mockCalendar({ dates: week });
    await page.goto("https://calendar.google.com/calendar/u/0/r/week");
    await page.waitForSelector("#horizon-time-gutter .htz-line");
  });

  await check(
    "hides, and gives the room back, outside the timed views",
    async () => {
      await page.evaluate(
        (month) => {
          const doc = new DOMParser().parseFromString(month, "text/html");
          document
            .querySelector('[role="main"]')
            .replaceWith(doc.querySelector('[role="main"]'));
        },
        mockCalendar({ dates: week, layout: "month" }),
      );
      await settle();
      const m = await measure();
      assert.equal(m.root, null);
      assert.equal(m.mainPadding, "0px");
    },
  );

  await check("comes back when the week does, without a reload", async () => {
    await page.evaluate(
      (weekHtml) => {
        const doc = new DOMParser().parseFromString(weekHtml, "text/html");
        document
          .querySelector('[role="main"]')
          .replaceWith(doc.querySelector('[role="main"]'));
      },
      mockCalendar({ dates: week }),
    );
    await page.waitForSelector("#horizon-time-gutter:not([hidden]) .htz-line");
    const m = await measure();
    assert.ok(Math.abs(m.root.right - m.days[0].left) < 0.5);
  });

  await check("follows the place as it changes", async () => {
    await setSettings({
      place: { ...TOKYO, at: Date.now() },
      timeZone: "",
    });
    await settle();
    await settle();
    const m = await measure();
    const tokyoSunrise = gutterDay(today, ZONE, TOKYO).find(
      (l) => l.crossing === "sunrise",
    );
    const sunrise = m.lines.find((l) => l.text === "Sunrise");
    const y = m.days[todayIndex].top + tokyoSunrise.hours * HOUR_HEIGHT;
    assert.ok(
      Math.abs(centre(sunrise) - y) < 1,
      `sunrise at ${centre(sunrise)}, expected ${y}`,
    );
  });

  await check("reads Calendar's own zone where it's set apart", async () => {
    // Calendar's clock, and so its now line, is New York's.
    html = mockCalendar({ dates: week, nowZone: "America/New_York" });
    await setSettings({
      place: { ...LYON, at: Date.now() },
      timeZone: "America/New_York",
    });
    await page.reload();
    await page.waitForSelector("#horizon-time-gutter:not([hidden]) .htz-line");
    await settle();
    const m = await measure();
    // The week's columns are New York's dates now; today's column is the
    // one for today in New York.
    const nyToday = wallClock(Date.now(), "America/New_York").date;
    const index = week.findIndex(
      (d) => d.day === nyToday.day && d.month === nyToday.month,
    );
    const cycle = sunCycleOn(nyToday, LYON);
    const hours = wallClock(cycle.sunrise.getTime(), "America/New_York").hours;
    const sunrise = m.lines.find((l) => l.text === "Sunrise");
    const y = m.days[index === -1 ? 0 : index].top + hours * HOUR_HEIGHT;
    assert.ok(
      Math.abs(centre(sunrise) - y) < 1,
      `sunrise at ${centre(sunrise)}, expected ${y}`,
    );
    html = mockCalendar({ dates: week });
    await setSettings({ place: { ...LYON, at: Date.now() }, timeZone: "" });
    await page.reload();
    await page.waitForSelector("#horizon-time-gutter:not([hidden]) .htz-line");
  });

  await check("asks for a place where there's none", async () => {
    await setSettings({ place: null, timeZone: "" });
    await page.waitForSelector("#horizon-time-gutter .htz-set-place");
    const m = await measure();
    assert.equal(m.lines.length, 0);
    assert.equal(await calendarLines(), 24, "Calendar's hour lines are back");
    // Its button opens the options page, by way of the service worker. Chrome
    // focuses an options page that's open rather than opening another, and
    // installing with no place opened one, so any is closed first.
    for (const open of context.pages())
      if (open.url().endsWith("/options.html")) await open.close();
    const [options] = await Promise.all([
      context.waitForEvent("page", {
        predicate: (p) => p.url().endsWith("/options.html"),
      }),
      page.click("#horizon-time-gutter .htz-set-place"),
    ]);
    await options.close();
  });

  await check("the options page sets the device's place", async () => {
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: 48.8566, longitude: 2.3522 });
    const options = await context.newPage();
    await options.goto(`chrome-extension://${extensionId}/options.html`);
    await options.click("#use-device");
    await options.waitForFunction(() =>
      /^\d+:\d\d /.test(document.getElementById("reading").textContent),
    );
    const { place } = await getSettings();
    assert.deepEqual(
      { latitude: place.latitude, longitude: place.longitude },
      { latitude: 48.86, longitude: 2.35 },
    );
    // Locate is the only way to set the place, and the page says how often
    // it updates.
    assert.equal(await options.locator("input").count(), 0);
    assert.equal(
      await options.textContent("#refresh-interval"),
      "Updates every hour.",
    );
    await page.waitForSelector("#horizon-time-gutter .htz-line");
    if (SCREENSHOTS)
      await options.screenshot({ path: path.join(SCREENSHOTS, "options.png") });
    await options.close();
  });

  await check("the service worker refreshes the place every hour", async () => {
    const alarm = await worker.evaluate(() =>
      chrome.alarms.get("refresh-location"),
    );
    assert.equal(alarm?.periodInMinutes, 60);
    // What the alarm runs: the worker asks its offscreen document, which has
    // the geolocation the worker lacks, and keeps the answer.
    const options = await context.newPage();
    await options.goto(`chrome-extension://${extensionId}/options.html`);
    const stop = await overrideOffscreenGeolocation({
      latitude: 45.764,
      longitude: 4.8357,
    });
    try {
      const hasPlace = await options.evaluate(() =>
        chrome.runtime.sendMessage({ type: "refresh-location" }),
      );
      assert.equal(hasPlace, true);
    } finally {
      stop();
    }
    const { place } = await getSettings();
    assert.deepEqual(
      { latitude: place.latitude, longitude: place.longitude },
      { latitude: 45.76, longitude: 4.84 },
    );
    await options.close();
  });

  // MARK: Events

  /** What an instant reads, as the checks compare them. */
  const readingAt = (ms) => {
    const r = horizonTime(new Date(ms), LYON);
    return `${r.display} ${r.label}`;
  };
  const sheet = () => page.locator("#horizon-time-sheet .sheet");
  /** The sheet's start or end fields, as shown. */
  const endFields = (index) =>
    page.evaluate((i) => {
      const row = document
        .getElementById("horizon-time-sheet")
        .shadowRoot.querySelectorAll(".end")[i];
      const [hours, minutes] = row.querySelectorAll(".num");
      return {
        date: row.querySelector(".date").value,
        hours: hours.value,
        minutes: minutes.value,
        label: row.querySelector(".label").value,
        clock: row.querySelector(".clock").textContent,
      };
    }, index);
  const sheetClosed = () =>
    page.waitForFunction(() => !document.getElementById("horizon-time-sheet"));
  const yAt = async (ms) => {
    const m = await measure();
    const { hours, date } = wallClock(ms, ZONE);
    const i = week.findIndex(
      (d) => d.day === date.day && d.month === date.month,
    );
    return {
      x: m.days[i].left + m.days[i].width / 2,
      y: m.days[i].top + hours * HOUR_HEIGHT,
    };
  };
  const sunrise = sunCycleOn(today, LYON).sunrise.getTime();
  const sunset = sunCycleOn(today, LYON).sunset.getTime();
  let seriesId;

  await check(
    "draws a new event out with Alt, in quarter hours of Horizon Time, and saves it kept to the sun",
    async () => {
      html = mockCalendar({ dates: week });
      await setSettings({ place: { ...LYON, at: Date.now() }, timeZone: "" });
      await page.goto("https://calendar.google.com/calendar/u/0/r/week");
      await page.waitForSelector("#horizon-time-gutter .htz-line");
      await page.evaluate(
        (top) => {
          document.querySelector('[data-test="scroller"]').scrollTop = top;
        },
        (wallClock(sunrise, ZONE).hours - 1) * HOUR_HEIGHT,
      );
      await settle();
      const from = await yAt(sunrise + 2 * 3_600_000 + 5 * 60_000);
      const to = await yAt(sunrise + 3 * 3_600_000 + 10 * 60_000);
      await page.keyboard.down("Alt");
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 6 });
      await page.mouse.up();
      await page.keyboard.up("Alt");
      await sheet().waitFor();

      // What the drag snapped to, from where the pointer was.
      const m = await measure();
      const day = m.days[todayIndex];
      const instantAtY = (y) =>
        instantAt(today, (y - day.top) / HOUR_HEIGHT, ZONE);
      const start = snapToSun(instantAtY(from.y), LYON);
      const end = snapToSun(instantAtY(to.y), LYON);
      const want = endAt(start, LYON, ZONE);
      const shown = await endFields(0);
      assert.deepEqual(
        { hours: shown.hours, minutes: shown.minutes, label: shown.label },
        {
          hours: String(want.hours),
          minutes: String(want.minutes).padStart(2, "0"),
          label: want.label,
        },
      );
      assert.equal(
        readingAt(start),
        "2:00 pastrise",
        "snapped to the quarter hour",
      );
      if (SCREENSHOTS)
        await page.screenshot({ path: path.join(SCREENSHOTS, "sheet.png") });

      await sheet().locator(".title").fill("Morning walk");
      await sheet().locator(".repeat").selectOption("daily");
      assert.equal(await sheet().locator(".tie").inputValue(), "reading");
      await sheet().locator("button.primary").click();
      await sheetClosed();

      const [series] = api.all(PRIMARY);
      seriesId = series.id;
      assert.equal(series.summary, "Morning walk");
      assert.deepEqual(series.recurrence, ["RRULE:FREQ=DAILY"]);
      assert.equal(Date.parse(series.start.dateTime), start);
      assert.equal(Date.parse(series.end.dateTime), end);
      assert.equal(series.start.timeZone, ZONE);
      const record = readRecord(series.extendedProperties.private);
      assert.equal(record.anchor.tether, "reading");
      // Every occurrence for the next three months reads as the first did,
      // though sunrise, and so the clock time, moves.
      const occurrences = api.occurrences(
        PRIMARY,
        series.id,
        Date.now() + 90 * 864e5,
      );
      assert.ok(occurrences.length >= 89, `${occurrences.length} occurrences`);
      const clockTimes = new Set();
      for (const o of occurrences.slice(1, 85)) {
        assert.equal(
          readingAt(Date.parse(o.start.dateTime)),
          "2:00 pastrise",
          o.id,
        );
        clockTimes.add(
          wallClock(Date.parse(o.start.dateTime), ZONE).hours.toFixed(3),
        );
      }
      assert.ok(clockTimes.size > 10, "kept to the sun, not the clock");
    },
  );

  let teaId;
  await check(
    "reads an event in Horizon Time beside Calendar's popover, and edits it there",
    async () => {
      const start = Math.floor((sunset - 3_600_000) / 1000) * 1000;
      const tea = api.seed(PRIMARY, {
        summary: "Tea",
        start: { dateTime: new Date(start).toISOString(), timeZone: ZONE },
        end: {
          dateTime: new Date(start + 1_800_000).toISOString(),
          timeZone: ZONE,
        },
      });
      teaId = tea.id;
      html = mockCalendar({
        dates: week,
        chips: [
          {
            date: today,
            from: wallClock(start, ZONE).hours,
            to: wallClock(start + 1_800_000, ZONE).hours,
            eventId: encodeEventId({ eventId: tea.id, calendarId: PRIMARY }),
            title: "Tea",
          },
        ],
      });
      await page.goto("https://calendar.google.com/calendar/u/0/r/week");
      await page.waitForSelector("#horizon-time-gutter .htz-line");
      await page.locator(`[data-eventid]`).scrollIntoViewIfNeeded();
      await page.locator(`[data-eventid]`).click();
      const card = page.locator("#horizon-time-card .card");
      await card.waitFor();
      // Over the grid, with the popover open, the pointer's tag stays away.
      const chipBox = await page.locator(`[data-eventid]`).boundingBox();
      await page.mouse.move(chipBox.x + 4, chipBox.y + chipBox.height + 20, {
        steps: 3,
      });
      await settle();
      assert.equal(
        await page.$eval("#horizon-time-pointer", (el) => el.hidden),
        true,
        "no pointer's tag while Calendar's popover is open",
      );
      const text = await card.textContent();
      assert.ok(
        text.includes(readingAt(start)),
        `${text} has ${readingAt(start)}`,
      );
      const flipside = horizonFlipside(new Date(start), LYON);
      assert.ok(
        text.includes(`${flipside.display} ${flipside.label}`),
        "and its flipside",
      );
      if (SCREENSHOTS)
        await page.screenshot({ path: path.join(SCREENSHOTS, "card.png") });

      await card.locator("button").click();
      await sheet().waitFor();
      assert.equal(await sheet().locator(".title").inputValue(), "Tea");
      assert.equal(
        await sheet().locator(".tie").inputValue(),
        "clock",
        "not tied until chosen",
      );
      const shown = await endFields(0);
      assert.equal(
        `${shown.hours}:${shown.minutes} ${shown.label}`,
        readingAt(start),
      );
      // Two hours before sunset instead, kept to it.
      await sheet().locator(".end").first().locator(".num").first().fill("2");
      await sheet().locator(".tie").selectOption("reading");
      const moved = await endFields(0);
      assert.equal(
        `${moved.hours}:${moved.minutes} ${moved.label}`,
        "2:00 tilset",
      );
      await sheet().locator("button.primary").click();
      await sheetClosed();

      const saved = api.get(PRIMARY, tea.id);
      const savedStart = Date.parse(saved.start.dateTime);
      assert.equal(readingAt(savedStart), "2:00 tilset");
      assert.equal(
        Date.parse(saved.end.dateTime) - savedStart,
        1_800_000,
        "as long as it was",
      );
      assert.equal(
        readRecord(saved.extendedProperties.private).anchor.tether,
        "reading",
      );
    },
  );

  await check(
    "the keeper keeps an event moved to another date to the sun",
    async () => {
      // Moved a week on, at the same clock time, as in Calendar's own UI.
      const stored = api.get(PRIMARY, teaId);
      const start = Date.parse(stored.start.dateTime) + 7 * 864e5;
      stored.start = {
        ...stored.start,
        dateTime: new Date(start).toISOString(),
      };
      stored.end = {
        ...stored.end,
        dateTime: new Date(start + 1_800_000).toISOString(),
      };
      // Asked from a page, as a worker's own messages don't reach it.
      const options = await context.newPage();
      await options.goto(`chrome-extension://${extensionId}/options.html`);
      const reply = await options.evaluate(() =>
        chrome.runtime.sendMessage({ type: "calendar", op: "keep" }),
      );
      await options.close();
      assert.deepEqual(reply, { ok: true });
      const kept = Date.parse(api.get(PRIMARY, teaId).start.dateTime);
      assert.equal(readingAt(kept), "2:00 tilset");
      assert.notEqual(kept, start, "moved to where the sun is that day");
      assert.equal(
        wallClock(kept, ZONE).date.day,
        wallClock(start, ZONE).date.day,
      );
    },
  );

  await check(
    "changes one occurrence alone, which the keeper then leaves",
    async () => {
      // The next occurrence shown this week, or today's where today ends it.
      const occurrences = api.occurrences(
        PRIMARY,
        seriesId,
        Date.now() + 14 * 864e5,
      );
      const shownDays = week.map((d) => `${d.month}-${d.day}`);
      const pick =
        occurrences.find((o) => {
          const { date } = wallClock(Date.parse(o.start.dateTime), ZONE);
          return (
            date.day !== today.day &&
            shownDays.includes(`${date.month}-${date.day}`)
          );
        }) ?? occurrences[0];
      const start = Date.parse(pick.start.dateTime);
      const { date, hours } = wallClock(start, ZONE);
      html = mockCalendar({
        dates: week,
        chips: [
          {
            date,
            from: hours,
            to: hours + 1,
            eventId: encodeEventId({ eventId: pick.id, calendarId: PRIMARY }),
            title: "Morning walk",
          },
        ],
      });
      await page.goto("https://calendar.google.com/calendar/u/0/r/week");
      await page.waitForSelector("#horizon-time-gutter .htz-line");
      await page.locator("[data-eventid]").scrollIntoViewIfNeeded();
      await page.locator("[data-eventid]").click();
      await page.locator("#horizon-time-card .card button").click();
      await sheet().waitFor();
      assert.equal(await sheet().locator(".repeat").inputValue(), "daily");
      await sheet().locator(".end").first().locator(".num").nth(1).fill("30");
      await sheet().locator("button.primary").click();
      // A repeat asks which part the change is for.
      await sheet().locator(".scope button", { hasText: "This event" }).click();
      await sheetClosed();

      const changed = api.get(PRIMARY, pick.id);
      assert.equal(
        readingAt(Date.parse(changed.start.dateTime)),
        "2:30 pastrise",
      );
      assert.equal(
        changed.extendedProperties.private.horizonTimePlaced,
        "held",
      );
      const options = await context.newPage();
      await options.goto(`chrome-extension://${extensionId}/options.html`);
      await options.evaluate(() =>
        chrome.runtime.sendMessage({ type: "calendar", op: "keep" }),
      );
      await options.close();
      assert.equal(
        api.get(PRIMARY, pick.id).start.dateTime,
        changed.start.dateTime,
        "left where the person put it",
      );
    },
  );

  await check("the toolbar button reads Horizon Time", async () => {
    await setSettings({ place: { ...LYON, at: Date.now() }, timeZone: "" });
    // Read either side of a change, which can land between the two reads.
    const possible = (at) => badgeFor(horizonTime(new Date(at), LYON)).text;
    const before = possible(Date.now());
    let text;
    for (let tries = 0; tries < 50; tries++) {
      text = await worker.evaluate(() => chrome.action.getBadgeText({}));
      if (text) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(
      [before, possible(Date.now())].includes(text),
      `badge ${text}, expected ${before}`,
    );
    const alarm = await worker.evaluate(() => chrome.alarms.get("reading"));
    const changesAt = horizonTime(new Date(), LYON).changesAt.getTime();
    assert.ok(
      alarm && Math.abs(alarm.scheduledTime - changesAt) < 61_000,
      "an alarm for when it changes",
    );

    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await popup.waitForFunction(
      () => document.getElementById("reading").textContent,
    );
    const shown = await popup.evaluate(() => ({
      reading: document.getElementById("reading").textContent,
      flipside: document.getElementById("flipside").textContent,
    }));
    const now = new Date();
    const reading = horizonTime(now, LYON);
    const flipside = horizonFlipside(now, LYON);
    assert.equal(shown.reading, `${reading.display} ${reading.label}`);
    assert.equal(shown.flipside, `${flipside.display} ${flipside.label}`);
    if (SCREENSHOTS)
      await popup.screenshot({ path: path.join(SCREENSHOTS, "popup.png") });
    await popup.close();
  });

  // Last, since it stops the worker Playwright's `worker` handle points to.
  await check("the hourly alarm outlives Chrome clearing it", async () => {
    const options = await context.newPage();
    await options.goto(`chrome-extension://${extensionId}/options.html`);
    const alarm = () =>
      options.evaluate(() => chrome.alarms.get("refresh-location"));
    // Chrome may clear alarms when it restarts, which is this and a stopped
    // worker; the worker's next start must put the alarm back.
    await options.evaluate(() => chrome.alarms.clear("refresh-location"));
    assert.equal(await alarm(), undefined);
    const cdp = await devtools();
    try {
      const { targetInfos } = await cdp.send("Target.getTargets");
      const { targetId } = targetInfos.find((t) =>
        t.url.endsWith("/options.html"),
      );
      const { sessionId } = await cdp.send("Target.attachToTarget", {
        targetId,
        flatten: true,
      });
      // Playwright doesn't report a worker stopping, but DevTools does.
      const stopped = new Promise((resolve) =>
        cdp.on(({ method, params }) => {
          if (
            method === "ServiceWorker.workerVersionUpdated" &&
            params.versions.some(
              (v) =>
                v.scriptURL.endsWith("/background.js") &&
                v.runningStatus === "stopped",
            )
          )
            resolve();
        }),
      );
      await cdp.send("ServiceWorker.enable", {}, sessionId);
      await cdp.send("ServiceWorker.stopAllWorkers", {}, sessionId);
      await stopped;
    } finally {
      cdp.close();
    }
    // Any message wakes it; this one has no answer.
    await options
      .evaluate(() => chrome.runtime.sendMessage({ type: "wake" }))
      .catch(() => {});
    // The worker puts it back as it starts, without waiting on the message,
    // so it's polled for. (`waitForFunction` can't wait on a promise.)
    let restored;
    for (let tries = 0; !restored && tries < 50; tries++) {
      restored = await alarm();
      if (!restored) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal(restored?.periodInMinutes, 60, "no alarm after a restart");
    await options.close();
  });

  // Last of all, since it cuts every page off from the extension.
  await check(
    "steps aside, without errors, once the extension is reloaded under it",
    async () => {
      html = mockCalendar({ dates: week });
      await page.goto("https://calendar.google.com/calendar/u/0/r/week");
      await page.waitForSelector("#horizon-time-gutter .htz-line");
      assert.equal((await measure()).padded, true, "made room to begin with");
      const errors = [];
      const onError = (error) => errors.push(String(error));
      const onConsole = (message) => {
        if (message.type() === "error") errors.push(message.text());
      };
      page.on("pageerror", onError);
      page.on("console", onConsole);
      try {
        // As a rebuild loaded by hand does: Chrome doesn't run the new
        // script in tabs already open, but leaves the old one cut off.
        const options = await context.newPage();
        await options.goto(`chrome-extension://${extensionId}/options.html`);
        await options.evaluate(() => chrome.runtime.reload()).catch(() => {});
        // What would have the old script ask the extension or draw again.
        await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        await page.mouse.move(640, 400);
        await page.evaluate(() =>
          document.body.append(document.createElement("div")),
        );
        await page.waitForFunction(
          () => !document.getElementById("horizon-time-gutter"),
        );
        await settle();
        const left = await page.evaluate(() =>
          [
            "horizon-time-gutter",
            "horizon-time-sky",
            "horizon-time-chips",
            "horizon-time-pointer",
          ].filter((id) => document.getElementById(id)),
        );
        assert.deepEqual(left, [], "everything it drew is taken down");
        assert.equal((await measure()).padded, false, "its room given back");
        assert.deepEqual(errors, [], "no errors from the script cut off");
      } finally {
        page.off("pageerror", onError);
        page.off("console", onConsole);
      }
    },
  );
} finally {
  await context.close();
  await api.close();
  rmSync(userDataDir, { recursive: true, force: true });
  rmSync(DIST, { recursive: true, force: true });
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log("\nAll passed");
