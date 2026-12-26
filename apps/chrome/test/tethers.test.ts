import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { horizonTime, sunCycleOn } from "@horizon-time/core";
import {
  editorUrl,
  endAt,
  hasReadings,
  resolveEnd,
  ties,
} from "../src/sheet-model.ts";
import {
  endBefore,
  HELD,
  oneTimeChange,
  placeOccurrence,
  readRecord,
  repeatOf,
  sunStart,
  tetherAt,
  tetherProperties,
} from "../src/tethers.ts";
import { wallClock } from "../src/zoned.ts";

const WASHINGTON = { latitude: 38.9, longitude: -77.04 };
const ZONE = "America/New_York";
const TROMSO = { latitude: 69.6492, longitude: 18.9553 };
const DAY = 86_400_000;
const cycle = (month: number, day: number) =>
  sunCycleOn({ year: 2026, month, day }, WASHINGTON)!;

describe("tether records", () => {
  it("round-trip through an event's private properties", () => {
    const record = tetherAt(
      cycle(12, 4).sunrise.getTime() + 3_600_000,
      "reading",
      WASHINGTON,
    )!;
    const properties = tetherProperties(record) as Record<string, string>;
    assert.deepEqual(readRecord(properties), record);
    assert.equal(readRecord({}), null);
    assert.deepEqual(tetherProperties(null), {
      horizonTimeTether: null,
      horizonTimeAnchor: null,
    });
  });
});

describe("a one-time event", () => {
  const start = cycle(12, 4).sunrise.getTime() + 2 * 3_600_000 + 30_000;
  const record = tetherAt(start, "reading", WASHINGTON)!;

  it("is left where it is", () => {
    assert.deepEqual(oneTimeChange(record, start, ZONE), { kind: "none" });
  });

  it("moved to another date at the same time keeps to the sun there", () => {
    const change = oneTimeChange(record, start + 7 * DAY, ZONE);
    assert.equal(change.kind, "retime");
    if (change.kind !== "retime") return;
    const reading = horizonTime(new Date(change.start), WASHINGTON)!;
    assert.equal(`${reading.display} ${reading.label}`, "2:00 pastrise");
    assert.equal(change.record.date, "2026-12-11");
    assert.notEqual(change.start, start + 7 * DAY);
  });

  it("given a new time takes the anchor afresh there", () => {
    const change = oneTimeChange(record, start + 3 * 3_600_000, ZONE);
    assert.equal(change.kind, "recapture");
    if (change.kind !== "recapture") return;
    assert.equal(change.record.start, start + 3 * 3_600_000);
  });
});

describe("a repeat's occurrences", () => {
  const first = cycle(12, 4).sunset.getTime() - 3_600_000;
  const record = tetherAt(first, "reading", WASHINGTON)!;
  const original = first + 30 * DAY;
  const wanted = sunStart(record, original, ZONE)!;
  const occurrence = (start: number, placed?: string) => ({
    id: "x",
    original,
    start,
    end: start + 3_600_000,
    placed,
  });

  it("are placed where the anchor falls on their dates", () => {
    assert.equal(placeOccurrence(record, occurrence(original), ZONE), wanted);
    const reading = horizonTime(new Date(wanted), WASHINGTON)!;
    assert.equal(`${reading.display} ${reading.label}`, "1:00 tilset");
  });

  it("are left once placed", () => {
    assert.equal(
      placeOccurrence(record, occurrence(wanted, String(wanted)), ZONE),
      null,
    );
  });

  it("are left where the person moved or changed them", () => {
    assert.equal(
      placeOccurrence(
        record,
        occurrence(wanted + 600_000, String(wanted)),
        ZONE,
      ),
      null,
    );
    assert.equal(
      placeOccurrence(record, occurrence(original + 600_000), ZONE),
      null,
    );
    assert.equal(
      placeOccurrence(record, occurrence(original, HELD), ZONE),
      null,
    );
  });
});

