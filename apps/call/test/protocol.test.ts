import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cleanName,
  cleanPlace,
  parseClientMessage,
  parseServerMessage,
  type ParticipantView,
} from "../src/shared/protocol.ts";

const parse = (v: unknown) => parseClientMessage(JSON.stringify(v));

test("accepts a publish of mic and simulcast camera", () => {
  const msg = parse({
    type: "request",
    id: 1,
    request: {
      op: "publish",
      offer: "v=0",
      tracks: [
        { mid: "0", trackName: "mic" },
        { mid: "1", trackName: "camera", simulcast: true },
      ],
    },
  });
  assert.deepEqual(msg, {
    type: "request",
    id: 1,
    request: {
      op: "publish",
      offer: "v=0",
      tracks: [
        { mid: "0", trackName: "mic", simulcast: false },
        { mid: "1", trackName: "camera", simulcast: true },
      ],
    },
  });
});

test("refuses what the protocol doesn't define", () => {
  for (const bad of [
    "not json",
    "[]",
    { type: "nope" },
    { type: "request", id: 1.5, request: { op: "reset" } },
    {
      type: "request",
      id: 1,
      request: { op: "publish", offer: "", tracks: [] },
    },
    // A simulcast mic is a confused client.
    {
      type: "request",
      id: 1,
      request: {
        op: "publish",
        offer: "x",
        tracks: [{ mid: "0", trackName: "mic", simulcast: true }],
      },
    },
    {
      type: "request",
      id: 1,
      request: {
        op: "subscribe",
        tracks: [{ participantId: "a b", trackName: "camera" }],
      },
    },
    { type: "request", id: 1, request: { op: "layer", mid: "1", rid: "x" } },
    { type: "state", micOn: "yes" },
    { type: "chat", text: "   " },
    { type: "chat", text: "x".repeat(2001) },
    { type: "host", command: { action: "remove" } },
    { type: "stats", samples: Array(11).fill({ at: 1 }) },
  ]) {
    assert.equal(
      typeof bad === "string" ? parseClientMessage(bad) : parse(bad),
      null,
      JSON.stringify(bad),
    );
  }
});

test("stats keep only known fields and clamp junk to null or zero", () => {
  const msg = parse({
    type: "stats",
    quality: "fair",
    samples: [
      {
        at: 5,
        rttMs: "fast",
        bytesReceived: -3,
        candidateType: "relay",
        transport: "carrier pigeon",
        extra: 1,
      },
    ],
  });
  assert.equal(msg?.type, "stats");
  if (msg?.type !== "stats") return;
  assert.equal(msg.quality, "fair");
  assert.deepEqual(msg.samples[0], {
    at: 5,
    rttMs: null,
    jitterMs: null,
    packetLoss: null,
    framesDecoded: 0,
    framesDropped: 0,
    freezeCount: 0,
    concealment: null,
    bytesReceived: 0,
    bytesSent: 0,
    candidateType: "relay",
    transport: null,
  });
});

test("live names one to three mids", () => {
  assert.deepEqual(parse({ type: "live", mids: ["0", "1"] }), {
    type: "live",
    mids: ["0", "1"],
  });
  assert.equal(parse({ type: "live", mids: [] }), null);
  assert.equal(parse({ type: "live", mids: ["0", "1", "2", "3"] }), null);
  assert.equal(parse({ type: "live", mids: [1] }), null);
  assert.equal(parse({ type: "live", mids: "0" }), null);
});

test("chat is trimmed", () => {
  assert.deepEqual(parse({ type: "chat", text: "  hi  " }), {
    type: "chat",
    text: "hi",
  });
});

test("names are cleaned and capped", () => {
  assert.equal(cleanName("  Ada \n  Lovelace "), "Ada Lovelace");
  assert.equal(cleanName("\u0000​"), null);
  assert.equal(cleanName(42), null);
  assert.equal([...cleanName("é".repeat(60))!].length, 40);
});

test("a place is rounded to two places and its city cleaned", () => {
  assert.deepEqual(
    cleanPlace({
      latitude: 38.906557,
      longitude: -77.007642,
      city: " Wash\u0000ington ",
    }),
    { latitude: 38.91, longitude: -77.01, city: "Washington" },
  );
  assert.deepEqual(cleanPlace({ latitude: 0, longitude: 0, city: "" }), {
    latitude: 0,
    longitude: 0,
    city: null,
  });
});

test("anything that isn't a place is none", () => {
  for (const bad of [
    null,
    "38,-77",
    { latitude: 91, longitude: 0 },
    { latitude: 0, longitude: -180.5 },
    { latitude: "38", longitude: -77 },
    { latitude: Number.NaN, longitude: 0 },
    { longitude: 0 },
  ])
    assert.equal(cleanPlace(bad), null, JSON.stringify(bad));
});

const ADA: ParticipantView = {
  id: "p1",
  name: "Ada",
  role: "host",
  place: { latitude: 51.5, longitude: -0.13, city: "London" },
  micOn: true,
  cameraOn: false,
  quality: null,
  reconnecting: false,
};

test("the room's messages are read as the protocol says", () => {
  const roster = { type: "roster", participants: [ADA], locked: false };
  assert.deepEqual(parseServerMessage(JSON.stringify(roster)), roster);
  const failed = {
    type: "response",
    id: 3,
    ok: false,
    error: "sfu",
    sfu: { status: 410, code: null },
  };
  assert.deepEqual(parseServerMessage(JSON.stringify(failed)), failed);
  const subscribed = {
    type: "response",
    id: 4,
    ok: true,
    result: {
      op: "subscribe",
      offer: "v=0",
      tracks: [
        { participantId: "p1", trackName: "camera", rid: "h", mid: "2" },
      ],
    },
  };
  assert.deepEqual(parseServerMessage(JSON.stringify(subscribed)), subscribed);
});

test("a room message of another shape is none", () => {
  for (const bad of [
    "not json",
    JSON.stringify({ type: "roster", participants: [{ id: "p1" }] }),
    JSON.stringify({ type: "response", id: 1, ok: true, result: {} }),
    JSON.stringify({ type: "something-newer" }),
    JSON.stringify({ type: "end", reason: "bored" }),
  ])
    assert.equal(parseServerMessage(bad), null, bad);
});
