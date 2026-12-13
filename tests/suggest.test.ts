import { test } from "node:test";
import assert from "node:assert/strict";
import { matchSuggestions } from "../src/ui/match.ts";

test("suggestions list names that start with the text first, then names that contain it", () => {
  const all = ["public.kern1.O", "public.kern1.H", "public.kern1.OE", "MMK_L_O", "o_round"];
  assert.deepEqual(matchSuggestions(all, "public.kern1.O"), ["public.kern1.OE"]);
  assert.deepEqual(matchSuggestions(all, "o"), ["o_round", "public.kern1.O", "public.kern1.OE", "MMK_L_O"]);
  assert.deepEqual(matchSuggestions(all, ""), all);
  assert.equal(matchSuggestions(all, "", 2).length, 2);
});
