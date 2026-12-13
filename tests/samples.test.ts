import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLocal, parseSaved, proofTexts, spacingTexts, withSaved } from "../src/modules/textview/samples.ts";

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

test("proof texts are generated from the font's own charset", () => {
  const latin = new Set<number>();
  for (const s of "the quick brown fox 0123. ABCXYZ") for (const c of s) latin.add(c.codePointAt(0)!);
  const texts = proofTexts(latin);
  assert.ok(texts[0].length > 0);
  for (const w of texts[0].split(" ")) assert.ok([...w].every((c) => latin.has(c.codePointAt(0)!)));
  assert.ok(texts.includes("ABCXYZ"));
  assert.ok(texts.includes("0123"));
  assert.ok(texts.includes("."));
  assert.ok(!texts.some((t) => t.includes("/")), "a bare slash would hijack the /glyphname syntax");
  assert.deepEqual(proofTexts(new Set<number>()), []);
});

test("the classic proof lines show up in fonts that can set them", () => {
  const full = new Set(Array.from({ length: 95 }, (_, i) => 32 + i));
  const texts = proofTexts(full);
  for (const line of ["HAMBURGEFONSTIV", "The quick brown fox jumps over the lazy dog", "AV AT AY LT LY To Tr Ty Va Vo We Yo"]) assert.ok(texts.includes(line), line);
  assert.ok(!texts.some((line) => line.startsWith("the be")));
  assert.ok(!texts.some((line) => line.includes("«")));
  full.delete(0x78);
  const partial = proofTexts(full);
  assert.ok(!partial.some((line) => line.startsWith("The quick")));
  assert.ok(partial.some((line) => line.startsWith("the be")));
});

test("proof texts cap and sort the accented-letter run", () => {
  const set = new Set<number>([0x61, 0xC0, 0xC1, 0xC2, 0x41]);
  const texts = proofTexts(set);
  assert.ok(texts.includes("ÀÁÂ"));
  assert.ok(texts.includes("A"));
  const many = new Set<number>([...Array.from({ length: 60 }, (_, i) => 0x00C0 + i)]);
  const run = proofTexts(many).find((t) => t.startsWith("À"))!;
  assert.equal([...run].length, 32);
});

test("per-font sample lists are parsed from a path map", () => {
  assert.deepEqual(parseLocal('{"a.ufo":["one"],"b.ufo":["two","", 3]}'), { "a.ufo": ["one"], "b.ufo": ["two"] });
  assert.deepEqual(parseLocal("not json"), {});
  assert.deepEqual(parseLocal("[1,2]"), {});
  assert.deepEqual(parseLocal('{"a.ufo":[1,null]}'), { "a.ufo": [] });
});
