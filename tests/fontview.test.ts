import { bestMatch } from "../src/core/api.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createStudio, glyphBounds, sidebearings, withLeftSidebearing, withRightSidebearing, type GlyphRecord } from "../src/core/api.ts";
import type { ProjectSnapshot } from "../src/core/document/snapshot.ts";
import { categoryOf, gridMove, passes, rangeSelect, rowCategory, type FilterContext } from "../src/modules/fontview/filters.ts";
import { distinctLabels, hexColor } from "../src/ui/markColors.ts";
import { formatUnicodes, parseUnicodes, withLib, withNote } from "../src/modules/glyphinfo/edits.ts";
import { glyph } from "./fixtures.ts";

const t = (key: string) => key;

const round: GlyphRecord = {
  ...glyph("o", 600),
  contours: [
    {
      points: [
        { x: 300, y: 0, type: "curve", smooth: true },
        { x: 500, y: 0, type: "offcurve", smooth: false },
        { x: 500, y: 400, type: "offcurve", smooth: false },
        { x: 300, y: 400, type: "curve", smooth: true },
        { x: 100, y: 400, type: "offcurve", smooth: false },
        { x: 100, y: 0, type: "offcurve", smooth: false },
      ],
    },
  ],
};

test("bounds follow the curve extremes, not the handles", () => {
  const box = glyphBounds(round, () => undefined)!;
  assert.equal(box.xMin, 150);
  assert.equal(box.xMax, 450);
  assert.equal(box.yMin, 0);
  assert.equal(box.yMax, 400);
  assert.deepEqual(sidebearings(round, box), { left: 150, right: 150 });
});

test("bounds include components with their transforms", () => {
  const acute: GlyphRecord = { ...glyph("acutecomb", 0, -50) };
  const composite: GlyphRecord = { ...glyph("x", 500), contours: [], components: [{ base: "acutecomb", transform: [1, 0, 0, 1, 200, 600] }] };
  const box = glyphBounds(composite, (n) => (n === "acutecomb" ? acute : undefined))!;
  assert.deepEqual(box, { xMin: 150, yMin: 600, xMax: 250, yMax: 700 });
});

test("changing a side bearing moves the outline or the advance, never both", () => {
  const box = glyphBounds(round, () => undefined);
  const wider = withLeftSidebearing(round, box, 170);
  assert.equal(wider.width, 620);
  assert.equal(wider.contours[0].points[0].x, 320);
  assert.deepEqual(sidebearings(wider, glyphBounds(wider, () => undefined)), { left: 170, right: 150 });
  const tighter = withRightSidebearing(round, box, 100);
  assert.equal(tighter.width, 550);
  assert.equal(tighter.contours, round.contours);
  assert.equal(withLeftSidebearing(round, null, 10), round, "an empty glyph has no side bearings to change");
});

test("glyphs are sorted into categories by their character, or by the glyph they are a variant of", () => {
  assert.equal(categoryOf(0x41), "upper");
  assert.equal(categoryOf(0x61), "lower");
  assert.equal(categoryOf(0x5d0), "letter");
  assert.equal(categoryOf(0x37), "figure");
  assert.equal(categoryOf(0x301), "mark");
  assert.equal(categoryOf(0x2c), "punctuation");
  assert.equal(categoryOf(0x20ac), "symbol");
  assert.equal(categoryOf(0x20), "space");
  const unicodes = new Map([["a", 0x61], ["f", 0x66], ["one", 0x31]]);
  const lookup = (n: string) => unicodes.get(n) ?? null;
  assert.equal(rowCategory({ name: "a.sc", unicode: null }, lookup), "lower");
  assert.equal(rowCategory({ name: "one.osf", unicode: null }, lookup), "figure");
  assert.equal(rowCategory({ name: "f_f_i", unicode: null }, lookup), "lower");
  assert.equal(rowCategory({ name: ".notdef", unicode: null }, lookup), "other");
});

