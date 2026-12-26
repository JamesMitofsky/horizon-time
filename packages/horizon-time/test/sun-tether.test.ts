import assert from "node:assert/strict";
import { test } from "node:test";
import { horizonTime, sunCycleOn } from "../src/horizon-time.ts";
import {
  anchorInstant,
  captureAnchor,
  midday,
  snapToSun,
  SUN_TETHERS,
} from "../src/sun-tether.ts";

const WASHINGTON = { latitude: 38.9, longitude: -77.04 };
const DECEMBER = { year: 2026, month: 12, day: 4 };
const MARCH = { year: 2027, month: 3, day: 4 };
const cycle = (date: typeof DECEMBER) => sunCycleOn(date, WASHINGTON)!;

test("solar noon stays solar noon", () => {
  for (const tether of ["nearestMark", "daylightFraction"] as const) {
    const captured = captureAnchor(
      midday(cycle(DECEMBER)),
      tether,
      WASHINGTON,
    )!;
    assert.deepEqual(captured.date, DECEMBER);
    const later = anchorInstant(captured.anchor, MARCH, WASHINGTON)!;
    assert.ok(Math.abs(later - midday(cycle(MARCH))) <= 2000, tether);
  }
});

test("a reading holds its count from the crossing", () => {
  const start = cycle(DECEMBER).sunrise.getTime() + 2 * 3_600_000 + 1000;
  const { anchor } = captureAnchor(start, "reading", WASHINGTON)!;
  assert.deepEqual(anchor.position, {
    offset: { mark: "sunrise", seconds: 7201 },
  });
  const later = anchorInstant(anchor, MARCH, WASHINGTON)!;
  const reading = horizonTime(new Date(later), WASHINGTON)!;
  assert.equal(`${reading.display} ${reading.label}`, "2:00 pastrise");
});

test("every tether finds its own instant again", () => {
  const day = cycle(DECEMBER);
  for (let hours = 0.25; hours < 23.5; hours += 0.75) {
    const instant = day.sunrise.getTime() + hours * 3_600_000;
    for (const tether of SUN_TETHERS) {
      const captured = captureAnchor(instant, tether, WASHINGTON)!;
      const resolved = anchorInstant(
        captured.anchor,
        captured.date,
        WASHINGTON,
      )!;
      assert.ok(
        Math.abs(resolved - instant) <= 2000,
        `${tether} at ${hours} h`,
      );
    }
  }
});

test("snaps to quarter hours from the nearest mark", () => {
  const sunset = cycle(DECEMBER).sunset.getTime();
  const snapped = snapToSun(sunset + 22 * 60_000, WASHINGTON);
  assert.equal(snapped, Math.ceil((sunset + 15 * 60_000) / 1000) * 1000);
});

test("no anchor where the sun doesn't cross", () => {
  const tromso = { latitude: 69.6492, longitude: 18.9553 };
  assert.equal(
    captureAnchor(Date.UTC(2026, 5, 21, 12), "reading", tromso),
    null,
  );
});

test("daylight runs night, twilight, golden hour, day and back", async () => {
  const { daylightZones } = await import("../src/horizon-time.ts");
  const lyon = { latitude: 45.76, longitude: 4.84 };
  const start = new Date(Date.UTC(2026, 9, 15, 0) - 2 * 3_600_000);
  const zones = daylightZones(
    { start, end: new Date(start.getTime() + 86_400_000) },
    lyon,
  );
  assert.deepEqual(
    zones.map((z) => z.phase),
    [
      "night",
      "twilight",
      "goldenHour",
      "day",
      "goldenHour",
      "twilight",
      "night",
    ],
  );
  const cycle = sunCycleOn({ year: 2026, month: 10, day: 15 }, lyon)!;
  // Golden hour meets twilight at Horizon Time's own crossings.
  assert.equal(zones[2]?.from.getTime(), cycle.sunrise.getTime());
  assert.equal(zones[5]?.from.getTime(), cycle.sunset.getTime());
});
