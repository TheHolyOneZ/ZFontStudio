import { test } from "node:test";
import assert from "node:assert/strict";
import { createStudio, type GlyphRecord, type LibRecord } from "../src/core/api.ts";
import type { ProjectSnapshot } from "../src/core/document/snapshot.ts";
import { buildComposite, charsOf, compositeName, decompose, findParts, type Master } from "../src/modules/composites/build.ts";
import { applyPlan, planComposites } from "../src/modules/composites/plan.ts";
import { glyph } from "./fixtures.ts";

const t = (key: string) => key;

function g(name: string, unicode: number | null, width: number, anchors: { name: string; x: number; y: number }[] = [], box: [number, number, number, number] = [0, 0, 100, 100]): GlyphRecord {
  const [x0, y0, x1, y1] = box;
  return {
    ...glyph(name, width),
    unicodes: unicode === null ? [] : [unicode],
    contours: [{ points: [{ x: x0, y: y0, type: "line", smooth: false }, { x: x1, y: y0, type: "line", smooth: false }, { x: x1, y: y1, type: "line", smooth: false }, { x: x0, y: y1, type: "line", smooth: false }] }],
    anchors,
  };
}

const glyphs: GlyphRecord[] = [
  g("A", 0x41, 600, [{ name: "top", x: 300, y: 700 }], [0, 0, 600, 700]),
  g("a", 0x61, 500, [{ name: "top", x: 250, y: 500 }], [40, 0, 460, 500]),
  g("i", 0x69, 240, [], [80, 0, 160, 700]),
  g("dotlessi", 0x131, 240, [{ name: "top", x: 120, y: 500 }], [80, 0, 160, 500]),
  g("acutecomb", 0x301, 0, [{ name: "_top", x: 0, y: 500 }, { name: "top", x: 0, y: 700 }], [-60, 520, 60, 680]),
  g("acutecomb.case", null, 0, [{ name: "_top", x: 0, y: 700 }], [-60, 720, 60, 860]),
  g("dieresis", 0xa8, 300, [], [40, 520, 260, 600]),
];

const master = (list: GlyphRecord[]): Master => ({
  lookup: (n) => list.find((x) => x.name === n),
  byUnicode: new Map(list.flatMap((x) => x.unicodes.map((u) => [u, x.name] as const))),
  xHeight: 500,
  capHeight: 700,
  unitsPerEm: 1000,
});

test("accented characters split into a base letter and marks", () => {
  assert.deepEqual(decompose(0xc1), { base: 0x41, marks: [0x301] });
  assert.deepEqual(decompose(0x1d8), { base: 0x75, marks: [0x308, 0x301] });
  assert.equal(decompose(0x41), null);
  assert.equal(decompose(0xdf), null);
  assert.deepEqual(charsOf("Ää ä\nÖ"), [0xc4, 0xe4, 0xd6]);
});

test("parts prefer combining marks, .case marks on capitals, and dotless i under top marks", () => {
  const m = master(glyphs);
  assert.deepEqual(findParts(decompose(0xe1)!, m), { base: "a", marks: ["acutecomb"] });
  assert.deepEqual(findParts(decompose(0xc1)!, m), { base: "A", marks: ["acutecomb.case"] });
  assert.deepEqual(findParts(decompose(0xed)!, m), { base: "dotlessi", marks: ["acutecomb"] });
  assert.deepEqual(findParts(decompose(0xe4)!, m), { base: "a", marks: ["dieresis"] });
  assert.deepEqual(findParts(decompose(0xe3)!, m), { kind: "noMark", char: 0x303 });
  assert.deepEqual(findParts(decompose(0xd1)!, m), { kind: "noBase", char: 0x4e });
});

test("names follow the usual base plus mark pattern", () => {
  assert.equal(compositeName(0xe1, { base: "a", marks: ["acutecomb"] }, 0x61), "aacute");
  assert.equal(compositeName(0xc1, { base: "A", marks: ["acutecomb.case"] }, 0x41), "Aacute");
  assert.equal(compositeName(0xed, { base: "dotlessi", marks: ["acutecomb"] }, 0x69), "iacute");
  assert.equal(compositeName(0x1d8, { base: "u", marks: ["dieresiscomb", "acutecomb"] }, 0x75), "uni01D8");
});

