import { test } from "node:test";
import assert from "node:assert/strict";
import {
  componentBounds,
  decomposeComponents,
  nextAnchorName,
  placeAnchor,
  referencesGlyph,
  reverseContour,
  signedArea,
  type Contour,
  type GlyphRecord,
} from "../src/core/api.ts";
import { anchorId, componentId, deleteSelection, moveSelection, pointsInRect, selectAll } from "../src/modules/glyphs/geometry.ts";
import { glyph } from "./fixtures.ts";

const base: GlyphRecord = glyph("acutecomb", 0, 0);
const lookup = (n: string): GlyphRecord | undefined => ({ acutecomb: base, a: glyph("a", 500), aacute: composite })[n];
const composite: GlyphRecord = {
  ...glyph("aacute", 500),
  contours: [],
  components: [
    { base: "a", transform: [1, 0, 0, 1, 0, 0] },
    { base: "acutecomb", transform: [1, 0, 0, 1, 200, 600] },
  ],
};
const area = (c: Contour) => signedArea(c.points.map((p) => [p.x, p.y] as const));

test("decomposing copies the outlines with their offset and keeps the rest", () => {
  const one = decomposeComponents(composite, lookup, new Set([1]));
  assert.equal(one.components.length, 1);
  assert.equal(one.components[0].base, "a");
  assert.deepEqual(one.contours[0].points.map((p) => [p.x, p.y]), [[200, 600], [300, 600], [300, 700]]);
  const all = decomposeComponents(composite, lookup);
  assert.equal(all.components.length, 0);
  assert.equal(all.contours.length, 2);
  assert.equal(decomposeComponents(composite, lookup, new Set()), composite);
});

test("a mirrored component is reversed so its direction stays right", () => {
  const mirrored: GlyphRecord = { ...composite, components: [{ base: "acutecomb", transform: [-1, 0, 0, 1, 100, 0] }] };
  const out = decomposeComponents(mirrored, lookup);
  assert.ok(Math.sign(area(out.contours[0])) === Math.sign(area(base.contours[0])), "the mirrored copy must turn the same way as the original");
});

test("reversing a contour keeps segment types attached to the right points", () => {
  const c: Contour = {
    points: [
      { x: 0, y: 0, type: "line", smooth: false },
      { x: 50, y: 0, type: "offcurve", smooth: false },
      { x: 100, y: 50, type: "offcurve", smooth: false },
      { x: 100, y: 100, type: "curve", smooth: false },
    ],
  };
  const r = reverseContour(c);
  assert.deepEqual(r.points.map((p) => [p.x, p.y, p.type]), [
    [100, 100, "line"],
    [100, 50, "offcurve"],
    [50, 0, "offcurve"],
    [0, 0, "curve"],
  ]);
  const open: Contour = { points: [{ x: 0, y: 0, type: "move", smooth: false }, { x: 10, y: 0, type: "line", smooth: false }, { x: 20, y: 5, type: "offcurve", smooth: false }, { x: 30, y: 5, type: "offcurve", smooth: false }, { x: 40, y: 0, type: "curve", smooth: false }] };
  assert.deepEqual(reverseContour(open).points.map((p) => p.type), ["move", "offcurve", "offcurve", "curve", "line"]);
});

test("component bounds and cycles", () => {
  assert.deepEqual(componentBounds(composite.components[1], lookup), { xMin: 200, yMin: 600, xMax: 300, yMax: 700 });
  assert.equal(componentBounds({ base: "nothing", transform: [1, 0, 0, 1, 0, 0] }, lookup), null);
  assert.equal(referencesGlyph("aacute", "acutecomb", lookup), true);
  assert.equal(referencesGlyph("acutecomb", "aacute", lookup), false);
});

test("new anchors get the next free name and a sensible height", () => {
  const metrics = { xHeight: 500, capHeight: 700, ascender: 750 };
  const lower = placeAnchor({ ...glyph("a", 500), unicodes: [0x61] }, "top", metrics);
  assert.deepEqual(lower.anchors[0], { x: 250, y: 500, name: "top" });
  const upper = placeAnchor({ ...glyph("A", 600), unicodes: [0x41] }, "top", metrics);
  assert.equal(upper.anchors[0].y, 700);
  assert.equal(placeAnchor(glyph("a"), "bottom", metrics).anchors[0].y, 0);
  assert.equal(nextAnchorName(lower), "bottom");
});

test("anchors and components move, delete and box-select with the points", () => {
  const g: GlyphRecord = { ...composite, contours: glyph("x").contours, anchors: [{ x: 250, y: 500, name: "top" }] };
  const sel = new Set([anchorId(0), componentId(1), "0:0"]);
  const moved = moveSelection(g, sel, 10, -5);
  assert.deepEqual([moved.anchors[0].x, moved.anchors[0].y], [260, 495]);
  assert.deepEqual(moved.components[1].transform, [1, 0, 0, 1, 210, 595]);
  assert.deepEqual(moved.components[0].transform, [1, 0, 0, 1, 0, 0]);
  assert.deepEqual([moved.contours[0].points[0].x, moved.contours[0].points[0].y], [10, -5]);
  const gone = deleteSelection(g, new Set([anchorId(0), componentId(0)]));
  assert.equal(gone.anchors.length, 0);
  assert.deepEqual(gone.components.map((c) => c.base), ["acutecomb"]);
  assert.equal(gone.contours, g.contours);
  const boxes = g.components.map((c) => componentBounds(c, lookup));
  assert.deepEqual(pointsInRect(g, 150, 450, 350, 750, boxes).sort(), [anchorId(0), componentId(1)].sort());
  assert.ok(selectAll(g).includes(anchorId(0)) && selectAll(g).includes(componentId(1)));
});
