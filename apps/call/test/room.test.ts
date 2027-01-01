import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_PARTICIPANTS } from "../src/shared/protocol.ts";
import {
  EMPTY_CLOSE_MS,
  LINK_LIFETIME_MS,
  RECONNECT_GRACE_MS,
  activeEncodings,
  admission,
  dropSession,
  expiredReconnects,
  leave,
  markLive,
  newCall,
  nextDeadline,
  publicationViews,
  removePublications,
  screenSharer,
  shouldClose,
  type Call,
  type Participant,
  type RoomRecord,
} from "../src/shared/room.ts";

const person = (id: string, extra: Partial<Participant> = {}): Participant => ({
  id,
  identity: `guest:${id}`,
  name: id,
  role: "guest",
  place: null,
  resume: "r",
  sessionId: `s-${id}`,
  micOn: true,
  cameraOn: true,
  quality: null,
  joinedAt: 0,
  disconnectedAt: null,
  ...extra,
});

function callWith(...ids: string[]): Call {
  const call = newCall(0, "standard");
  for (const id of ids) call.participants[id] = person(id);
  call.emptySince = ids.length ? null : 0;
  return call;
}

const camera = (participantId: string) => ({
  participantId,
  trackName: "camera" as const,
  kind: "video" as const,
  simulcast: true,
  sessionId: `s-${participantId}`,
  mid: "1",
  sfuTrackName: `camera-${participantId}`,
});

test("the twelfth seat is the last, for hosts too", () => {
  const ids = Array.from({ length: MAX_PARTICIPANTS - 1 }, (_, i) => `p${i}`);
  const call = callWith(...ids);
  assert.equal(admission(call, "guest:new", "guest"), null);
  call.participants.p11 = person("p11");
  assert.equal(admission(call, "guest:new", "guest"), "full");
  assert.equal(admission(call, "user:github:1", "host"), "full");
});

test("someone in their reconnect grace period still holds a seat", () => {
  const ids = Array.from({ length: MAX_PARTICIPANTS }, (_, i) => `p${i}`);
  const call = callWith(...ids);
  call.participants.p0!.disconnectedAt = 1;
  assert.equal(admission(call, "guest:new", "guest"), "full");
});

test("a locked room admits only its host; removed people never", () => {
  const call = callWith("a");
  call.locked = true;
  assert.equal(admission(call, "guest:x", "guest"), "locked");
  assert.equal(admission(call, "user:github:1", "host"), null);
  call.removed.push("guest:x");
  call.locked = false;
  assert.equal(admission(call, "guest:x", "guest"), "removed");
});

test("encodings: q always, plus every layer someone prefers", () => {
  const call = callWith("pub", "a", "b");
  call.publications.push(camera("pub"));
  assert.deepEqual(activeEncodings(call, "pub", "camera"), ["q"]);
  call.subscriptions.a = [
    { mid: "5", participantId: "pub", trackName: "camera", rid: "f" },
  ];
  assert.deepEqual(activeEncodings(call, "pub", "camera"), ["f", "q"]);
  call.subscriptions.b = [
    { mid: "6", participantId: "pub", trackName: "camera", rid: "h" },
  ];
  assert.deepEqual(activeEncodings(call, "pub", "camera"), ["f", "h", "q"]);
  call.subscriptions.b = [
    { mid: "6", participantId: "pub", trackName: "camera", rid: null },
  ];
  assert.deepEqual(activeEncodings(call, "pub", "camera"), ["f", "h", "q"]);
});

test("unpublishing drops everyone's subscriptions to it", () => {
  const call = callWith("pub", "a");
  call.publications.push(camera("pub"));
  call.subscriptions.a = [
    { mid: "5", participantId: "pub", trackName: "camera", rid: "h" },
  ];
  const gone = removePublications(call, "pub", ["1"]);
  assert.equal(gone.length, 1);
  assert.deepEqual(call.publications, []);
  assert.deepEqual(call.subscriptions.a, []);
});

test("a publication is live once its publisher says so, and only theirs", () => {
  const call = callWith("pub", "a");
  call.publications.push({ ...camera("pub"), live: false });
  assert.equal(publicationViews(call)[0]!.live, false);
  // Someone else can't vouch for it, and a mid it doesn't have does nothing.
  assert.equal(markLive(call, "a", ["1"]), false);
  assert.equal(markLive(call, "pub", ["9"]), false);
  assert.equal(markLive(call, "pub", ["1"]), true);
  assert.equal(publicationViews(call)[0]!.live, true);
  // Said again, as after a reconnect: nothing new to tell anyone.
  assert.equal(markLive(call, "pub", ["1"]), false);
});

test("a publication stored before liveness was tracked counts as live", () => {
  const call = callWith("pub");
  call.publications.push(camera("pub"));
  assert.equal(publicationViews(call)[0]!.live, true);
});

test("dropping a session forgets its publications, subscriptions and ID", () => {
  const call = callWith("pub", "a");
  call.publications.push(camera("pub"), {
    ...camera("a"),
    sfuTrackName: "camera-a",
  });
  call.subscriptions.pub = [
    { mid: "7", participantId: "a", trackName: "camera", rid: "q" },
  ];
  call.subscriptions.a = [
    { mid: "5", participantId: "pub", trackName: "camera", rid: "h" },
  ];
  dropSession(call, "pub");
  assert.deepEqual(
    call.publications.map((p) => p.participantId),
    ["a"],
  );
  assert.equal(call.subscriptions.pub, undefined);
  assert.deepEqual(call.subscriptions.a, []);
  assert.equal(call.participants.pub!.sessionId, null);
});

test("one screen sharer at a time is visible to the room", () => {
  const call = callWith("a", "b");
  assert.equal(screenSharer(call), null);
  call.publications.push({
    ...camera("b"),
    trackName: "screen",
    simulcast: false,
  });
  assert.equal(screenSharer(call), "b");
});

test("the last one out starts the close timer", () => {
  const call = callWith("a");
  leave(call, "a", 1000);
  assert.equal(call.emptySince, 1000);
  assert.equal(shouldClose(call, 1000 + EMPTY_CLOSE_MS - 1), false);
  assert.equal(shouldClose(call, 1000 + EMPTY_CLOSE_MS), true);
});

test("deadlines: grace periods, the empty close, and the link's expiry", () => {
  const record: RoomRecord = {
    slug: "s",
    hostIdentity: "h",
    createdAt: 0,
    idleSince: 50,
  };
  assert.equal(nextDeadline(record, null), 50 + LINK_LIFETIME_MS);
  const call = callWith("a", "b");
  assert.equal(nextDeadline(record, call), Infinity);
  call.participants.a!.disconnectedAt = 2000;
  call.participants.b!.disconnectedAt = 1000;
  assert.equal(nextDeadline(record, call), 1000 + RECONNECT_GRACE_MS);
  assert.deepEqual(expiredReconnects(call, 1000 + RECONNECT_GRACE_MS), ["b"]);
});