test("marks sit on anchors, and without anchors above the base with a small gap", () => {
  const m = master(glyphs);
  const aacute = buildComposite("aacute", 0xe1, decompose(0xe1)!, { base: "a", marks: ["acutecomb"] }, m);
  assert.deepEqual(aacute.components.map((c) => [c.base, c.transform[4], c.transform[5]]), [["a", 0, 0], ["acutecomb", 250, 0]]);
  assert.equal(aacute.width, 500);
  assert.deepEqual(aacute.unicodes, [0xe1]);
  const adieresis = buildComposite("adieresis", 0xe4, decompose(0xe4)!, { base: "a", marks: ["dieresis"] }, m);
  assert.deepEqual(adieresis.components[1].transform.slice(4), [250 - 150, 500 + 40 - 520]);
});

test("a second mark stacks on the first one's top anchor", () => {
  const list = [...glyphs, g("u", 0x75, 500, [{ name: "top", x: 250, y: 500 }], [40, 0, 460, 500]), g("dieresiscomb", 0x308, 0, [{ name: "_top", x: 0, y: 500 }, { name: "top", x: 0, y: 650 }], [-80, 520, 80, 600])];
  const m = master(list);
  const d = decompose(0x1d8)!;
  const built = buildComposite("uni01D8", 0x1d8, d, findParts(d, m) as { base: string; marks: string[] }, m);
  assert.deepEqual(built.components.map((c) => [c.base, c.transform[4], c.transform[5]]), [["u", 0, 0], ["dieresiscomb", 250, 0], ["acutecomb", 250, 150]]);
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
    info: { xHeight: { t: "integer", v: 500 }, capHeight: { t: "integer", v: 700 } },
    lib: { "public.glyphOrder": { t: "array", v: glyphs.map((x) => ({ t: "string" as const, v: x.name })) } },
    features: "",
    groups: {},
    kerning: [],
    layers: [{ name: "public.default", isDefault: true, lib: {}, glyphs: [...glyphs, g("eacute", 0xe9, 500)].map(({ kind: _k, ...rest }) => rest) }],
  })),
};

test("adding accented glyphs builds them in every master, extends the glyph order and leaves drawn glyphs alone", async () => {
  const studio = createStudio({ platform: "linux", t, projectBackend: { pick: async () => null, load: async () => snapshot } });
  await studio.api.project.openPath("/fonts/Fixture.designspace");
  const { api } = studio;
  const plan = planComposites(api, charsOf("áÁéñ"), "add");
  assert.deepEqual(plan.items.map((i) => [i.name, i.status]), [["aacute", "add"], ["Aacute", "add"], ["eacute", "exists"], ["", "problem"]]);
  api.transact({ key: "build" }, (tx) => applyPlan(api, plan, tx));
  for (const sid of ["Light.ufo", "Bold.ufo"]) {
    assert.equal(api.document.get<GlyphRecord>(api.keys.glyph(sid, "public.default", "aacute"))?.components.length, 2);
    const order = api.document.get<LibRecord>(api.keys.lib(sid))!.value["public.glyphOrder"];
    assert.ok(order.t === "array");
    assert.deepEqual(order.v.slice(-2).map((x) => (x.t === "string" ? x.v : "")), ["aacute", "Aacute"]);
  }
  assert.equal(api.document.get<GlyphRecord>(api.keys.glyph("Light.ufo", "public.default", "eacute"))?.contours.length, 1);
  const moved = api.keys.glyph("Bold.ufo", "public.default", "aacute");
  api.transact({ key: "nudge" }, (tx) => {
    const rec = tx.get<GlyphRecord>(moved)!;
    tx.set(moved, { ...rec, components: [rec.components[0], { ...rec.components[1], transform: [1, 0, 0, 1, 999, 0] }] });
  });
  const again = planComposites(api, charsOf("á"), "add");
  assert.deepEqual(again.items.map((i) => i.status), ["exists"], "adding never moves marks placed by hand");
  const rebuild = planComposites(api, charsOf("áé"), "rebuild");
  assert.deepEqual(rebuild.items.map((i) => [i.name, i.status]), [["aacute", "update"], ["eacute", "drawn"]]);
  assert.equal(rebuild.writes.get(moved)?.components[1].transform[4], 250);
  api.history.undo();
  api.history.undo();
  assert.equal(api.document.get(api.keys.glyph("Light.ufo", "public.default", "aacute")), undefined);
});
