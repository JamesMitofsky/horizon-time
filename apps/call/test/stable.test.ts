import assert from "node:assert/strict";
import { test } from "node:test";
import { keepWhileEqual, samePlaces } from "../src/client/stable.ts";
import type { Place } from "../src/shared/protocol.ts";

const paris: Place = { latitude: 48.86, longitude: 2.35, city: "Paris" };
const tokyo: Place = { latitude: 35.68, longitude: 139.69, city: "Tokyo" };

test("places are the same while their coordinates and order are", () => {
  assert.ok(samePlaces([paris, tokyo], [{ ...paris }, { ...tokyo }]));
  assert.ok(samePlaces([paris], [{ ...paris, city: null }]));
  assert.ok(!samePlaces([paris, tokyo], [paris]));
  assert.ok(!samePlaces([paris, tokyo], [tokyo, paris]));
  assert.ok(!samePlaces([paris], [{ ...paris, latitude: 48.87 }]));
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
