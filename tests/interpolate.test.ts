import { test } from "node:test";
import assert from "node:assert/strict";
import { applyFix, compatibility, interpolateGlyph, isBlocking, isNote } from "../src/core/interpolate.ts";
import type { Contour, GlyphRecord, PointType } from "../src/core/document/model.ts";
import { glyph } from "./fixtures.ts";

const pt = (x: number, y: number, type: PointType = "line") => ({ x, y, type, smooth: false });
const rect = (x0: number, y0: number, x1: number, y1: number): Contour => ({ points: [pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)] });
const curvy = (x: number): Contour => ({ points: [pt(x, 0), pt(x + 50, 0, "offcurve"), pt(x + 100, 50, "offcurve"), pt(x + 100, 100, "curve"), pt(x, 100)] });
const withContours = (name: string, contours: Contour[], extra: Partial<GlyphRecord> = {}): GlyphRecord => ({ ...glyph(name), contours, ...extra });
const kinds = (glyphs: (GlyphRecord | undefined)[]) => compatibility(glyphs).map((p) => `${p.kind}@${p.master}${p.contour === undefined ? "" : `.${p.contour}`}`);

test("matching masters raise nothing, and structural differences are named per master", () => {
  const light = withContours("o", [rect(0, 0, 100, 100), curvy(200)]);
  const bold = withContours("o", [rect(0, 0, 140, 100), curvy(220)]);
  assert.deepEqual(kinds([light, bold]), []);
  assert.deepEqual(kinds([light, undefined, bold]), ["missing@1"]);
  assert.deepEqual(kinds([light, withContours("o", [rect(0, 0, 140, 100)])]), ["contours@1"]);
  assert.deepEqual(kinds([light, withContours("o", [rect(0, 0, 100, 100), { points: [...curvy(200).points, pt(200, 50)] }])]), ["points@1.1"]);
  const swapped = { points: curvy(200).points.map((p, i) => (i === 1 ? { ...p, type: "line" as const } : i === 3 ? { ...p, type: "line" as const } : p)) };
  assert.deepEqual(kinds([light, withContours("o", [rect(0, 0, 100, 100), swapped])]), ["pointTypes@1.1"]);
  const open = { points: [{ ...rect(0, 0, 100, 100).points[0], type: "move" as const }, ...rect(0, 0, 100, 100).points.slice(1)] };
  assert.deepEqual(kinds([light, withContours("o", [open, curvy(200)])]), ["openClosed@1.0"]);
});

test("components and anchors must agree, and only structure blocks interpolation", () => {
  const a = withContours("Aacute", [], { components: [{ base: "A", transform: [1, 0, 0, 1, 0, 0] }, { base: "acute", transform: [1, 0, 0, 1, 200, 0] }], anchors: [{ name: "top", x: 1, y: 2 }] });
  const b = { ...a, components: [a.components[0]], anchors: [] };
  const problems = compatibility([a, b]);
  assert.deepEqual(problems.map((p) => p.kind), ["components", "anchors"]);
  assert.deepEqual(problems.map(isBlocking), [true, false]);
});

test("a contour running the other way, a rotated start point and swapped contours come with fixes", () => {
  const light = withContours("o", [rect(0, 0, 100, 100), rect(300, 0, 400, 100)]);
  const backwards = { points: [...rect(0, 0, 120, 100).points].reverse() };
  const turned = withContours("o", [rect(0, 0, 120, 100), rect(300, 0, 420, 100)].map((c, i) => (i === 1 ? { points: [...c.points.slice(2), ...c.points.slice(0, 2)] } : c)));
  const swapped = withContours("o", [rect(300, 0, 420, 100), rect(0, 0, 120, 100)]);
  const flipped = withContours("o", [backwards, rect(300, 0, 420, 100)]);

  const [dir] = compatibility([light, flipped]);
  assert.equal(dir.kind, "direction");
  assert.equal(compatibility([light, applyFix(flipped, dir.fix!)]).length, 0);

  const [rot] = compatibility([light, turned]);
  assert.deepEqual([rot.kind, rot.contour, rot.fix], ["startPoint", 1, { kind: "rotate", contour: 1, by: 2 }]);
  assert.deepEqual(applyFix(turned, rot.fix!).contours[1].points.map((p) => [p.x, p.y]), [[300, 0], [420, 0], [420, 100], [300, 100]]);

  const [order] = compatibility([light, swapped]);
  assert.deepEqual([order.kind, order.fix], ["contourOrder", { kind: "reorder", order: [1, 0] }]);
  assert.equal(compatibility([light, applyFix(swapped, order.fix!)]).length, 0);
});

