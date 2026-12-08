import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  HORIZON_LABELS,
  horizonTime,
  sunCycleOn,
  type HorizonCoordinates,
} from "@horizon-time/core";
import {
  decodeDateKey,
  encodeDateKey,
  gutterDay,
  hourMarks,
  shownLines,
} from "../src/gutter.ts";
import { wallClock } from "../src/zoned.ts";

const LYON: HorizonCoordinates = { latitude: 45.76, longitude: 4.84 };
const SYDNEY: HorizonCoordinates = { latitude: -33.8688, longitude: 151.2093 };
const WASHINGTON: HorizonCoordinates = {
  latitude: 38.9072,
  longitude: -77.0369,
};
const TOKYO: HorizonCoordinates = { latitude: 35.6762, longitude: 139.6503 };
const TROMSO: HorizonCoordinates = { latitude: 69.6492, longitude: 18.9553 };

describe("hourMarks", () => {
  it("says what a reading at each mark would say", () => {
    for (const place of [LYON, SYDNEY]) {
      for (let month = 1; month <= 12; month++) {
        const cycle = sunCycleOn({ year: 2026, month, day: 1 }, place);
        assert.ok(cycle);
        const marks = hourMarks(cycle);
        assert.ok(marks.length > 0);
        assert.deepEqual(
          marks,
          [...marks].sort((a, b) => a.instant - b.instant),
        );
        for (const mark of marks) {
          assert.ok(mark.instant >= cycle.sunrise.getTime());
          assert.ok(mark.instant < cycle.nextSunrise.getTime());
          const reading = horizonTime(new Date(mark.instant), place);
          assert.ok(reading);
          assert.equal(reading.label, mark.label);
          assert.equal(reading.seconds, mark.hours * 3600);
        }
        // Each label appears, in the cycle's order.
        const order = marks
          .map((m) => m.label)
          .filter((label, i, all) => label !== all[i - 1]);
        assert.deepEqual(order, [...HORIZON_LABELS]);
      }
    }
  });
});

describe("gutterDay", () => {
  it("keeps only what falls on the date, in order, on Calendar's clock", () => {
    const date = { year: 2026, month: 12, day: 8 };
    const { lines, isComplete } = gutterDay(date, "Europe/Paris", LYON);
    assert.ok(isComplete);
    assert.deepEqual(
      lines,
      [...lines].sort((a, b) => a.instant - b.instant),
    );
    for (const line of lines) {
      const clock = wallClock(line.instant, "Europe/Paris");
      assert.deepEqual(clock.date, date);
      assert.equal(line.hours, clock.hours);
      assert.ok(line.hours >= 0 && line.hours < 24);
    }
    const crossings = lines.filter((l) => l.crossing);
    assert.deepEqual(
      crossings.map((l) => l.text),
      ["Sunrise", "Sunset"],
    );
    const cycle = sunCycleOn(date, LYON)!;
    assert.equal(crossings[0].instant, cycle.sunrise.getTime());
    assert.equal(crossings[1].instant, cycle.sunset.getTime());
    // A December morning in Lyon: sunrise after eight on the clock.
    assert.ok(crossings[0].hours > 8 && crossings[0].hours < 8.5);
  });

  it("labels every mark as a reading at its instant would", () => {
    const { lines } = gutterDay(
      { year: 2026, month: 6, day: 21 },
      "Australia/Sydney",
      SYDNEY,
    );
    const marks = lines.filter((l) => !l.crossing);
    assert.ok(marks.length > 10);
    for (const mark of marks) {
      const reading = horizonTime(new Date(mark.instant), SYDNEY)!;
      assert.equal(reading.label, mark.label);
      assert.equal(`${reading.display}`, mark.text);
    }
  });

  it("places lines by clock time on a day daylight saving shortens", () => {
    // Clocks in Washington skip from 2:00 to 3:00 on March 8, 2026, so
    // sunrise, after it, is an hour later on the clock than the hours
    // elapsed since midnight.
    const date = { year: 2026, month: 3, day: 8 };
    const { lines } = gutterDay(date, "America/New_York", WASHINGTON);
    const sunrise = lines.find((l) => l.crossing === "sunrise")!;
    const midnight = Date.UTC(2026, 2, 8, 5); // 00:00 EST
    const elapsed = (sunrise.instant - midnight) / 3_600_000;
    assert.ok(Math.abs(sunrise.hours - (elapsed + 1)) < 1e-9);
    assert.ok(sunrise.hours > 7 && sunrise.hours < 7.6);
  });

  it("follows the calendar's zone, not the place's", () => {
    // Tokyo's sun read on a calendar kept in Los Angeles: its sunrise lands
    // in the afternoon before, on Los Angeles' clock.
    const date = { year: 2026, month: 12, day: 8 };
    const { lines, isComplete } = gutterDay(date, "America/Los_Angeles", TOKYO);
    assert.ok(isComplete);
    const sunrise = lines.find((l) => l.crossing === "sunrise")!;
    assert.ok(sunrise.hours > 13 && sunrise.hours < 15);
    for (const line of lines)
      assert.deepEqual(
        wallClock(line.instant, "America/Los_Angeles").date,
        date,
      );
  });

  it("says when the sun skips a crossing", () => {
    for (const month of [6, 12]) {
      const { lines, isComplete } = gutterDay(
        { year: 2026, month, day: 21 },
        "Europe/Oslo",
        TROMSO,
      );
      assert.equal(isComplete, false);
      assert.equal(lines.filter((l) => l.crossing).length, 0);
    }
  });
});

describe("shownLines", () => {
  const line = (y: number, crossing?: "sunrise") => ({ y, crossing });
  const ys = (lines: { y: number }[]) => lines.map((l) => l.y);

  it("keeps marks that have room", () => {
    const lines = [line(0), line(40), line(80, "sunrise"), line(120)];
    assert.deepEqual(ys(shownLines(lines, (l) => l.y, 20)), [0, 40, 80, 120]);
  });

  it("leaves out a mark crowding the one above", () => {
    const lines = [line(0), line(10), line(40)];
    assert.deepEqual(ys(shownLines(lines, (l) => l.y, 20)), [0, 40]);
  });

  it("gives way to a crossing either side", () => {
    assert.deepEqual(
      ys(shownLines([line(0), line(10, "sunrise")], (l) => l.y, 20)),
      [10],
    );
    assert.deepEqual(
      ys(shownLines([line(0, "sunrise"), line(10)], (l) => l.y, 20)),
      [0],
    );
    assert.deepEqual(
      ys(shownLines([line(0), line(30), line(40, "sunrise")], (l) => l.y, 20)),
      [0, 40],
    );
  });
});

describe("data-datekey", () => {
  it("decodes Google's packed dates", () => {
    for (const date of [
      { year: 2026, month: 12, day: 8 },
      { year: 2028, month: 2, day: 29 },
      { year: 1999, month: 1, day: 31 },
    ])
      assert.deepEqual(decodeDateKey(encodeDateKey(date)), date);
    // As gray-weekends and week-tally read it: 2026-12-08.
    assert.deepEqual(decodeDateKey(String((56 << 9) | (12 << 5) | 8)), {
      year: 2026,
      month: 12,
      day: 8,
    });
  });

  it("refuses what isn't a date", () => {
    for (const raw of [
      null,
      "",
      "abc",
      "-5",
      String((56 << 9) | (2 << 5) | 30),
      String(56 << 9),
    ])
      assert.equal(decodeDateKey(raw), null, String(raw));
  });
});
