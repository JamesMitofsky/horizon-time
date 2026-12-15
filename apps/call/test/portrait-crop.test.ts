import assert from "node:assert/strict";
import { test } from "node:test";
import {
  TALLEST,
  isNarrowScreen,
  portraitCrop,
} from "../src/shared/portrait-crop.ts";

test("19.5:9 phones and narrower are narrow, in either orientation", () => {
  assert.ok(isNarrowScreen(402, 874)); // iPhone 17
  assert.ok(isNarrowScreen(874, 402));
  assert.ok(isNarrowScreen(1206, 2622)); // its pixels
  assert.ok(isNarrowScreen(393, 852)); // iPhone 16
  assert.ok(isNarrowScreen(412, 915)); // a 20:9 Android
  assert.ok(!isNarrowScreen(375, 667)); // iPhone SE, 16:9
  assert.ok(!isNarrowScreen(820, 1180)); // iPad Air
  assert.ok(!isNarrowScreen(1512, 982)); // a laptop
  assert.ok(!isNarrowScreen(0, 0));
});

test("a 9:16 portrait frame loses its top third", () => {
  assert.deepEqual(portraitCrop(720, 1280), {
    x: 0,
    y: 428,
    width: 720,
    height: 852,
  });
});

test("a 3:4 portrait frame loses only what takes it to the same shape", () => {
  const c = portraitCrop(720, 960);
  assert.equal(c.height, 852);
  assert.equal(c.y, 108);
});

test("landscape and square frames are sent whole", () => {
  assert.deepEqual(portraitCrop(1280, 720), {
    x: 0,
    y: 0,
    width: 1280,
    height: 720,
  });
  assert.deepEqual(portraitCrop(720, 720), {
    x: 0,
    y: 0,
    width: 720,
    height: 720,
  });
});

test("what's kept has an even height and is never taller than TALLEST", () => {
  for (const w of [359, 360, 480, 721, 1080]) {
    const c = portraitCrop(w, Math.round((w * 16) / 9));
    assert.equal(c.height % 2, 0);
    assert.ok(c.height / w <= TALLEST);
    assert.equal(c.y + c.height, Math.round((w * 16) / 9));
  }
});