describe("repeats", () => {
  it("names Calendar's rules the sheet offers", () => {
    assert.equal(repeatOf(undefined), "never");
    assert.equal(repeatOf(["RRULE:FREQ=DAILY"]), "daily");
    assert.equal(repeatOf(["RRULE:FREQ=WEEKLY;BYDAY=TU"]), "weekly");
    assert.equal(
      repeatOf(["RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"]),
      "weekdays",
    );
    assert.equal(repeatOf(["RRULE:FREQ=MONTHLY"]), "custom");
    assert.equal(
      repeatOf(["RRULE:FREQ=DAILY", "EXDATE:20261210T090000Z"]),
      "custom",
    );
  });

  it("end the second before a split", () => {
    assert.deepEqual(
      endBefore(["RRULE:FREQ=DAILY;COUNT=10"], Date.UTC(2026, 11, 10, 9)),
      ["RRULE:FREQ=DAILY;UNTIL=20261210T085959Z"],
    );
  });
});

describe("the sheet's ends", () => {
  it("show a reading on Calendar's date, and come back to the instant", () => {
    const start = cycle(12, 8).sunrise.getTime() + 2 * 3_600_000 + 15 * 60_000;
    const end = endAt(start, WASHINGTON, ZONE);
    assert.equal(end.kind, "horizon");
    const found = resolveEnd(end, WASHINGTON, ZONE);
    assert.ok("instant" in found);
    if (!("instant" in found)) return;
    assert.ok(Math.abs(found.instant - start) < 60_000);
    assert.equal(found.instant % 1000, 0, "a whole second");
    const reading = horizonTime(new Date(found.instant), WASHINGTON)!;
    assert.equal(`${reading.display} ${reading.label}`, "2:15 pastrise");
  });

  it("keep the reading when only the date changes", () => {
    const end = endAt(
      cycle(12, 8).sunset.getTime() - 3_600_000,
      WASHINGTON,
      ZONE,
    );
    assert.equal(end.kind, "horizon");
    const moved = { ...end, date: { year: 2027, month: 3, day: 20 } };
    const found = resolveEnd(moved, WASHINGTON, ZONE);
    assert.ok("instant" in found);
    if (!("instant" in found)) return;
    const reading = horizonTime(new Date(found.instant), WASHINGTON)!;
    assert.equal(`${reading.display} ${reading.label}`, "1:00 tilset");
    assert.deepEqual(wallClock(found.instant, ZONE).date, moved.date);
  });

  it("refuse a reading longer than its phase", () => {
    const found = resolveEnd(
      {
        kind: "horizon",
        date: { year: 2026, month: 12, day: 8 },
        label: "pastrise",
        hours: 11,
        minutes: 0,
      },
      WASHINGTON,
      ZONE,
    );
    assert.deepEqual(found, { miss: "overrun" });
  });

  it("are clock times where the sun doesn't cross", () => {
    const date = { year: 2026, month: 6, day: 21 };
    assert.equal(hasReadings(date, TROMSO, "Europe/Oslo"), false);
    assert.equal(
      endAt(Date.UTC(2026, 5, 21, 10), TROMSO, "Europe/Oslo").kind,
      "clock",
    );
  });
});

describe("ties", () => {
  it("offer the reading first, and the clock last", () => {
    const start = cycle(12, 8).sunrise.getTime() + 3 * 3_600_000;
    const offered = ties(start, WASHINGTON);
    assert.deepEqual(
      offered.map((t) => t.value),
      ["reading", "nearestMark", "daylightFraction", "clock"],
    );
    assert.equal(offered[0]?.name, "Pastrise");
    assert.equal(offered[1]?.name, "Distance to solar noon");
    assert.equal(offered[2]?.name, "Percent through the daytime");
    assert.deepEqual(ties(start, null), [{ value: "clock", name: "Clock" }]);
  });
});

describe("Calendar's own editor", () => {
  it("is filled in with the times worked out", () => {
    const url = new URL(
      editorUrl("https://calendar.google.com/calendar/u/0/r/eventedit", {
        summary: "Walk",
        start: Date.UTC(2026, 11, 8, 14, 15),
        end: Date.UTC(2026, 11, 8, 15, 15),
        timeZone: ZONE,
        rule: "RRULE:FREQ=DAILY",
      }),
    );
    assert.equal(
      url.searchParams.get("dates"),
      "20261208T141500Z/20261208T151500Z",
    );
    assert.equal(url.searchParams.get("text"), "Walk");
    assert.equal(url.searchParams.get("recur"), "RRULE:FREQ=DAILY");
  });
});
