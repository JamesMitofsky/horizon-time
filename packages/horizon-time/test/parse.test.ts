import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  isHorizonCoordinates,
  parseCalendarDate,
} from "../src/horizon-time.ts";
import { parseSunAnchor } from "../src/sun-tether.ts";

test("parseCalendarDate reads YYYY-MM-DD and nothing else", () => {
  assert.deepEqual(parseCalendarDate("2026-12-15"), {
    year: 2026,
    month: 12,
    day: 15,
  });
  assert.deepEqual(parseCalendarDate("2028-02-29"), {
    year: 2028,
    month: 2,
    day: 29,
  });
  // A year under 100 stays that year, not 1900 and up.
  assert.deepEqual(parseCalendarDate("0099-01-01"), {
    year: 99,
    month: 1,
    day: 1,
  });
  for (const bad of [
    "",
    "2026-2-15",
    "2026-02-30",
    "2027-02-29",
    "2026-13-01",
    "2026-00-10",
    "2026-12-15T00:00",
    "15/12/2026",
  ])
    assert.equal(parseCalendarDate(bad), null, bad);
});

test("isHorizonCoordinates takes places on Earth only", () => {
  assert.ok(isHorizonCoordinates({ latitude: 38.9, longitude: -77.04 }));
  assert.ok(isHorizonCoordinates({ latitude: -90, longitude: 180 }));
  for (const bad of [
    null,
    "38.9,-77",
    { latitude: 91, longitude: 0 },
    { latitude: 0, longitude: -181 },
    { latitude: Number.NaN, longitude: 0 },
    { latitude: "38.9", longitude: 0 },
    { latitude: 0 },
  ])
    assert.equal(isHorizonCoordinates(bad), false, JSON.stringify(bad));
});

test("parseSunAnchor takes every anchor the fixtures hold", () => {
  const fixtures = JSON.parse(
    readFileSync(
      new URL("../../../fixtures/sun-tether.json", import.meta.url),
      "utf8",
    ),
  ) as { anchors: { anchor: unknown }[] };
  assert.ok(fixtures.anchors.length > 0);
  for (const { anchor } of fixtures.anchors)
    assert.deepEqual(parseSunAnchor(anchor), anchor);
});

test("parseSunAnchor refuses what isn't an anchor", () => {
  for (const bad of [
    null,
    {},
    { tether: "nearestMark" },
    {
      tether: "sideways",
      position: { offset: { mark: "sunrise", seconds: 1 } },
    },
    {
      tether: "nearestMark",
      position: { offset: { mark: "noon", seconds: 1 } },
    },
    {
      tether: "nearestMark",
      position: { offset: { mark: "sunrise", seconds: "1" } },
    },
    {
      tether: "daylightFraction",
      position: { fraction: { daytime: true, value: 1.5 } },
    },
    {
      tether: "daylightFraction",
      position: { fraction: { daytime: "yes", value: 0.5 } },
    },
  ])
    assert.equal(parseSunAnchor(bad), null, JSON.stringify(bad));
});