test("filters for unencoded, unsaved and colour-marked glyphs", () => {
  const red = { ...glyph("A"), lib: { "public.markColor": { t: "string" as const, v: "1,0,0,1" } } };
  const ctx: FilterContext = { glyph: (n) => (n === "A" ? red : undefined), unicodeOf: () => null, unsaved: (n) => n === "B", interpolates: (n) => n !== "C" };
  assert.ok(passes("unencoded", { name: "A.alt", unicode: null }, ctx));
  assert.equal(passes("unencoded", { name: "A", unicode: 0x41 }, ctx), false);
  assert.ok(passes("unsaved", { name: "B", unicode: 0x42 }, ctx));
  assert.ok(passes("color:1,0,0,1", { name: "A", unicode: 0x41 }, ctx));
  assert.equal(passes("color:1,0,0,1", { name: "B", unicode: 0x42 }, ctx), false);
  assert.ok(passes("interpolation", { name: "C", unicode: 0x43 }, ctx));
  assert.equal(passes("interpolation", { name: "B", unicode: 0x42 }, ctx), false);
});

test("arrow keys move through the grid by cells and rows and stop at the edges", () => {
  assert.equal(gridMove(-1, 20, 5, "ArrowRight", 2), 0);
  assert.equal(gridMove(3, 20, 5, "ArrowRight", 2), 4);
  assert.equal(gridMove(3, 20, 5, "ArrowDown", 2), 8);
  assert.equal(gridMove(18, 20, 5, "ArrowDown", 2), 19);
  assert.equal(gridMove(2, 20, 5, "ArrowUp", 2), 0);
  assert.equal(gridMove(0, 20, 5, "ArrowLeft", 2), 0);
  assert.equal(gridMove(0, 20, 5, "PageDown", 2), 10);
  assert.equal(gridMove(7, 20, 5, "End", 2), 19);
  assert.equal(gridMove(7, 20, 5, "x", 2), null);
  assert.equal(gridMove(0, 0, 5, "ArrowRight", 2), null);
  assert.deepEqual(rangeSelect(["a", "b", "c", "d"], "c", "a"), ["a", "b", "c"]);
  assert.deepEqual(rangeSelect(["a", "b", "c"], null, "b"), ["b"]);
});

test("unicode values are read in the usual spellings and rejected when invalid", () => {
  assert.deepEqual(parseUnicodes("0041 u+00c1, uni00C4 0x41"), { ok: true, values: [0x41, 0xc1, 0xc4] });
  assert.deepEqual(parseUnicodes(""), { ok: true, values: [] });
  assert.deepEqual(parseUnicodes("12G4"), { ok: false, bad: "12G4" });
  assert.deepEqual(parseUnicodes("D800"), { ok: false, bad: "D800" });
  assert.deepEqual(parseUnicodes("110000"), { ok: false, bad: "110000" });
  assert.equal(formatUnicodes([0x41, 0x1f600]), "0041 1F600");
});

test("lib keys and notes are set, kept or removed without touching anything else", () => {
  const g = { ...glyph("A"), lib: { "com.other": { t: "integer" as const, v: 1 } } };
  const marked = withLib(g, "public.markColor", "1,0,0,1");
  assert.deepEqual(marked.lib["com.other"], { t: "integer", v: 1 });
  assert.equal(withLib(marked, "public.markColor", "1,0,0,1"), marked);
  assert.equal("public.markColor" in withLib(marked, "public.markColor", null).lib, false);
  assert.equal(withLib(g, "public.markColor", null), g);
  const noted = withNote(g, "check the bowl");
  assert.equal(noted.note, "check the bowl");
  assert.equal("note" in withNote(noted, "  "), false);
  assert.equal(withNote(noted, "check the bowl"), noted);
});

const snapshot: ProjectSnapshot = {
  name: "Fixture",
  path: "/fonts/Fixture.designspace",
  format: "designspace",
  warnings: [],
  sources: ["Light", "Bold"].map((name) => ({
    id: `${name}.ufo`,
    name,
    path: `/fonts/${name}.ufo`,
    location: {},
    info: {},
    lib: {},
    features: "",
    groups: {},
    kerning: [],
    layers: [
      {
        name: "public.default",
        isDefault: true,
        lib: {},
        glyphs: [
          (({ kind: _k, ...g }) => g)(glyph("acutecomb", 0, -50)),
          (({ kind: _k, ...g }) => ({ ...g, contours: [], components: [{ base: "acutecomb", transform: [1, 0, 0, 1, 200, 600] as const }] }))(glyph("aacute", 500)),
        ],
      },
    ],
  })),
};

