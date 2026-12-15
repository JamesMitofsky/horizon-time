import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MONTHLY_BUDGET_BYTES,
  budgetState,
  monthKey,
  profileForNewCall,
} from "../src/shared/budget.ts";
import {
  DOWNLINK_BUDGET,
  LAYER_COST,
  SCREEN_COST,
  videoPlan,
  type Tile,
} from "../src/shared/layers.ts";
import { classifyQuality } from "../src/shared/quality.ts";
import { HOLD_MS, SpeakerTracker } from "../src/shared/speaker.ts";

const tile = (
  participantId: string,
  width: number,
  extra: Partial<Tile> = {},
): Tile => ({
  participantId,
  width,
  height: Math.round((width * 9) / 16),
  visible: true,
  ...extra,
});

test("a tile pulls the smallest layer that fills it in device pixels", () => {
  const plan = videoPlan(
    [
      tile("a", 1200),
      tile("b", 961),
      tile("c", 960),
      tile("d", 481),
      tile("e", 480),
      tile("f", 960, { visible: false }),
    ],
    "standard",
    [],
    // Room for everything, so the budget doesn't step any down.
    { reserved: -10_000_000 },
  );
  assert.deepEqual(Object.fromEntries(plan), {
    a: "f",
    b: "f",
    c: "h",
    d: "h",
    e: "q",
    f: null,
  });
});

test("a portrait picture is measured by its long side", () => {
  const plan = videoPlan(
    [tile("a", 540, { height: 960 }), tile("b", 300, { height: 1000 })],
    "standard",
    [],
  );
  assert.deepEqual(Object.fromEntries(plan), { a: "h", b: "f" });
});

test("a lone large tile gets f, and so do two while the budget lasts", () => {
  const plan = (tiles: Tile[], speakers: string[] = []) =>
    Object.fromEntries(videoPlan(tiles, "standard", speakers));
  assert.deepEqual(plan([tile("a", 2000)]), { a: "f" });
  // Two at f cost 5 Mbps, over the 4.5 budget: the one who spoke least
  // recently steps down.
  assert.deepEqual(plan([tile("a", 2000), tile("b", 2000)], ["b", "a"]), {
    a: "h",
    b: "f",
  });
  assert.deepEqual(plan([tile("a", 2000), tile("b", 2000)], ["a"]), {
    a: "f",
    b: "h",
  });
});

test("the budget steps the largest layers down first, and never below q", () => {
  const ids = Array.from({ length: 11 }, (_, i) => `p${i}`);
  const plan = videoPlan(
    ids.map((id) => tile(id, 1600)),
    "standard",
    ["p3"],
  );
  const cost = [...plan.values()].reduce(
    (sum, rid) => sum + (rid ? LAYER_COST[rid] : 0),
    0,
  );
  assert.ok(cost <= DOWNLINK_BUDGET, `${cost} over budget`);
  // Nothing at f while anything's left at h to give way first, and the
  // active speaker among the last to step down.
  const rids = [...plan.values()];
  assert.ok(!rids.includes("f"));
  assert.equal(plan.get("p3"), "h");
  assert.ok(rids.every((r) => r === "h" || r === "q"));

  // More tiles than the budget has room for even at q: all stay at q, and
  // the SFU's own fallback takes it from there.
  const crowd = videoPlan(
    ids.map((id) => tile(id, 1600)),
    "standard",
    [],
    { reserved: DOWNLINK_BUDGET },
  );
  assert.ok([...crowd.values()].every((r) => r === "q"));
});

test("a shared screen being watched comes out of the budget", () => {
  const tiles = [tile("a", 2000)];
  assert.equal(videoPlan(tiles, "standard", []).get("a"), "f");
  assert.equal(
    videoPlan(tiles, "standard", [], { reserved: SCREEN_COST }).get("a"),
    "h",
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
    { degraded: true },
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
