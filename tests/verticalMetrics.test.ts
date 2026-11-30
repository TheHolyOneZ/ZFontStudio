import { test } from "node:test";
import assert from "node:assert/strict";
import { suggestVertical, verticalProblems } from "../src/core/verticalMetrics.ts";

test("suggested vertical metrics agree with each other, hold every letter and never clip", () => {
  const m = suggestVertical(1000, 750, -250, { yMin: -310, yMax: 1020 }, { yMin: -240, yMax: 740 });
  assert.deepEqual([m.openTypeOS2TypoAscender, m.openTypeOS2TypoDescender, m.openTypeOS2TypoLineGap], [850, -350, 0]);
  assert.deepEqual([m.openTypeHheaAscender, m.openTypeHheaDescender, m.openTypeHheaLineGap], [850, -350, 0]);
  assert.deepEqual([m.openTypeOS2WinAscent, m.openTypeOS2WinDescent], [1020, 350]);
  assert.deepEqual(verticalProblems(m, true, { yMin: -310, yMax: 1020 }), []);
  const tall = suggestVertical(1000, 750, -250, { yMin: -300, yMax: 1200 }, { yMin: -300, yMax: 1100 });
  assert.deepEqual([tall.openTypeOS2TypoAscender, tall.openTypeOS2TypoDescender, tall.openTypeOS2WinAscent], [1100, -300, 1200]);
});

test("clipping, disagreement and a missing flag are reported", () => {
  const bad = { openTypeOS2TypoAscender: 800, openTypeOS2TypoDescender: -200, openTypeOS2TypoLineGap: 0, openTypeHheaAscender: 900, openTypeHheaDescender: -200, openTypeHheaLineGap: 0, openTypeOS2WinAscent: 900, openTypeOS2WinDescent: 200 };
  assert.deepEqual(verticalProblems(bad, false, { yMin: -201, yMax: 901 }), ["clipTop", "clipBottom", "lineMismatch", "typoFlag"]);
  const unset = { openTypeOS2TypoAscender: null, openTypeOS2TypoDescender: null, openTypeOS2TypoLineGap: null, openTypeHheaAscender: null, openTypeHheaDescender: null, openTypeHheaLineGap: null, openTypeOS2WinAscent: null, openTypeOS2WinDescent: null };
  assert.deepEqual(verticalProblems(unset, false, { yMin: -2000, yMax: 2000 }), []);
});
