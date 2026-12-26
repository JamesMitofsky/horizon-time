import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BAND_HEIGHT,
  INSET_MAX,
  INSET_MIN,
  balancedRows,
  mosaicRows,
  pictureInset,
  pictureWidth,
} from "../src/shared/mosaic.ts";
import { H_UP_TO } from "../src/shared/layers.ts";

// The stage of a 1280 × 800 window, as the browser tests open it, and of a
// phone held upright.
const DESKTOP = { width: 1256, height: 720 };
const PHONE = { width: 374, height: 640 };
const GAP = 12;

const rows = (count: number, stage = DESKTOP, options = {}) =>
  mosaicRows(count, stage.width, stage.height, { gap: GAP, ...options });

test("rows are as even as they go, the shorter first", () => {
  assert.deepEqual(balancedRows(3, 2), [1, 2]);
  assert.deepEqual(balancedRows(4, 2), [2, 2]);
  assert.deepEqual(balancedRows(5, 2), [2, 3]);
  assert.deepEqual(balancedRows(7, 3), [2, 2, 3]);
  assert.deepEqual(balancedRows(11, 3), [3, 4, 4]);
});

test("nobody, nothing to lay out", () => {
  assert.deepEqual(rows(0), []);
});

test("one person has the whole stage", () => {
  assert.deepEqual(rows(1), [1]);
  assert.deepEqual(rows(1, PHONE), [1]);
});

test("two people split a wide stage in halves side by side", () => {
  assert.deepEqual(rows(2), [2]);
});

test("two people on a phone held upright are stacked", () => {
  assert.deepEqual(rows(2, PHONE), [1, 1]);
});

test("four people on a wide stage take a quarter each", () => {
  assert.deepEqual(rows(4), [2, 2]);
});

test("three on a wide stage: one over two", () => {
  assert.deepEqual(rows(3), [1, 2]);
});

test("a full call on a wide stage fits without scrolling", () => {
  const layout = rows(12);
  assert.equal(
    layout.reduce((a, b) => a + b, 0),
    12,
  );
  assert.deepEqual(layout, [4, 4, 4]);
});

test("a cap on columns holds, and rows too short to see scroll instead", () => {
  const layout = rows(11, PHONE, { maxColumns: 2, minRowHeight: 144 });
  assert.ok(layout.every((n) => n <= 2));
  assert.equal(
    layout.reduce((a, b) => a + b, 0),
    11,
  );
});

test("the picture keeps a margin of sky, within its bounds", () => {
  assert.equal(pictureInset(100, 100), INSET_MIN);
  assert.equal(pictureInset(2000, 2000), INSET_MAX);
  assert.equal(pictureInset(800, 400), 24);
  // A wide panel: the height decides, less the margin and the band.
  assert.equal(pictureWidth(1000, 400, 2), 2 * (400 - 48 - BAND_HEIGHT));
  // A tall one: the width does.
  assert.equal(pictureWidth(400, 1000), 400 - 48);
  // Too small for any picture.
  assert.equal(pictureWidth(20, 20), 0);
});

test("a lone tile on the browser tests' window is wide enough for f", () => {
  // shared/layers.ts pulls `f` for a picture over H_UP_TO device pixels,
  // and the browser tests run at a device pixel ratio of 1.
  assert.ok(pictureWidth(DESKTOP.width, DESKTOP.height) > H_UP_TO);
});
