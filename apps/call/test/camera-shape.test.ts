import assert from "node:assert/strict";
import { test } from "node:test";
import { SHAPE, cameraCrop } from "../src/shared/camera-shape.ts";

test("a phone's upright 9:16 frame loses its top third", () => {
  assert.deepEqual(cameraCrop(720, 1280), {
    x: 0,
    y: 428,
    width: 720,
    height: 852,
  });
});

test("a 16:9 laptop camera loses its sides, evenly", () => {
  assert.deepEqual(cameraCrop(1920, 1080), {
    x: 320,
    y: 0,
    width: 1280,
    height: 1080,
  });
});

test("a 4:3 camera loses less of its sides", () => {
  assert.deepEqual(cameraCrop(640, 480), {
    x: 36,
    y: 0,
    width: 568,
    height: 480,
  });
});

test("a square frame goes sideways, losing its top and bottom", () => {
  const c = cameraCrop(720, 720);
  assert.equal(c.width, 720);
  assert.equal(c.height, 606);
  assert.equal(c.y, 56);
});

test("an upright frame short of the shape loses its sides", () => {
  const c = cameraCrop(900, 960);
  assert.equal(c.height, 960);
  assert.equal(c.width, 810);
  assert.equal(c.x, 44);
});

test("every crop is the shape, even-sized and inside the frame", () => {
  for (const [w, h] of [
    [1280, 720],
    [720, 1280],
    [1920, 1080],
    [1080, 1920],
    [640, 480],
    [480, 640],
    [721, 1283],
    [1000, 1000],
  ] as const) {
    const c = cameraCrop(w, h);
    const long = Math.max(c.width, c.height);
    const short = Math.min(c.width, c.height);
    assert.ok(Math.abs(long / short - SHAPE) < 0.01, `${w}×${h}`);
    assert.equal(c.width % 2, 0);
    assert.equal(c.height % 2, 0);
    assert.ok(c.x >= 0 && c.y >= 0);
    assert.ok(c.x + c.width <= w && c.y + c.height <= h);
    assert.equal(c.height > c.width, h > w);
  }
});
