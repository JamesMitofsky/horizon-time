import assert from "node:assert/strict";
import { test } from "node:test";
import { isSlug, newSlug } from "../src/shared/ids.ts";
import { sign, verify, type JoinClaims } from "../src/worker/tokens.ts";

const JOIN: JoinClaims = {
  room: "r",
  pid: "p",
  idn: "guest:g",
  name: "Guest",
  role: "guest",
};

test("a token verifies for its own use and secret only", async () => {
  const t = await sign("s3cret", "join", JOIN, 60);
  assert.equal((await verify("s3cret", "join", t))?.room, "r");
  assert.equal(await verify("s3cret", "session", t), null);
  assert.equal(await verify("other", "join", t), null);
});

test("expired, tampered and malformed tokens are refused", async () => {
  const now = Date.now();
  const t = await sign("k", "join", JOIN, 60, now);
  assert.equal(await verify("k", "join", t, now + 61_000), null);
  const [h, p, s] = t.split(".");
  const forged = Buffer.from(
    JSON.stringify({ room: "other", use: "join", iat: 0, exp: 9e9 }),
  ).toString("base64url");
  assert.equal(await verify("k", "join", `${h}.${forged}.${s}`), null);
  const none = Buffer.from(
    JSON.stringify({ alg: "none", typ: "JWT" }),
  ).toString("base64url");
  assert.equal(await verify("k", "join", `${none}.${p}.`), null);
  for (const junk of ["", "a.b", "a.b.c", null, undefined])
    assert.equal(await verify("k", "join", junk), null);
});

test("slugs carry 128 random bits", () => {
  const slugs = new Set(Array.from({ length: 1000 }, newSlug));
  assert.equal(slugs.size, 1000);
  for (const s of slugs) assert.ok(isSlug(s), s);
  assert.equal(isSlug("short"), false);
});

test("a signed token whose claims aren't its use's is refused", async () => {
  // As a token signed by a build that wrote fewer claims would be: the MAC
  // checks, the shape doesn't.
  const { pid: _, ...stale } = JOIN;
  const t = await sign("k", "join", stale as JoinClaims, 60);
  assert.equal(await verify("k", "join", t), null);
  const good = await verify("k", "join", await sign("k", "join", JOIN, 60));
  assert.deepEqual(good && { room: good.room, pid: good.pid, use: good.use }, {
    room: "r",
    pid: "p",
    use: "join",
  });
});