test("bounds are cached but follow edits to a component's base glyph", async () => {
  const studio = createStudio({ platform: "linux", t, projectBackend: { pick: async () => null, load: async () => snapshot } });
  await studio.api.project.openPath("/fonts/Fixture.designspace");
  const { api } = studio;
  assert.equal(api.master.get(), "Light.ufo");
  const before = api.glyphs.bounds("Light.ufo", "public.default", "aacute");
  assert.equal(api.glyphs.bounds("Light.ufo", "public.default", "aacute"), before);
  const key = api.keys.glyph("Light.ufo", "public.default", "acutecomb");
  api.transact({ key: "move" }, (tx) => {
    const g = tx.get<GlyphRecord>(key)!;
    tx.set(key, { ...g, contours: g.contours.map((c) => ({ ...c, points: c.points.map((p) => ({ ...p, y: p.y + 10 })) })) });
  });
  assert.equal(api.glyphs.bounds("Light.ufo", "public.default", "aacute")!.yMax, before!.yMax + 10);
});

test("opening a glyph from another master follows it, and focus always sits inside the selection", async () => {
  const studio = createStudio({ platform: "linux", t, projectBackend: { pick: async () => null, load: async () => snapshot } });
  await studio.api.project.openPath("/fonts/Fixture.designspace");
  const { api } = studio;
  api.glyphSelection.set(["acutecomb", "aacute"]);
  api.glyph.set({ source: "Light.ufo", layer: "public.default", glyph: "aacute" });
  assert.deepEqual(api.glyphSelection.get(), ["acutecomb", "aacute"]);
  api.glyph.set({ source: "Bold.ufo", layer: "public.default", glyph: "acutecomb" });
  assert.equal(api.master.get(), "Bold.ufo");
  api.glyph.set({ source: "Bold.ufo", layer: "public.default", glyph: "aacute" });
  assert.deepEqual(api.glyphSelection.get(), ["acutecomb", "aacute"]);
  api.glyphSelection.set(["acutecomb"]);
  api.glyph.set({ source: "Bold.ufo", layer: "public.default", glyph: "aacute" });
  assert.deepEqual(api.glyphSelection.get(), ["aacute"]);
});

test("colour marks from other editors get the nearest colour name", async () => {
  const { nearestMarkColor } = await import("../src/ui/markColors.ts");
  assert.equal(nearestMarkColor([1, 0, 0, 1]), "red");
  assert.equal(nearestMarkColor([0.04, 0.87, 0.31, 1]), "green");
  assert.equal(nearestMarkColor([0, 0.8, 0.8, 1]), "teal");
  assert.equal(nearestMarkColor([0.5, 0.5, 0.52, 1]), "gray");
  assert.equal(nearestMarkColor([1, 0.85, 0, 1]), "yellow");
  assert.equal(nearestMarkColor([0.6, 0.2, 1, 1]), "purple");
});

test("colours that share a name are told apart by their hex value", () => {
  assert.equal(hexColor([0, 1, 0.8, 0.2]), "#00FFCC");
  assert.equal(hexColor([0.5, 0.5, 0.5, 0.5]), "#808080");
  assert.deepEqual(
    distinctLabels([
      { label: "Teal", detail: "#00FFCC" },
      { label: "Green", detail: "#00FF66" },
      { label: "Teal", detail: "#00FFFF" },
    ]),
    ["Teal #00FFCC", "Green", "Teal #00FFFF"],
  );
});

test("Enter in a search opens the glyph that fits best", () => {
  const rows = [
    { name: ".notdef", unicode: null },
    { name: "Odieresis", unicode: 0xd6 },
    { name: "o", unicode: 0x6f },
    { name: "O", unicode: 0x4f },
    { name: "O.alt", unicode: null },
  ];
  assert.equal(bestMatch(rows, "O")?.name, "O");
  assert.equal(bestMatch(rows, "o")?.name, "o");
  assert.equal(bestMatch(rows, "O.al")?.name, "O.alt");
  assert.equal(bestMatch(rows, "dier")?.name, "Odieresis");
  assert.equal(bestMatch(rows, "00D6")?.name, "Odieresis");
  assert.equal(bestMatch(rows, "zzz"), null);
});
