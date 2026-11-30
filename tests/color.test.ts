import { test } from "node:test";
import assert from "node:assert/strict";
import { colorCss, colorProblems, FOREGROUND, fromHex, LAYERS_KEY, PALETTES_KEY, readColorGlyphs, readPalettes, renameInLayers, toHex, writeLayers, writePalettes } from "../src/core/color.ts";

test("palettes and layers round-trip through the ufo2ft lib keys fontc reads", () => {
  let lib = writePalettes({}, [[[1, 0, 0, 1], [0, 0.5, 1, 0.25]]]);
  lib = writeLayers(lib, "A", [{ glyph: "A.color0", color: 0 }, { glyph: "A.color1", color: FOREGROUND }]);
  assert.deepEqual(lib[PALETTES_KEY], { t: "array", v: [{ t: "array", v: [{ t: "array", v: [{ t: "integer", v: 1 }, { t: "integer", v: 0 }, { t: "integer", v: 0 }, { t: "integer", v: 1 }] }, { t: "array", v: [{ t: "integer", v: 0 }, { t: "real", v: 0.5 }, { t: "integer", v: 1 }, { t: "real", v: 0.25 }] }] }] });
  assert.deepEqual(readPalettes(lib), [[[1, 0, 0, 1], [0, 0.5, 1, 0.25]]]);
  assert.deepEqual(readColorGlyphs(lib).get("A"), { kind: "layers", layers: [{ glyph: "A.color0", color: 0 }, { glyph: "A.color1", color: FOREGROUND }] });
  const cleared = writeLayers(lib, "A", []);
  assert.equal(cleared[LAYERS_KEY], undefined);
  assert.equal(writePalettes(lib, [])[PALETTES_KEY], undefined);
});

test("COLRv1 paint graphs are kept and reported as paints", () => {
  const lib = { [LAYERS_KEY]: { t: "dict" as const, v: { B: { t: "dict" as const, v: { Format: { t: "integer" as const, v: 1 } } } } } };
  assert.deepEqual(readColorGlyphs(lib).get("B"), { kind: "paint" });
  const next = writeLayers(lib, "A", [{ glyph: "x", color: 0 }]);
  assert.deepEqual((next[LAYERS_KEY] as { v: Record<string, unknown> }).v.B, lib[LAYERS_KEY].v.B);
});

test("problems: missing layer glyphs, colors past the palette, layers without a palette", () => {
  let lib = writePalettes({}, [[[0, 0, 0, 1]]]);
  lib = writeLayers(lib, "A", [{ glyph: "gone", color: 0 }, { glyph: "B", color: 3 }]);
  const exists = (n: string) => n === "A" || n === "B";
  assert.deepEqual(colorProblems(lib, exists).map((p) => p.kind), ["missingGlyph", "badIndex"]);
  const bare = writeLayers({}, "A", [{ glyph: "B", color: 0 }]);
  assert.deepEqual(colorProblems(bare, exists).map((p) => p.kind), ["noPalette"]);
});

test("renaming a glyph follows into the layers, and colors convert to CSS and hex", () => {
  const lib = renameInLayers(writeLayers({}, "A", [{ glyph: "A.c", color: 0 }]), "A.c", "A.layer");
  assert.deepEqual(readColorGlyphs(lib).get("A"), { kind: "layers", layers: [{ glyph: "A.layer", color: 0 }] });
  assert.equal(colorCss([1, 0.5, 0, 0.5], "x"), "rgba(255, 128, 0, 0.5)");
  assert.equal(toHex([1, 0.5, 0, 1]), "#ff8000");
  assert.deepEqual(fromHex("#ff8000", 0.4).map((v) => Math.round(v * 255)), [255, 128, 0, 102]);
});
