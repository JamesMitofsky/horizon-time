import assert from "node:assert/strict";
import { test } from "node:test";
import { mayHost } from "../src/shared/hosts.ts";

test("only listed accounts start calls, and nobody without a list", () => {
  const listed = "user:github:12, user:google:34";
  assert.ok(mayHost(listed, "user:github:12"));
  assert.ok(mayHost(listed, "user:google:34"));
  assert.ok(!mayHost(listed, "user:github:1"));
  assert.ok(!mayHost(listed, "user:github:123"));
  for (const none of [undefined, "", " , "])
    assert.ok(!mayHost(none, "user:github:12"));
  assert.ok(mayHost(undefined, "user:dev:Ann"));
});
