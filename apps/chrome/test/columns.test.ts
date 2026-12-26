import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sunCycleOn } from "@horizon-time/core";
import { columnDay, readout } from "../src/columns.ts";
import { calendarOffsetMinutes, lineAgrees } from "../src/now-line.ts";
import { instantAt, offsetMinutes, wallClock } from "../src/zoned.ts";

const LYON = { latitude: 45.76, longitude: 4.84 };
const WASHINGTON = { latitude: 38.9072, longitude: -77.0369 };

describe("instantAt", () => {
  it("inverts wallClock, across daylight saving too", () => {
    for (const [zone, date] of [
      ["Europe/Paris", { year: 2026, month: 3, day: 29 }],
      ["America/New_York", { year: 2026, month: 11, day: 1 }],
      ["Asia/Kolkata", { year: 2026, month: 6, day: 1 }],
    ] as const)
      for (const hours of [0, 1.5, 4, 12.25, 23.9]) {
        const clock = wallClock(instantAt(date, hours, zone), zone);
        assert.deepEqual(clock.date, date, `${zone} ${hours}`);
        assert.ok(Math.abs(clock.hours - hours) < 1e-6, `${zone} ${hours}`);
      }
  });

  it("knows each zone's offset", () => {
    const july = Date.UTC(2026, 6, 1);
    assert.equal(offsetMinutes(july, "Europe/Paris"), 120);
    assert.equal(offsetMinutes(july, "Asia/Kathmandu"), 345);
    assert.equal(offsetMinutes(july, "America/New_York"), -240);
  });
});

describe("columnDay", () => {
  it("covers the whole day in light, cut at its own crossings", () => {
    const date = { year: 2026, month: 10, day: 15 };
    const { bands, crossings } = columnDay(date, "Europe/Paris", LYON);
    assert.equal(bands[0]?.from, 0);
    assert.equal(bands.at(-1)!.to, 24);
    bands.slice(1).forEach((band, i) => assert.equal(band.from, bands[i]?.to));
    const sunrise = sunCycleOn(date, LYON)!.sunrise.getTime();
    const riseHours = wallClock(sunrise, "Europe/Paris").hours;
    assert.deepEqual(crossings[0], { kind: "sunrise", hours: riseHours });
    // Golden hour starts at Horizon Time's own sunrise.
    const golden = bands.find((b) => b.phase === "goldenHour")!;
    assert.ok(Math.abs(golden.from - riseHours) < 1e-9);
  });

  it("puts a day's sunrise an hour lower the day the clocks go forward", () => {
    const before = columnDay(
      { year: 2026, month: 3, day: 7 },
      "America/New_York",
      WASHINGTON,
    ).crossings[0]?.hours;
    const after = columnDay(
      { year: 2026, month: 3, day: 8 },
      "America/New_York",
      WASHINGTON,
    ).crossings[0]?.hours;
    assert.ok(before !== undefined && after !== undefined);
    assert.ok(
      after - before > 0.9 && after - before < 1,
      `${before} → ${after}`,
    );
  });
});

describe("readout", () => {
  it("reads as the gutter reads, with its flipside", () => {
    const sunset = sunCycleOn({ year: 2026, month: 10, day: 15 }, LYON)!.sunset;
    const read = readout(sunset.getTime() - 90 * 60_000, LYON, "Europe/Paris")!;
    assert.equal(read.reading, "1:30 TS");
    assert.match(read.flipside!, /^\d+:\d\d PR$/);
  });
});

describe("the now line", () => {
  it("agrees only with the zone whose clock it shows", () => {
    const now = Date.UTC(2026, 6, 1, 10, 7);
    const date = { year: 2026, month: 7, day: 1 };
    // 12:07 in Paris.
    assert.ok(lineAgrees(date, 12 + 7 / 60, "Europe/Paris", now));
    assert.ok(!lineAgrees(date, 12 + 7 / 60, "Europe/London", now));
    assert.equal(calendarOffsetMinutes(date, 12 + 7 / 60, now), 120);
  });
});

describe("badgeFor", async () => {
  const { badgeFor, DAY_COLOUR, NIGHT_COLOUR } =
    await import("../src/badge.ts");
  const { horizonTime } = await import("@horizon-time/core");
  it("fits the count in four characters, coloured by phase", () => {
    const cycle = sunCycleOn({ year: 2026, month: 6, day: 21 }, LYON)!;
    const morning = horizonTime(
      new Date(cycle.sunrise.getTime() + 2.5 * 3_600_000),
      LYON,
    );
    assert.deepEqual(badgeFor(morning), { text: "2:30", colour: DAY_COLOUR });
    const night = horizonTime(new Date(cycle.sunset.getTime() + 60_000), LYON);
    assert.deepEqual(badgeFor(night), { text: "0:01", colour: NIGHT_COLOUR });
    assert.equal(badgeFor(null).text, "");
  });
});

describe("decodeEventId", async () => {
  const { decodeEventId, encodeEventId } = await import("../src/event-ids.ts");
  it("reads the event and its calendar from a chip", () => {
    const ref = {
      eventId: "abc123_20261208T090000Z",
      calendarId: "someone@example.com",
    };
    assert.deepEqual(decodeEventId(encodeEventId(ref)), ref);
    assert.deepEqual(decodeEventId(btoa("e1 team@g")), {
      eventId: "e1",
      calendarId: "team@group.calendar.google.com",
    });
    assert.deepEqual(decodeEventId("not base64!"), {
      eventId: "not base64!",
      calendarId: "primary",
    });
  });
});
