import { test } from "node:test";
import assert from "node:assert/strict";
import { matches, parseRecent, remember } from "../src/modules/palette/rank.ts";

test("matched letters are found for whole words and for scattered letters", () => {
  assert.deepEqual(matches("Export static TTFs", "stat"), [7, 8, 9, 10]);
  assert.deepEqual(matches("Remove overlap", "rmo"), [0, 2, 3]);
  assert.deepEqual(matches("Remove overlap", "xyz"), []);
  assert.deepEqual(matches("Anything", ""), []);
});

test("recent commands keep the newest first without repeats", () => {
  assert.deepEqual(remember(["a", "b", "c"], "b"), ["b", "a", "c"]);
  assert.deepEqual(remember(["a", "b", "c", "d", "e"], "f"), ["f", "a", "b", "c", "d"]);
  assert.deepEqual(parseRecent('["x", 1]'), ["x"]);
  assert.deepEqual(parseRecent("{"), []);
});
