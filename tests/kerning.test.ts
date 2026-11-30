import { test } from "node:test";
import assert from "node:assert/strict";
import { editTarget, groupLabel, kernLookup, kerningTable } from "../src/core/api.ts";
import { kernChange } from "../src/modules/textview/edits.ts";
import { layout, lineWidth, tokenize } from "../src/modules/textview/layout.ts";

const groups = new Map<string, readonly string[]>([
  ["public.kern1.T", ["T", "Tcaron"]],
  ["public.kern2.o", ["o", "oacute"]],
  ["public.kern2.a", ["a"]],
]);

const table = kerningTable(
  [
    { first: "public.kern1.T", second: "public.kern2.o", value: -80 },
    { first: "Tcaron", second: "public.kern2.o", value: -40 },
    { first: "T", second: "oacute", value: -60 },
    { first: "V", second: "A", value: -50 },
  ],
  groups,
);

test("lookup follows the UFO order: glyph pair, then glyph and group, then group pairs", () => {
  assert.deepEqual(kernLookup(table, "T", "o"), { value: -80, first: "public.kern1.T", second: "public.kern2.o" });
  assert.deepEqual(kernLookup(table, "T", "oacute"), { value: -60, first: "T", second: "oacute" });
  assert.deepEqual(kernLookup(table, "Tcaron", "oacute"), { value: -40, first: "Tcaron", second: "public.kern2.o" });
  assert.deepEqual(kernLookup(table, "V", "A"), { value: -50, first: "V", second: "A" });
  assert.equal(kernLookup(table, "A", "V"), null);
});

test("edits land on the pair that applies, on the groups for new pairs, or on the glyphs as an exception", () => {
  assert.deepEqual(editTarget(table, "T", "o"), { first: "public.kern1.T", second: "public.kern2.o" });
  assert.deepEqual(editTarget(table, "T", "a"), { first: "public.kern1.T", second: "public.kern2.a" });
  assert.deepEqual(editTarget(table, "T", "o", true), { first: "T", second: "o" });
  assert.deepEqual(editTarget(table, "H", "H"), { first: "H", second: "H" });
  assert.equal(groupLabel("public.kern1.T"), "@T");
  assert.equal(groupLabel("public.kern2.o"), "@o");
  assert.equal(groupLabel("T"), "T");
  assert.equal(groupLabel("public.kern1.@MMK_L_A"), "@MMK_L_A");
});

test("kerning steps start from the value that applies and remove pairs that return to nothing", () => {
  assert.deepEqual(kernChange(table, "T", "o", -10, false), { first: "public.kern1.T", second: "public.kern2.o", value: -90 });
  assert.deepEqual(kernChange(table, "T", "o", 5, true), { first: "T", second: "o", value: -75 });
  assert.deepEqual(kernChange(table, "V", "A", 50, false), { first: "V", second: "A", value: null });
  assert.deepEqual(kernChange(table, "T", "oacute", 60, false), { first: "T", second: "oacute", value: 0 }, "a zero exception keeps the group value from showing through");
  assert.deepEqual(kernChange(table, "H", "H", -3, false), { first: "H", second: "H", value: -3 });
});

const cmap = new Map([..."HOT o"].map((c) => [c.codePointAt(0)!, c === " " ? "space" : c]));
const known = new Set(["H", "O", "T", "o", "space", "T.alt", "f_i"]);

test("text turns into glyph names, with /name for unencoded glyphs and // for a slash", () => {
  const names = (s: string) => tokenize(s, cmap, (n) => known.has(n)).map((t) => (t.kind === "glyph" ? t.name : t.kind === "missing" ? `?${t.label}` : "\\n"));
  assert.deepEqual(names("HO"), ["H", "O"]);
  assert.deepEqual(names("/T.alt/f_i O"), ["T.alt", "f_i", "O"]);
  assert.deepEqual(names("/T.alt O"), ["T.alt", "O"]);
  assert.deepEqual(names("/nope"), ["?/nope"]);
  assert.deepEqual(names("H\nX"), ["H", "\\n", "?X"]);
  assert.deepEqual(names("H//O"), ["H", "?/", "O"]);
});

test("layout adds kerning between glyphs and wraps at spaces", () => {
  const tokens = tokenize("HOT HOT", cmap, (n) => known.has(n));
  const opts = {
    advance: (n: string) => (n === "space" ? 200 : 600),
    kern: (l: string, r: string) => (l === "O" && r === "T" ? -50 : 0),
    missingWidth: 500,
    maxWidth: 10000,
    isSpace: (n: string) => n === "space",
  };
  const [one] = layout(tokens, opts);
  assert.deepEqual(one.map((p) => [p.name, p.x, p.kern]), [["H", 0, 0], ["O", 600, 0], ["T", 1150, -50], ["space", 1750, 0], ["H", 1950, 0], ["O", 2550, 0], ["T", 3100, -50]]);
  assert.equal(lineWidth(one), 3700);
  const wrapped = layout(tokens, { ...opts, maxWidth: 2500 });
  assert.deepEqual(wrapped.map((l) => l.map((p) => p.name)), [["H", "O", "T", "space"], ["H", "O", "T"]]);
  assert.deepEqual(wrapped[1].map((p) => p.x), [0, 600, 1150]);
  assert.deepEqual(wrapped[1].map((p) => p.index), [4, 5, 6]);
  const hard = layout(tokenize("HOHO", cmap, (n) => known.has(n)), { ...opts, maxWidth: 1300 });
  assert.deepEqual(hard.map((l) => l.length), [2, 2]);
});
