import { test } from "node:test";
import assert from "node:assert/strict";
import { outlineIssues, type Contour, type GlyphRecord, type Point } from "../src/core/api.ts";
import { glyph } from "./fixtures.ts";

const on = (x: number, y: number, smooth = false): Point => ({ x, y, type: "line", smooth });
const curve = (x: number, y: number, smooth = true): Point => ({ x, y, type: "curve", smooth });
const off = (x: number, y: number): Point => ({ x, y, type: "offcurve", smooth: false });
const square = (x0: number, y0: number, x1: number, y1: number, ccw = true): Contour => ({
  points: ccw ? [on(x0, y0), on(x1, y0), on(x1, y1), on(x0, y1)] : [on(x0, y0), on(x0, y1), on(x1, y1), on(x1, y0)],
});
const withContours = (contours: Contour[]): GlyphRecord => ({ ...glyph("test"), contours });
const kinds = (g: GlyphRecord) => outlineIssues(g).map((i) => i.kind).sort();

const circle: Contour = {
  points: [curve(100, 0), off(155, 0), off(200, 45), curve(200, 100), off(200, 155), off(155, 200), curve(100, 200), off(45, 200), off(0, 155), curve(0, 100), off(0, 45), off(45, 0)],
};

test("a clean outer square with a reversed counter has no issues", () => {
  assert.deepEqual(kinds(withContours([square(0, 0, 400, 400), square(100, 100, 300, 300, false)])), []);
  assert.deepEqual(kinds(withContours([circle])), []);
});

test("contours running the wrong way are found, counting nesting", () => {
  const issues = outlineIssues(withContours([square(0, 0, 400, 400), square(100, 100, 300, 300, true)]));
  assert.deepEqual(issues.map((i) => [i.kind, i.contour]), [["direction", 1]]);
  assert.deepEqual(kinds(withContours([square(0, 0, 400, 400, false)])), ["direction"]);
});

test("quadratic outlines run the same way as cubic ones, because the compiler reverses both for TrueType", () => {
  const clockwise: Contour = { points: [{ x: 0, y: 0, type: "qcurve", smooth: false }, off(0, 400), { x: 400, y: 400, type: "qcurve", smooth: false }, off(400, 0)] };
  assert.deepEqual(kinds(withContours([clockwise])), ["direction"]);
  const counter: Contour = { points: [{ x: 0, y: 0, type: "qcurve", smooth: false }, off(400, 0), { x: 400, y: 400, type: "qcurve", smooth: false }, off(0, 400)] };
  assert.deepEqual(kinds(withContours([counter])), []);
});

test("open contours mark both ends", () => {
  const open: Contour = { points: [{ x: 0, y: 0, type: "move", smooth: false }, on(100, 0), on(100, 100)] };
  assert.deepEqual(kinds(withContours([open])), ["open", "open"]);
});

test("missing extremes, overlapping points and tiny segments", () => {
  const bulge: Contour = { points: [curve(0, 0, false), off(100, 150), off(200, 150), curve(300, 0, false), on(150, -300)] };
  assert.ok(kinds(withContours([bulge])).includes("extreme"));
  const dup: Contour = { points: [on(0, 0), on(0, 0.2), on(300, 0), on(300, 300)] };
  assert.ok(kinds(withContours([dup])).includes("duplicate"));
  const tiny: Contour = { points: [on(0, 0), on(1, 0), on(300, 0), on(300, 300), on(0, 300)] };
  assert.ok(kinds(withContours([tiny])).includes("tiny"));
});

test("smooth points with broken handles and nearly straight lines", () => {
  const kink: Contour = { points: [curve(100, 0, true), off(160, 10), off(200, 45), curve(200, 100, false), on(0, 100), off(0, 40), off(40, 0)] };
  assert.ok(kinds(withContours([kink])).includes("kink"));
  const slanted: Contour = { points: [on(0, 0), on(400, 5), on(400, 400), on(0, 400)] };
  assert.deepEqual(kinds(withContours([slanted])), ["slanted"]);
});

test("overlapping strokes are not mistaken for nested counters", () => {
  const left: Contour = { points: [on(0, 0), on(100, 0), on(300, 700), on(200, 700)] };
  const right: Contour = { points: [on(400, 0), on(500, 0), on(300, 700), on(200, 700)] };
  const bar: Contour = square(80, 250, 420, 330);
  assert.deepEqual(kinds(withContours([left, right, bar])), []);
});

test("a crossbar whose corners sit inside the strokes is an overlap, not a counter", () => {
  const strokes: Contour = {
    points: [on(71, 0), on(118, 0), on(314, 576), on(319, 591), on(299, 591), on(497, 0), on(595, 0), on(365, 675), on(302, 675)],
  };
  const bar: Contour = { points: [on(177, 217), on(463, 217), on(463, 264), on(177, 264)] };
  assert.deepEqual(kinds(withContours([strokes, bar])), []);
});

test("quadratic segments are followed along the curve, implied on-curve points included", async () => {
  const { contourPolygon } = await import("../src/core/quality.ts");
  const c: Contour = { points: [{ x: 0, y: 0, type: "qcurve", smooth: false }, off(0, 200), off(200, 200), { x: 200, y: 0, type: "qcurve", smooth: false }] };
  const poly = contourPolygon(c);
  assert.ok(poly.some(([x, y]) => x === 100 && y === 200), "the implied point between the two off-curves");
  assert.ok(poly.every(([x, y]) => x >= 0 && x <= 200 && y >= 0 && y <= 200));
  assert.equal(poly.some(([x, y]) => x === 0 && y === 200), false);
});
