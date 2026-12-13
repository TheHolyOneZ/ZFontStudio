import { test } from "node:test";
import assert from "node:assert/strict";
import { addRecent, ago, folderOf, parseRecent } from "../src/modules/project/recent.ts";

test("recent projects keep the newest first, without repeats, up to a limit", () => {
  const a = { path: "/f/A.ufo", name: "A", at: 1 };
  const b = { path: "/f/B.designspace", name: "B", at: 2 };
  assert.deepEqual(addRecent([a, b], { ...b, at: 3 }), [{ ...b, at: 3 }, a]);
  assert.equal(addRecent(Array.from({ length: 8 }, (_, i) => ({ path: `/p${i}`, name: "x", at: i })), a).length, 8);
  assert.deepEqual(parseRecent('[{"path":"/x","name":"X","at":5},{"path":3}]'), [{ path: "/x", name: "X", at: 5 }]);
  assert.deepEqual(parseRecent("nope"), []);
});

test("folders and ages read naturally on every system", () => {
  assert.equal(folderOf("/home/me/Fonts/A.ufo"), "/home/me/Fonts");
  assert.equal(folderOf("C:\\Users\\me\\A.ufo"), "C:\\Users\\me");
  assert.deepEqual(ago(0, 30_000), { unit: "now", count: 0 });
  assert.deepEqual(ago(0, 5 * 60_000), { unit: "minute", count: 5 });
  assert.deepEqual(ago(0, 3 * 3_600_000), { unit: "hour", count: 3 });
  assert.deepEqual(ago(0, 2 * 86_400_000), { unit: "day", count: 2 });
});
