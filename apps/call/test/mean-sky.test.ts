import assert from "node:assert/strict";
import { test } from "node:test";
import { horizonTime } from "@horizon-time/core";
import {
  circularMean,
  cycleAngle,
  meanSky,
  momentAtAngle,
  sameRoster,
} from "../src/shared/mean-sky.ts";
import { keepWhileEqual } from "../src/client/stable.ts";

const LONDON = { latitude: 51.51, longitude: -0.13 };
const NEW_YORK = { latitude: 40.71, longitude: -74.01 };
const TOKYO = { latitude: 35.68, longitude: 139.69 };
const LONGYEARBYEN = { latitude: 78.22, longitude: 15.65 };
const NOW = new Date("2026-12-15T14:00:00Z");
const MINUTE = 60_000;

/** The smallest turn between two angles. */
const apart = (a: number, b: number) => {
  const d = Math.abs(a - b) % (2 * Math.PI);
  return Math.min(d, 2 * Math.PI - d);
};

test("an angle sits in the phase Horizon Time names", () => {
  const quarter: Record<string, [number, number]> = {
    pastrise: [0, Math.PI / 2],
    tilset: [Math.PI / 2, Math.PI],
    pastset: [Math.PI, 1.5 * Math.PI],
    tilrise: [1.5 * Math.PI, 2 * Math.PI],
  };
  for (let h = 0; h < 24; h++) {
    const at = new Date(NOW.getTime() + h * 60 * MINUTE);
    for (const place of [LONDON, NEW_YORK, TOKYO]) {
      const angle = cycleAngle(at, place)!;
      const [lo, hi] = quarter[horizonTime(at, place)!.label]!;
      assert.ok(
        angle >= lo - 1e-9 && angle <= hi + 1e-9,
        `${at.toISOString()}`,
      );
    }
  }
});

test("no angle where the sun doesn't cross the horizon", () => {
  assert.equal(cycleAngle(NOW, LONGYEARBYEN), null);
});

test("the circular mean wraps round sunrise", () => {
  const mean = circularMean([2 * Math.PI - 0.1, 0.1])!;
  assert.ok(apart(mean, 0) < 1e-9);
  assert.ok(apart(circularMean([0.5, 1.5])!, 1) < 1e-9);
  assert.equal(circularMean([]), null);
  assert.equal(circularMean([0, Math.PI]), null);
});

test("the moment found stands at the angle asked for", () => {
  for (let k = 0; k < 16; k++) {
    const angle = (k / 16) * 2 * Math.PI;
    for (const place of [LONDON, TOKYO]) {
      const at = momentAtAngle(angle, place, NOW)!;
      assert.ok(apart(cycleAngle(at, place)!, angle) < 1e-6, `${k}`);
      // Within half a cycle of now, either way.
      assert.ok(Math.abs(at.getTime() - NOW.getTime()) <= 16 * 60 * MINUTE);
    }
  }
});

test("alone, the call's sky is the reader's own now", () => {
  const sky = meanSky(NOW, [{ id: "a", place: LONDON }], "a")!;
  assert.deepEqual(sky.place, LONDON);
  assert.ok(Math.abs(sky.at.getTime() - NOW.getTime()) <= 1);
});

test("the call's sky stands at the average of everyone's", () => {
  const people = [
    { id: "a", place: LONDON },
    { id: "b", place: NEW_YORK },
    { id: "c", place: TOKYO },
    { id: "d", place: null },
    { id: "e", place: LONGYEARBYEN },
  ];
  const sky = meanSky(NOW, people, "b")!;
  assert.deepEqual(sky.place, NEW_YORK);
  const expected = circularMean(
    [LONDON, NEW_YORK, TOKYO].map((p) => cycleAngle(NOW, p)!),
  )!;
  assert.ok(apart(cycleAngle(sky.at, NEW_YORK)!, expected) < 1e-6);
});

test("someone joining moves the sky, and leaving moves it back", () => {
  const two = [
    { id: "a", place: LONDON },
    { id: "b", place: NEW_YORK },
  ];
  const before = meanSky(NOW, two, "a")!;
  const joined = meanSky(NOW, [...two, { id: "c", place: TOKYO }], "a")!;
  assert.notEqual(joined.at.getTime(), before.at.getTime());
  assert.equal(meanSky(NOW, two, "a")!.at.getTime(), before.at.getTime());
});

test("a reader with no place reads the sky over the first who has one", () => {
  const sky = meanSky(
    NOW,
    [
      { id: "a", place: null },
      { id: "b", place: TOKYO },
    ],
    "a",
  )!;
  assert.deepEqual(sky.place, TOKYO);
});

test("no sky where nobody is placed", () => {
  assert.equal(meanSky(NOW, [{ id: "a", place: null }], "a"), null);
  assert.equal(meanSky(NOW, [], null), null);
});

test("a roster is the same while its people and places are", () => {
  const lagos = { latitude: 6.45, longitude: 3.4, city: "Lagos" };
  const a: { id: string; place: typeof lagos | null }[] = [
    { id: "a", place: lagos },
    { id: "b", place: null },
  ];
  // A fresh copy, as each snapshot of the call gives.
  assert.ok(
    sameRoster(
      a,
      a.map((p) => ({ ...p })),
    ),
  );
  // A place's name isn't part of the sky.
  assert.ok(
    sameRoster(a, [
      {
        id: "a",
        place: { latitude: lagos.latitude, longitude: lagos.longitude },
      },
      { id: "b", place: null },
    ]),
  );
  assert.ok(!sameRoster(a, a.slice(0, 1)));
  assert.ok(!sameRoster(a, [...a].reverse()));
  assert.ok(
    !sameRoster(a, [
      { id: "a", place: { ...lagos, latitude: 6.46 } },
      { id: "b", place: null },
    ]),
  );
  assert.ok(
    !sameRoster(a, [
      { id: "a", place: lagos },
      { id: "b", place: lagos },
    ]),
  );
});

test("keepWhileEqual hands back the value it gave while it's equal", () => {
  let source = [1, 2];
  const read = keepWhileEqual(
    () => [...source],
    (x, y) => x.join() === y.join(),
  );
  const first = read();
  source = [1, 2];
  assert.equal(read(), first);
  source = [1, 3];
  const second = read();
  assert.notEqual(second, first);
  assert.deepEqual(second, [1, 3]);
});
