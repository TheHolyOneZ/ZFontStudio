import { test } from "node:test";
import assert from "node:assert/strict";
import type { GlyphRecord } from "../src/core/document/model.ts";
import { categoryOf, runScript, type ScriptInput } from "../src/core/scripting.ts";

function box(name: string, unicode: number | null, x0: number, x1: number, width: number): GlyphRecord {
  return {
    kind: "glyph",
    name,
    width,
    height: 0,
    unicodes: unicode === null ? [] : [unicode],
    contours: [{ points: [[x0, 0], [x1, 0], [x1, 500], [x0, 500]].map(([x, y]) => ({ x, y, type: "line" as const, smooth: false })) }],
    components: [],
    anchors: [],
    guidelines: [],
    lib: {},
  };
}

function input(): ScriptInput {
  const glyphs = [box("a", 0x61, 50, 450, 500), box("b", 0x62, 60, 440, 500), box("A", 0x41, 20, 580, 600), { ...box("acutecomb", 0x301, -100, 100, 0), anchors: [{ name: "_top", x: 0, y: 500 }] }];
  return {
    masters: [
      { id: "m1", name: "Light", info: { familyName: { t: "string", v: "Test" }, unitsPerEm: { t: "integer", v: 1000 } }, glyphs, order: ["A", "a", "b", "acutecomb"], kerning: [["A", "a", -20]], groups: [["public.kern1.A", ["A"]]] },
      { id: "m2", name: "Bold", info: { familyName: { t: "string", v: "Test" } }, glyphs: glyphs.map((g) => ({ ...g, width: g.width + 50 })), order: [], kerning: [], groups: [] },
    ],
    current: "m1",
    selection: ["b"],
    glyph: "a",
  };
}

test("adding 10 units to the right side bearing of every lowercase glyph changes only those glyphs", () => {
  const out = runScript(`for (const g of font.glyphs) if (g.isLowercase) g.rightMargin += 10;`, input());
  assert.equal(out.ok, true);
  assert.deepEqual(out.glyphs.map((c) => [c.source, c.name, c.record?.width]), [["m1", "a", 510], ["m1", "b", 510]]);
});

test("reading without writing changes nothing, and print shows values", () => {
  const out = runScript(`for (const g of font.glyphs) print(g.name, g.contours.length, g.leftMargin); print(font.info.familyName, masters.length, selection[0], glyph.name)`, input());
  assert.equal(out.ok, true);
  assert.deepEqual(out.glyphs, []);
  assert.deepEqual(out.output, ["A 1 20", "a 1 50", "b 1 60", "acutecomb 1 -100", "Test 2 <glyph b> a"]);
});

test("glyphs can be built, moved, scaled and removed, in every master at once", () => {
  const code = `
for (const m of masters) {
  const g = m.newGlyph("aacute", { unicode: 0xe1 });
  g.width = m.glyph("a").width;
  g.addComponent("a");
  g.addComponent("acutecomb", 250, 0);
  m.glyph("b").scale(0.5, 0.5, [250, 0]);
  m.removeGlyph("A");
}
run("composites.rebuild");`;
  const out = runScript(code, input());
  assert.equal(out.ok, true, out.error?.message);
  const aacute = out.glyphs.find((c) => c.source === "m2" && c.name === "aacute")!.record!;
  assert.equal(aacute.width, 550);
  assert.deepEqual(aacute.components.map((c) => [c.base, c.transform[4]]), [["a", 0], ["acutecomb", 250]]);
  const b = out.glyphs.find((c) => c.source === "m1" && c.name === "b")!.record!;
  assert.deepEqual(b.contours[0].points.map((p) => p.x), [155, 345, 345, 155]);
  assert.ok(out.glyphs.some((c) => c.name === "A" && c.record === null && c.source === "m2"));
  assert.deepEqual(out.added.map((a) => `${a.source}/${a.name}`), ["m1/aacute", "m2/aacute"]);
  assert.deepEqual(out.commands, ["composites.rebuild"]);
});

test("font info, kerning and groups changes are reported as edits", () => {
  const out = runScript(`font.info.styleName = "Light"; font.info.unitsPerEm = 2048; font.kerning.set("A", "b", -35.4); font.kerning.remove("A", "a"); font.groups.set("public.kern2.a", ["a", "aacute"]);`, input());
  assert.equal(out.ok, true);
  assert.deepEqual(out.info, [
    { source: "m1", key: "unitsPerEm", value: { t: "integer", v: 2048 } },
    { source: "m1", key: "styleName", value: { t: "string", v: "Light" } },
  ]);
  assert.deepEqual(out.kerning, [
    { source: "m1", first: "A", second: "b", value: -35 },
    { source: "m1", first: "A", second: "a", value: null },
  ]);
  assert.deepEqual(out.groups, [{ source: "m1", name: "public.kern2.a", members: ["a", "aacute"] }]);
});

test("errors stop the script, report the line and change nothing", () => {
  const out = runScript(`font.glyph("a").width = 900;\nconst x = 1;\nnothere();`, input());
  assert.equal(out.ok, false);
  assert.equal(out.error?.line, 3);
  assert.match(out.error!.message, /nothere/);
  assert.deepEqual(out.glyphs, []);
  const bad = runScript(`font.newGlyph("a b")`, input());
  assert.equal(bad.ok, false);
  assert.match(bad.error!.message, /not a usable glyph name/);
});

test("coordinates stay clean integers unless a script asks for fractions", () => {
  const out = runScript(`const g = font.glyph("a"); g.scale(1 / 3); g.scale(3); g.move(0.25, 0);`, input());
  const pts = out.glyphs[0].record!.contours[0].points;
  assert.deepEqual(pts.map((p) => p.x), [50.25, 450.25, 450.25, 50.25]);
  assert.deepEqual(pts.map((p) => p.y), [0, 0, 500, 500]);
});

test("categories come from Unicode", () => {
  assert.deepEqual([0x41, 0x61, 0x31, 0x301, 0x20, 0x2c, 0x2b, null].map(categoryOf), ["uppercase", "lowercase", "figure", "mark", "space", "punctuation", "symbol", "unencoded"]);
});
