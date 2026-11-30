import { test } from "node:test";
import assert from "node:assert/strict";
import { charset, glyphNameFor, marksFor, newFontPlan } from "../src/core/charsets.ts";
import { validGlyphName } from "../src/core/audit.ts";

test("glyph names follow the Adobe Glyph List for Latin", () => {
  const cases: [string, string][] = [["A", "A"], ["á", "aacute"], ["Ž", "Zcaron"], ["ő", "ohungarumlaut"], ["Ș", "Scommaaccent"], ["ı", "dotlessi"], ["ß", "germandbls"], ["€", "Euro"], ["0", "zero"], ["-", "hyphen"], ["“", "quotedblleft"], ["Ģ", "Gcommaaccent"], ["İ", "Idotaccent"], ["́", "acutecomb"]];
  for (const [ch, name] of cases) assert.equal(glyphNameFor(ch.codePointAt(0)!), name, ch);
  assert.equal(glyphNameFor(0x0416), "uni0416");
  assert.equal(glyphNameFor(0x1f600), "u1F600");
});

test("character sets grow from basic Latin to most European languages, with valid unique names", () => {
  const basic = charset("basic");
  const western = charset("western");
  const european = charset("european");
  assert.equal(basic.length, 95);
  assert.ok(western.length > basic.length && european.length > western.length);
  for (const id of ["basic", "western", "european"] as const) {
    const names = charset(id).map(glyphNameFor);
    assert.equal(new Set(names).size, names.length, id);
    assert.ok(names.every(validGlyphName), id);
  }
});

test("a new font plan draws base letters and marks, and leaves accented letters to be built", () => {
  const plan = newFontPlan({ family: "  My Hand ", style: "", charset: "western", unitsPerEm: 1000 });
  assert.equal(plan.family, "My Hand");
  assert.equal(plan.style, "Regular");
  const names = plan.glyphs.map((g) => g.name);
  assert.equal(names[0], ".notdef");
  for (const n of ["A", "a", "space", "uni00A0", "acutecomb", "dieresiscomb", "Euro", "germandbls"]) assert.ok(names.includes(n), n);
  assert.ok(!names.includes("aacute"));
  assert.ok(plan.composed.includes(0xe1));
  assert.equal(plan.glyphs.find((g) => g.name === "acutecomb")?.width, 0);
  assert.deepEqual([plan.ascender, plan.descender, plan.xHeight, plan.capHeight], [750, -250, 500, 700]);
  assert.deepEqual(marksFor([0xe1, 0xe7]), [0x301, 0x327]);
});
