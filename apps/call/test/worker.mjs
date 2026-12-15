// The Worker and its Durable Objects under `wrangler dev` (workerd, as in
// production), driven over HTTP and WebSockets the way browsers drive
// them, against test/fake-sfu.mjs in place of Cloudflare's SFU. It checks
// signaling, the cap, the host's controls and reconnects; media itself
// needs real browsers and the real SFU.
//
//   pnpm --filter @horizon-time/call test:worker

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startStack } from "./harness.mjs";

const CLOSE = {
  removed: 4001,
  ended: 4002,
  replaced: 4003,
  unauthorized: 4004,
  refused: 4005,
};

let stack, base;

before(async () => {
  stack = await startStack();
  base = stack.base;
});

after(() => stack?.stop());

let nextIp = 1;

class Browser {
  cookies = new Map();
  // Each browser its own address, as the token limit is per IP. Cloudflare
  // sets this header at the edge, overwriting whatever a client sends.
  ip = `198.51.100.${nextIp++}`;
  async request(path, { method = "GET", body } = {}) {
    const res = await fetch(`${base}${path}`, {
      method,
      redirect: "manual",
      headers: {
        Origin: base,
        "CF-Connecting-IP": this.ip,
        Cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(";");
      const eq = pair.indexOf("=");
      this.cookies.set(pair.slice(0, eq), pair.slice(eq + 1));
    }
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }
  async join(slug, name, extra = {}) {
    const res = await this.request(`/api/rooms/${slug}/token`, {
      method: "POST",
      body: { name, ...extra },
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body;
  }
}

/** A signaling connection that keeps every message for `next` to find. */
class Signal {
  messages = [];
  waiters = [];
  nextId = 1;
  constructor(slug, token, resume, headers) {
    const q = new URLSearchParams({ token, ...(resume ? { resume } : {}) });
    const url = `${base.replace("http", "ws")}/api/rooms/${slug}/ws?${q}`;
    // Node's WebSocket (undici's) takes headers, which browsers' doesn't.
    this.ws = headers ? new WebSocket(url, { headers }) : new WebSocket(url);
    const closed = new Promise((resolve) =>
      this.ws.addEventListener("close", (e) =>
        resolve({ code: e.code, reason: e.reason }),
      ),
    );
    // Read through a getter, with a deadline, so a socket that stays open
    // fails the test instead of hanging it.
    Object.defineProperty(this, "closed", {
      get: () =>
        Promise.race([
          closed,
          new Promise((_, reject) =>
            setTimeout(
              () => reject(new Error("socket stayed open")),
              5000,
            ).unref(),
          ),
        ]),
    });
    this.ws.addEventListener("message", (e) => {
      const msg = JSON.parse(e.data);
      this.messages.push(msg);
      for (const w of [...this.waiters]) if (w.match(msg)) w.resolve(msg);
    });
  }
  /** The first message, already received or still to come, that matches. */
  next(type, pred = () => true, ms = 5000) {
    const match = (m) => m.type === type && pred(m);
    const seen = this.messages.find(match);
    if (seen) {
      this.messages.splice(this.messages.indexOf(seen), 1);
      return Promise.resolve(seen);
    }
    return new Promise((resolve, reject) => {
      const w = {
        match,
        resolve: (m) => {
          clearTimeout(timer);
          this.waiters.splice(this.waiters.indexOf(w), 1);
          this.messages.splice(this.messages.indexOf(m), 1);
          resolve(m);
        },
      };
      const timer = setTimeout(() => {
        this.waiters.splice(this.waiters.indexOf(w), 1);
        reject(
          new Error(
            `no ${type} within ${ms} ms; have ${JSON.stringify(this.messages.map((m) => m.type))}`,
          ),
        );
      }, ms);
      this.waiters.push(w);
    });
  }
  send(msg) {
    this.ws.send(JSON.stringify(msg));
  }
  async request(request) {
    const id = this.nextId++;
    this.send({ type: "request", id, request });
    return this.next("response", (m) => m.id === id);
  }
}

/** A new room, made by a signed-in host. Hosts are told apart by name, and
 * each may make 20 rooms an hour, so tests past the twentieth room bring
 * their own. */
async function hostRoom(name = "Hana Host") {
  const host = new Browser();
  assert.equal(
    (
      await host.request("/api/auth/dev", {
        method: "POST",
        body: { name },
      })
    ).status,
    200,
  );
  const created = await host.request("/api/rooms", { method: "POST" });
  assert.equal(created.status, 201);
  return { host, slug: created.body.slug };
}

test("rooms are created only from our own pages, signed in or not", async () => {
  // Signed out: the guest cookie it's given makes it the host, in this
  // browser only.
  const b = new Browser();
  const made = await b.request("/api/rooms", { method: "POST" });
  assert.equal(made.status, 201);
  assert.ok(b.cookies.has("guest"), "guest identity cookie");
  const own = made.body.slug;
  assert.equal((await b.request(`/api/rooms/${own}`)).body.isHost, true);
  assert.equal((await b.join(own, "Gus")).role, "host");
  const other = new Browser();
  assert.equal((await other.request(`/api/rooms/${own}`)).body.isHost, false);
  assert.ok(!other.cookies.has("guest"), "looking at a room sets no cookie");
  assert.equal((await other.join(own, "Olga")).role, "guest");

  const res = await fetch(`${base}/api/rooms`, {
    method: "POST",
    headers: { Origin: "https://evil.example" },
  });
  assert.equal(res.status, 403);
  const { host, slug } = await hostRoom();
  assert.match(slug, /^[A-Za-z0-9_-]{22}$/);
  assert.deepEqual((await host.request(`/api/rooms/${slug}`)).body, {
    locked: false,
    full: false,
    active: false,
    isHost: true,
  });
  assert.equal((await b.request(`/api/rooms/${"x".repeat(22)}`)).status, 404);
});

test("the reader's rough place, for the sky, kept by no one", async () => {
  // wrangler dev places a request where it guesses the developer is, or
  // nowhere offline, so either answer is right; what's checked is its shape.
  const res = await fetch(`${base}/api/approximate-location`);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  if (res.status === 204) return;
  assert.equal(res.status, 200);
  const place = await res.json();
  assert.equal(typeof place.latitude, "number");
  assert.equal(typeof place.longitude, "number");
  assert.ok(Math.abs(place.latitude) <= 90 && Math.abs(place.longitude) <= 180);
  assert.ok(place.city === null || typeof place.city === "string");
});

test("everyone's place is the Worker's to give, never the browser's", async () => {
  // The room hears where a caller is from the Worker alone: a place header
  // sent with the WebSocket is replaced by the one Cloudflare's
  // geolocation gives, or dropped where it gives none (offline, here).
  const res = await fetch(`${base}/api/approximate-location`);
  const found = res.status === 200 ? await res.json() : null;
  const { host, slug } = await hostRoom();
  const { token } = await host.join(slug, "Hana");
  const forged = JSON.stringify({ latitude: 1, longitude: 2, city: "Forged" });
  const signal = new Signal(slug, token, null, { "X-Call-Place": forged });
  const { self, participants } = await signal.next("welcome");
  assert.deepEqual(
    participants.find((p) => p.id === self.id).place,
    self.place,
  );
  if (!found) assert.equal(self.place, null);
  else {
    assert.notEqual(self.place?.city, "Forged");
    assert.equal(self.place.latitude, +found.latitude.toFixed(2));
    assert.equal(self.place.longitude, +found.longitude.toFixed(2));
  }
  signal.ws.close();
});

test("guests need a name; tokens carry TURN servers", async () => {
  const { slug } = await hostRoom();
  const guest = new Browser();
  assert.equal(
    (
      await guest.request(`/api/rooms/${slug}/token`, {
        method: "POST",
        body: {},
      })
    ).status,
    400,
  );
  const t = await guest.join(slug, "Gus");
  assert.equal(t.role, "guest");
  assert.ok(t.iceServers.some((s) => String(s.urls).includes("turns:")));
  assert.ok(guest.cookies.has("guest"), "guest identity cookie");
});

test("publish, subscribe, layers and encoding pause", async () => {
  const { host, slug } = await hostRoom();
  const h = new Signal(slug, (await host.join(slug)).token);
  const welcome = await h.next("welcome");
  assert.equal(welcome.self.role, "host");

  const pub = await h.request({
    op: "publish",
    offer: "fake-offer",
    tracks: [
      { mid: "0", trackName: "mic" },
      { mid: "1", trackName: "camera", simulcast: true },
    ],
  });
  assert.equal(pub.ok, true, pub.error);
  assert.equal(pub.result.answer, "fake-answer");
  assert.deepEqual((await h.next("encodings")).active, ["q"]);

  const guest = new Browser();
  const g = new Signal(slug, (await guest.join(slug, "Gus")).token);
  const gw = await g.next("welcome");
  assert.deepEqual(gw.publications.map((p) => p.trackName).sort(), [
    "camera",
    "mic",
  ]);

  const sub = await g.request({
    op: "subscribe",
    tracks: [
      { participantId: welcome.self.id, trackName: "camera", rid: "f" },
      { participantId: welcome.self.id, trackName: "mic" },
      { participantId: welcome.self.id, trackName: "screen" },
    ],
  });
  assert.equal(sub.ok, true, sub.error);
  assert.equal(sub.result.offer, "fake-offer");
  const byName = Object.fromEntries(
    sub.result.tracks.map((t) => [t.trackName, t]),
  );
  assert.ok(byName.camera.mid && byName.mic.mid);
  assert.equal(byName.screen.error, "not published");
  assert.deepEqual((await h.next("encodings")).active, ["f", "q"]);
  assert.equal(
    (await g.request({ op: "renegotiate", answer: "fake-answer" })).ok,
    true,
  );

  // The subscription asked the SFU for f with fallback to lower layers.
  const pull = stack.sfu.calls.findLast(
    (c) => c.path.endsWith("/tracks/new") && !c.body.sessionDescription,
  );
  assert.deepEqual(pull.body.tracks.find((t) => t.simulcast).simulcast, {
    preferredRid: "f",
    priorityOrdering: "asciibetical",
    ridNotAvailable: "asciibetical",
  });
  assert.equal(pull.auth, "Bearer app-secret");

  assert.equal(
    (await g.request({ op: "layer", mid: byName.camera.mid, rid: "q" })).ok,
    true,
  );
  assert.deepEqual((await h.next("encodings")).active, ["q"]);
  // Audio has no layers.
  assert.equal(
    (await g.request({ op: "layer", mid: byName.mic.mid, rid: "q" })).ok,
    false,
  );

  // Nobody closes someone else's publication.
  assert.equal(
    (await g.request({ op: "unpublish", offer: "o", mids: ["1"] })).ok,
    false,
  );
  h.ws.close(1000, "leave");
  g.ws.close(1000, "leave");
});

test("a publication is announced again when it goes live", async () => {
  const { host, slug } = await hostRoom("Lena Live");
  const h = new Signal(slug, (await host.join(slug)).token);
  const hw = await h.next("welcome");
  const g = new Signal(slug, (await new Browser().join(slug, "Gus")).token);
  await g.next("welcome");
  const pub = await h.request({
    op: "publish",
    offer: "o",
    tracks: [
      { mid: "0", trackName: "mic" },
      { mid: "1", trackName: "camera", simulcast: true },
    ],
  });
  assert.equal(pub.ok, true, pub.error);
  // Announced as soon as the SFU accepts it, before its media gets there.
  const announced = await g.next("publications", (m) =>
    m.publications.some((p) => p.participantId === hw.self.id),
  );
  assert.ok(announced.publications.every((p) => !p.live));
  // Someone else can't vouch for it.
  g.send({ type: "live", mids: ["0", "1"] });
  h.send({ type: "live", mids: ["0", "1"] });
  const live = await g.next("publications", (m) =>
    m.publications.some((p) => p.live),
  );
  assert.ok(live.publications.every((p) => p.live));
  // Said again, as after a reconnect: nothing new, so nothing sent.
  h.send({ type: "live", mids: ["0", "1"] });
  h.send({ type: "ping" });
  await h.next("pong");
  await g.request({ op: "renegotiate", answer: "a" }).catch(() => {});
  assert.equal(
    g.messages.filter((m) => m.type === "publications").length,
    0,
    "no announcement for a publication already live",
  );
  h.ws.close(1000, "leave");
  g.ws.close(1000, "leave");
});

test("someone who leaves is gone before the SFU has closed their tracks", async () => {
  const { host, slug } = await hostRoom("Lena Leave");
  const h = new Signal(slug, (await host.join(slug)).token);
  await h.next("welcome");
  const g = new Signal(slug, (await new Browser().join(slug, "Gus")).token);
  const gus = (await g.next("welcome")).self.id;
  const pub = await g.request({
    op: "publish",
    offer: "o",
    tracks: [{ mid: "0", trackName: "mic" }],
  });
  assert.equal(pub.ok, true, pub.error);
  await h.next("publications", (m) => m.publications.length === 1);
  // The forced close is held: the room must not wait on it to tell the
  // others.
  let release, arrive;
  const released = new Promise((r) => (release = r));
  const closing = new Promise((r) => (arrive = r));
  stack.sfu.hooks.intercept = async (c) => {
    if (!c.path.endsWith("/tracks/close")) return;
    arrive();
    await released;
  };
  g.ws.close(1000, "leave");
  await closing;
  await h.next("roster", (m) => !m.participants.some((p) => p.id === gus));
  await h.next("publications", (m) => m.publications.length === 0);
  stack.sfu.hooks.intercept = null;
  release();
  h.ws.close(1000, "leave");
});

test("one screen share at a time: a new one takes over", async () => {
  const { host, slug } = await hostRoom();
  const h = new Signal(slug, (await host.join(slug)).token);
  await h.next("welcome");
  const g = new Signal(slug, (await new Browser().join(slug, "Gus")).token);
  const gus = (await g.next("welcome")).self.id;
  const share = {
    op: "publish",
    offer: "o",
    tracks: [{ mid: "2", trackName: "screen" }],
  };
  assert.equal((await h.request(share)).ok, true);
  stack.sfu.calls.length = 0;
  const second = await g.request(share);
  assert.equal(second.ok, true);
  assert.deepEqual(second.result.failed, []);
  // The host is told, and its share is stopped at the SFU whatever its
  // browser does.
  assert.equal((await h.next("screen-taken")).by, gus);
  assert.ok(
    stack.sfu.calls.some(
      (c) =>
        c.path.endsWith("/tracks/close") &&
        c.body.force === true &&
        c.body.tracks.some((t) => t.mid === "2"),
    ),
    "the host's share force-closed",
  );
  const late = new Signal(slug, (await new Browser().join(slug, "Late")).token);
  const { publications } = await late.next("welcome");
  assert.deepEqual(
    publications.map((p) => [p.participantId, p.trackName]),
    [[gus, "screen"]],
  );
  // It's no longer the host's to close.
  assert.equal(
    (await h.request({ op: "unpublish", offer: "o", mids: ["2"] })).ok,
    false,
  );
  for (const s of [h, g, late]) s.ws.close(1000, "leave");
});

test("twelve seats, even when two people race for the last one", async () => {
  const { host, slug } = await hostRoom();
  const signals = [new Signal(slug, (await host.join(slug)).token)];
  for (let i = 1; i < 11; i++)
    signals.push(
      new Signal(slug, (await new Browser().join(slug, `P${i}`)).token),
    );
  await Promise.all(signals.map((s) => s.next("welcome")));
  // Both tokens are issued while there are eleven, so only the room's own
  // check can keep the twelfth seat for one of them.
  const [ta, tb] = [
    await new Browser().join(slug, "A"),
    await new Browser().join(slug, "B"),
  ];
  const a = new Signal(slug, ta.token);
  const b = new Signal(slug, tb.token);
  const outcomes = await Promise.all(
    [a, b].map((s) =>
      Promise.race([
        s.next("welcome").then(() => "in"),
        s.closed.then((c) => c),
      ]),
    ),
  );
  assert.equal(
    outcomes.filter((o) => o === "in").length,
    1,
    JSON.stringify(outcomes),
  );
  assert.deepEqual(
    outcomes.find((o) => o !== "in"),
    { code: CLOSE.refused, reason: "full" },
  );
  assert.equal(
    (
      await new Browser().request(`/api/rooms/${slug}/token`, {
        method: "POST",
        body: { name: "C" },
      })
    ).body.error,
    "full",
  );
  for (const s of [...signals, a, b]) s.ws.close(1000, "leave");
});

test("two people opening an empty room at once share one call", async () => {
  // Starting a call asks the Ledger for the budget, which lets the second
  // join in before the first has finished.
  for (let round = 0; round < 5; round++) {
    const { host, slug } = await hostRoom();
    const guest = new Browser();
    const [th, tg] = [await host.join(slug), await guest.join(slug, "Gus")];
    const h = new Signal(slug, th.token);
    const g = new Signal(slug, tg.token);
    const [hw, gw] = await Promise.all([h.next("welcome"), g.next("welcome")]);
    for (const s of [h, g])
      await s.next(
        "roster",
        (m) =>
          m.participants.some((p) => p.id === hw.self.id) &&
          m.participants.some((p) => p.id === gw.self.id),
      );
    h.ws.close(1000, "leave");
    g.ws.close(1000, "leave");
  }
});

/** Hold the SFU's answers to publishes until `release`; `count` publishes
 * have reached it once `arrived` resolves. */
function holdPublishes(count) {
  let release, arrive;
  const released = new Promise((r) => (release = r));
  const arrived = new Promise((r) => (arrive = r));
  let seen = 0;
  stack.sfu.hooks.intercept = async (c) => {
    if (!c.path.endsWith("/tracks/new") || !c.body.sessionDescription) return;
    if (++seen === count) arrive();
    await released;
  };
  return {
    arrived,
    release: () => {
      stack.sfu.hooks.intercept = null;
      release();
    },
  };
}

test("two screen shares at the same moment: one stays", async () => {
  const { host, slug } = await hostRoom();
  const h = new Signal(slug, (await host.join(slug)).token);
  const hostId = (await h.next("welcome")).self.id;
  const g = new Signal(slug, (await new Browser().join(slug, "Gus")).token);
  const gusId = (await g.next("welcome")).self.id;
  const held = holdPublishes(2);
  const share = {
    op: "publish",
    offer: "o",
    tracks: [{ mid: "2", trackName: "screen" }],
  };
  const both = Promise.all([h.request(share), g.request(share)]);
  await held.arrived;
  held.release();
  const results = await both;
  // Both are published, the later taking over from the earlier.
  assert.ok(results.every((r) => r.ok && !r.result.failed.length));
  const taken = await Promise.any(
    [h, g].map((s) => s.next("screen-taken").then(() => s)),
  );
  const late = new Signal(slug, (await new Browser().join(slug, "Late")).token);
  const { publications } = await late.next("welcome");
  // The one left is the one that took over.
  assert.deepEqual(
    publications.map((p) => p.participantId),
    [taken === h ? gusId : hostId],
  );
  for (const s of [h, g, late]) s.ws.close(1000, "leave");
});

test("someone removed while publishing leaves nothing behind", async () => {
  const { host, slug } = await hostRoom();
  const h = new Signal(slug, (await host.join(slug)).token);
  await h.next("welcome");
  const g = new Signal(slug, (await new Browser().join(slug, "Gus")).token);
  const gw = await g.next("welcome");
  const held = holdPublishes(1);
  g.send({
    type: "request",
    id: 1,
    request: {
      op: "publish",
      offer: "o",
      tracks: [{ mid: "0", trackName: "mic" }],
    },
  });
  await held.arrived;
  h.send({
    type: "host",
    command: { action: "remove", participantId: gw.self.id },
  });
  assert.equal((await g.closed).code, CLOSE.removed);
  stack.sfu.calls.length = 0;
  held.release();
  // Closed at the SFU once it answered, and never announced to the room.
  const deadline = Date.now() + 5000;
  while (!stack.sfu.calls.some((c) => c.path.endsWith("/tracks/close"))) {
    assert.ok(Date.now() < deadline, "the late track is closed at the SFU");
    await new Promise((r) => setTimeout(r, 20));
  }
  const late = new Signal(slug, (await new Browser().join(slug, "Late")).token);
  assert.deepEqual((await late.next("welcome")).publications, []);
  h.ws.close(1000, "leave");
  late.ws.close(1000, "leave");
});

test("lock, mute, remove, and end", async () => {
  const { host, slug } = await hostRoom();
  const h = new Signal(slug, (await host.join(slug)).token);
  await h.next("welcome");
  const guest = new Browser();
  const g = new Signal(slug, (await guest.join(slug, "Gus")).token);
  const gw = await g.next("welcome");

  g.send({ type: "host", command: { action: "lock", locked: true } });
  assert.equal((await g.next("error")).error, "host only");

  h.send({ type: "host", command: { action: "lock", locked: true } });
  await h.next("roster", (m) => m.locked);
  assert.equal(
    (
      await new Browser().request(`/api/rooms/${slug}/token`, {
        method: "POST",
        body: { name: "Late" },
      })
    ).body.error,
    "locked",
  );

  h.send({
    type: "host",
    command: { action: "mute", participantId: gw.self.id },
  });
  await g.next("muted-by-host");

  assert.equal(
    (
      await g.request({
        op: "publish",
        offer: "o",
        tracks: [{ mid: "0", trackName: "mic" }],
      })
    ).ok,
    true,
  );
  stack.sfu.calls.length = 0;
  h.send({
    type: "host",
    command: { action: "remove", participantId: gw.self.id },
  });
  assert.equal((await g.next("end")).reason, "removed");
  assert.equal((await g.closed).code, CLOSE.removed);
  const forced = stack.sfu.calls.find((c) => c.path.endsWith("/tracks/close"));
  assert.equal(forced?.body.force, true, "removal force-closes the SFU tracks");
  await h.next("publications", (m) => m.publications.length === 0);

  // Back with the same guest cookie, after the host unlocks: still out.
  h.send({ type: "host", command: { action: "lock", locked: false } });
  await h.next("roster", (m) => !m.locked);
  const again = new Signal(slug, (await guest.join(slug, "Gus")).token);
  assert.deepEqual(await again.closed, {
    code: CLOSE.refused,
    reason: "removed",
  });

  h.send({ type: "host", command: { action: "end" } });
  assert.equal((await h.closed).code, CLOSE.ended);
  assert.equal((await host.request(`/api/rooms/${slug}`)).body.active, false);
});

test("a dropped connection resumes its seat with a fresh token", async () => {
  const { host, slug } = await hostRoom();
  const h = new Signal(slug, (await host.join(slug)).token);
  await h.next("welcome");
  const guest = new Browser();
  const g = new Signal(slug, (await guest.join(slug, "Gus")).token);
  const gw = await g.next("welcome");
  await g.request({
    op: "publish",
    offer: "o",
    tracks: [{ mid: "0", trackName: "mic" }],
  });

  g.ws.close(4000, "network");
  await h.next(
    "roster",
    (m) => m.participants.find((p) => p.id === gw.self.id)?.reconnecting,
  );

  const fresh = await guest.join(slug, "Gus", { resuming: true });
  const back = new Signal(slug, fresh.token, gw.resume);
  const bw = await back.next("welcome");
  assert.equal(bw.self.id, gw.self.id, "same participant");
  assert.ok(
    bw.publications.some((p) => p.participantId === gw.self.id),
    "publications kept",
  );
  await h.next(
    "roster",
    (m) =>
      m.participants.find((p) => p.id === gw.self.id)?.reconnecting === false,
  );

  // A resume secret is no good to anyone else.
  const thief = new Signal(
    slug,
    (await new Browser().join(slug, "Thief")).token,
    gw.resume,
  );
  assert.notEqual((await thief.next("welcome")).self.id, gw.self.id);

  // A token opens one seat: reusing it without the resume secret fails.
  const reuse = new Signal(slug, fresh.token);
  assert.deepEqual(await reuse.closed, {
    code: CLOSE.unauthorized,
    reason: "token",
  });

  back.ws.close(1000, "leave");
  await h.next(
    "roster",
    (m) => !m.participants.some((p) => p.id === gw.self.id),
  );
  thief.ws.close(1000, "leave");
  h.ws.close(1000, "leave");
});

test("chat, state and bad messages", async () => {
  const { host, slug } = await hostRoom();
  const h = new Signal(slug, (await host.join(slug)).token);
  const hw = await h.next("welcome");
  h.send({ type: "chat", text: "  hello  " });
  assert.equal((await h.next("chat")).message.text, "hello");
  h.send({ type: "state", micOn: true });
  await h.next(
    "roster",
    (m) => m.participants.find((p) => p.id === hw.self.id)?.micOn,
  );
  h.send({ type: "request", id: 9, request: { op: "teleport" } });
  assert.equal((await h.next("error")).error, "bad message");
  assert.equal((await h.next("response", (m) => m.id === 9)).ok, false);
  const late = new Signal(slug, (await new Browser().join(slug, "Late")).token);
  assert.deepEqual(
    (await late.next("welcome")).chat.map((c) => c.text),
    ["hello"],
  );
  h.ws.close(1000, "leave");
  late.ws.close(1000, "leave");
});

test("forged and wrong-room tokens are refused", async () => {
  const { host, slug } = await hostRoom();
  const other = await hostRoom();
  const { token } = await host.join(slug);
  const wrongRoom = new Signal(other.slug, token);
  assert.equal((await wrongRoom.closed).code, CLOSE.unauthorized);
  const forged = new Signal(slug, `${token.slice(0, -2)}xx`);
  assert.equal((await forged.closed).code, CLOSE.unauthorized);
});

test("thirty join tokens a minute per address", async () => {
  const { slug } = await hostRoom();
  const b = new Browser();
  // The limit counts in fixed minutes; don't let the burst straddle two.
  const intoMinute = Date.now() % 60_000;
  if (intoMinute > 50_000)
    await new Promise((r) => setTimeout(r, 60_000 - intoMinute + 100));
  const statuses = [];
  for (let i = 0; i < 31; i++)
    statuses.push(
      (
        await b.request(`/api/rooms/${slug}/token`, {
          method: "POST",
          body: { name: "N" },
        })
      ).status,
    );
  assert.deepEqual(statuses.slice(0, 30), Array(30).fill(200));
  assert.equal(statuses[30], 429);
});
