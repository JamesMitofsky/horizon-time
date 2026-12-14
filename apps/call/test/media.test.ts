import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MONTHLY_BUDGET_BYTES,
  budgetState,
  monthKey,
  profileForNewCall,
} from "../src/shared/budget.ts";
import { videoPlan, type Tile } from "../src/shared/layers.ts";
import { classifyQuality } from "../src/shared/quality.ts";
import { HOLD_MS, SpeakerTracker } from "../src/shared/speaker.ts";

const tile = (
  participantId: string,
  width: number,
  extra: Partial<Tile> = {},
): Tile => ({
  participantId,
  width,
  visible: true,
  ...extra,
});

test("standard: wide tiles h, small tiles q, hidden none", () => {
  const plan = videoPlan(
    [
      tile("a", 1200),
      tile("b", 480),
      tile("c", 399),
      tile("d", 480, { visible: false }),
    ],
    "standard",
    [],
  );
  assert.deepEqual(
    [...plan],
    [
      ["a", "h"],
      ["b", "h"],
      ["c", "q"],
      ["d", null],
    ],
  );
});

test("a lone large tile gets f; a lone small one, or one of two, doesn't", () => {
  const plan = (tiles: Tile[]) => [
    ...videoPlan(tiles, "standard", []).values(),
  ];
  assert.deepEqual(plan([tile("a", 960)]), ["f"]);
  assert.deepEqual(plan([tile("a", 959)]), ["h"]);
  assert.deepEqual(plan([tile("a", 1200), tile("b", 1200)]), ["h", "h"]);
  // One on screen and one scrolled away: the one on screen is alone.
  assert.deepEqual(
    plan([tile("a", 1200), tile("b", 1200, { visible: false })]),
    ["f", null],
  );
});

test("economy pulls q everywhere", () => {
  const plan = videoPlan([tile("a", 1200)], "economy", []);
  assert.deepEqual([...plan.values()], ["q"]);
});

test("audio-first: the speaker at h, three recent speakers at q, nobody else", () => {
  const ids = ["a", "b", "c", "d", "e", "f"];
  const plan = videoPlan(
    ids.map((id) => tile(id, 480)),
    "audio-first",
    ["c", "a", "e", "b", "f"],
  );
  assert.deepEqual(Object.fromEntries(plan), {
    a: "q",
    b: "q",
    c: "h",
    d: null,
    e: "q",
    f: null,
  });
});

test("degraded: only the active speaker, at q", () => {
  const plan = videoPlan(
    [tile("a", 1200), tile("b", 480)],
    "standard",
    ["b", "a"],
    true,
  );
  assert.deepEqual(Object.fromEntries(plan), { a: null, b: "q" });
});

test("the budget warns at 80% and blocks at 100%", () => {
  assert.equal(budgetState(0), "ok");
  assert.equal(budgetState(MONTHLY_BUDGET_BYTES * 0.8 - 1), "ok");
  assert.equal(budgetState(MONTHLY_BUDGET_BYTES * 0.8), "warn");
  assert.equal(budgetState(MONTHLY_BUDGET_BYTES), "blocked");
  assert.equal(profileForNewCall("warn"), "economy");
  assert.equal(profileForNewCall("ok"), "standard");
  assert.equal(monthKey(Date.UTC(2026, 11, 31, 23, 59)), "2026-12");
  assert.equal(monthKey(Date.UTC(2027, 0, 1)), "2027-01");
});

test("quality: good, fair, poor, or nothing to go on", () => {
  assert.equal(
    classifyQuality({ rttMs: null, packetLoss: null, jitterMs: null }),
    null,
  );
  assert.equal(
    classifyQuality({ rttMs: 80, packetLoss: 0, jitterMs: 5 }),
    "good",
  );
  assert.equal(
    classifyQuality({ rttMs: 300, packetLoss: 0, jitterMs: 5 }),
    "fair",
  );
  assert.equal(
    classifyQuality({ rttMs: 80, packetLoss: 0.1, jitterMs: 5 }),
    "poor",
  );
});

test("a new speaker must hold the floor before taking it", () => {
  const t = new SpeakerTracker();
  const levels = (a: number, b: number) =>
    new Map([
      ["a", a],
      ["b", b],
    ]);
  let now = 0;
  for (let i = 0; i < 10; i++)
    assert.equal(t.update(levels(0.3, 0), (now += 100)), "a");
  // b gets louder; a stays the speaker until b has been louder for HOLD_MS.
  const start = now;
  let speaker = "a";
  while (speaker === "a") speaker = t.update(levels(0, 0.4), (now += 100))!;
  assert.equal(speaker, "b");
  assert.ok(now - start >= HOLD_MS, `switched after ${now - start} ms`);
  assert.deepEqual(t.speakers, ["b", "a"]);
});

test("silence keeps the last speaker; leaving clears them", () => {
  const t = new SpeakerTracker();
  t.update(new Map([["a", 0.5]]), 0);
  assert.equal(t.update(new Map([["a", 0]]), 100), "a");
  assert.equal(t.update(new Map(), 200), null);
});
