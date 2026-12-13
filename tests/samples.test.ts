import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSaved, spacingTexts, withSaved } from "../src/modules/textview/samples.ts";

const all = () => true;

test("spacing texts put the glyph between the usual control letters", () => {
  assert.deepEqual(spacingTexts({ name: "A", unicode: 0x41 }, all), ["HHAHOHAOO", "HAH OAO", "AAA"]);
  assert.deepEqual(spacingTexts({ name: "a", unicode: 0x61 }, all), ["nnanonaoo", "nan oao", "aaa"]);
  assert.equal(spacingTexts({ name: "five", unicode: 0x35 }, all)[0], "005010511");
});

test("a font without lowercase falls back to H and O, and unencoded glyphs use their name", () => {
  const caps = (c: string) => c === "H" || c === "O";
  assert.equal(spacingTexts({ name: "a", unicode: 0x61 }, caps)[0], "HHaHOHaOO");
  assert.equal(spacingTexts({ name: "a.sc", unicode: null }, caps)[1], "H/a.sc H O/a.sc O");
  assert.deepEqual(spacingTexts({ name: "x", unicode: 0x78 }, () => false), ["xxx"]);
});

test("saved texts are cleaned, deduplicated and capped", () => {
  assert.deepEqual(parseSaved('["one", "", 3, "two"]'), ["one", "two"]);
  assert.deepEqual(parseSaved("not json"), []);
  assert.deepEqual(withSaved(["one"], " two "), ["two", "one"]);
  assert.deepEqual(withSaved(["one"], "one"), ["one"]);
  assert.equal(withSaved(Array.from({ length: 30 }, (_, i) => `t${i}`), "new").length, 30);
});