test("interpolation mixes points, widths, components and shared anchors by weight", () => {
  const light = withContours("o", [rect(0, 0, 100, 100)], { width: 400, anchors: [{ name: "top", x: 50, y: 100 }, { name: "only", x: 0, y: 0 }], components: [{ base: "dot", transform: [1, 0, 0, 1, 0, 0] }] });
  const bold = withContours("o", [rect(0, 0, 200, 120)], { width: 600, anchors: [{ name: "top", x: 100, y: 120 }], components: [{ base: "dot", transform: [2, 0, 0, 2, 100, 10] }] });
  const mid = interpolateGlyph([light, bold], [0.5, 0.5])!;
  assert.equal(mid.width, 500);
  assert.deepEqual(mid.contours[0].points.map((p) => [p.x, p.y]), [[0, 0], [150, 0], [150, 110], [0, 110]]);
  assert.deepEqual(mid.anchors, [{ name: "top", x: 75, y: 110 }]);
  assert.deepEqual(mid.components[0].transform, [1.5, 0, 0, 1.5, 50, 5]);
  assert.equal(interpolateGlyph([light, withContours("o", [])], [0.5, 0.5]), null);
});

test("contours are read from their first on-curve point, and a shifted start comes with a fix", () => {
  const base = curvy(0);
  const sameStart = { points: [base.points[1], base.points[2], base.points[3], base.points[4], base.points[0]] };
  const reread = { points: [base.points[4], base.points[0], base.points[1], base.points[2], base.points[3]] };
  assert.deepEqual(kinds([withContours("c", [base]), withContours("c", [reread])]), ["pointTypes@1.0"]);
  const [problem] = compatibility([withContours("c", [base]), withContours("c", [sameStart])]);
  assert.equal(sameStart.points[0].type, "offcurve");
  assert.deepEqual([problem.kind, problem.fix?.kind], ["pointTypes", "rotate"]);
  const fixed = applyFix(withContours("c", [sameStart]), problem.fix!);
  assert.deepEqual(kinds([withContours("c", [base]), fixed]), []);
  assert.deepEqual(fixed.contours[0].points, base.points);
});

test("a glyph missing from a sparse master is a note, measured against the default master", () => {
  const regular = withContours("a", [rect(0, 0, 100, 100)]);
  const problems = compatibility([undefined, regular, withContours("a", [rect(0, 0, 150, 100)])], 1);
  assert.deepEqual(problems.map((p) => [p.kind, p.master, isBlocking(p), isNote(p)]), [["missing", 0, false, true]]);
});

test("a self-crossing contour may flip its area sign between masters without being reported", () => {
  const light: Contour = { points: [pt(0, 0), pt(300, 100), pt(300, 0), pt(0, 60)] };
  const bold: Contour = { points: [pt(0, 0), pt(300, 40), pt(300, 0), pt(0, 100)] };
  assert.deepEqual(kinds([withContours("x", [light]), withContours("x", [bold])]), []);
  const plain = rect(0, 0, 100, 100);
  assert.deepEqual(kinds([withContours("x", [plain]), withContours("x", [{ points: [...plain.points].reverse() }])]), ["direction@1.0"]);
});
