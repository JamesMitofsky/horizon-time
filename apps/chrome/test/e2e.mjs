/**
 * Loads the built extension into Chromium and runs it against the mock
 * calendar (`mock-calendar.mjs`), served at calendar.google.com so the
 * content script's match applies as it would there:
 *
 *   pnpm --filter @horizon-time/chrome test:e2e
 *   SCREENSHOTS=dir pnpm --filter @horizon-time/chrome test:e2e
 *
 * It checks what the script promises: room is made beside Calendar's hours
 * without covering them or misaligning the columns from their headers, the
 * lines sit at their instants on Calendar's clock and follow its scrolling,
 * nothing is drawn or padded outside the timed views, and the options page
 * sets a place from the device's location.
 *
 * It can't check Google's real markup, which needs a signed-in account;
 * the mock holds only what the script relies on.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sunCycleOn } from "@horizon-time/core";
import { gutterDay } from "../src/gutter.ts";
import { wallClock } from "../src/zoned.ts";
import { chromium } from "playwright";
import { GOOGLE_GUTTER, HOUR_HEIGHT, mockCalendar } from "./mock-calendar.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, "dist");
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

const userDataDir = mkdtempSync(path.join(tmpdir(), "htz-e2e-"));
const context = await chromium.launchPersistentContext(userDataDir, {
  channel: "chromium",
  headless: true,
  args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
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

  await setSettings({
    place: { ...LYON, source: "typed", at: Date.now() },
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

  if (SCREENSHOTS) {
    // Morning in view, where sunrise and the first marks are.
    await page.evaluate((h) => {
      document.querySelector('[data-test="scroller"]').scrollTop = 5 * h;
    }, HOUR_HEIGHT);
    await settle();
    await page.screenshot({ path: path.join(SCREENSHOTS, "week.png") });
  }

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
      place: { ...TOKYO, source: "typed", at: Date.now() },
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
    await setSettings({
      place: { ...LYON, source: "typed", at: Date.now() },
      timeZone: "America/New_York",
    });
    await settle();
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
  });

  await check("asks for a place where there's none", async () => {
    await setSettings({ place: null, timeZone: "" });
    await page.waitForSelector("#horizon-time-gutter .htz-set-place");
    const m = await measure();
    assert.equal(m.lines.length, 0);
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
      {
        latitude: place.latitude,
        longitude: place.longitude,
        source: place.source,
      },
      { latitude: 48.86, longitude: 2.35, source: "device" },
    );
    await page.waitForSelector("#horizon-time-gutter .htz-line");
    if (SCREENSHOTS)
      await options.screenshot({ path: path.join(SCREENSHOTS, "options.png") });
    await options.close();
  });
} finally {
  await context.close();
  rmSync(userDataDir, { recursive: true, force: true });
}

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log("\nAll passed");
