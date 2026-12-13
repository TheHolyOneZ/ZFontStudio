import { test } from "node:test";
import assert from "node:assert/strict";
import { correctDirections, flipContours, outlineIssues, wrongDirections } from "../src/core/quality.ts";
import { reverseContour } from "../src/core/components.ts";
import type { Contour, GlyphRecord, Point } from "../src/core/document/model.ts";
import { glyph } from "./fixtures.ts";

const P = (x: number, y: number, type: Point["type"] = "line", smooth = false): Point => ({ x, y, type, smooth });
const square = (x0: number, y0: number, x1: number, y1: number, ccw: boolean): Contour => ({ points: ccw ? [P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)] : [P(x0, y0), P(x0, y1), P(x1, y1), P(x1, y0)] });

test("reversing keeps every segment and its type, and twice gives the original", () => {
  const c: Contour = { points: [P(0, 0, "curve", true), P(100, 0), P(150, 0, "offcurve"), P(200, 50, "offcurve"), P(200, 100, "curve", true), P(0, 100, "line"), P(-30, 60, "offcurve"), P(-30, 20, "offcurve")] };
  const r = reverseContour(c);
  assert.deepEqual(r.points.map((p) => [p.x, p.y, p.type]), [
    [0, 100, "curve"],
    [200, 100, "line"],
    [200, 50, "offcurve"],
    [150, 0, "offcurve"],
    [100, 0, "curve"],
    [0, 0, "line"],
    [-30, 20, "offcurve"],
    [-30, 60, "offcurve"],
  ]);
  assert.equal(r.points.find((p) => p.x === 200 && p.y === 100)?.smooth, true);
  const twice = reverseContour(r);
  const rotate = (pts: readonly Point[]) => pts.map((p) => `${p.x},${p.y},${p.type}`).join(" ");
  const doubled = rotate([...twice.points, ...twice.points]);
  assert.ok(doubled.includes(rotate(c.points)));
  const open: Contour = { points: [P(0, 0, "move"), P(50, 80, "offcurve"), P(100, 80, "offcurve"), P(150, 0, "curve"), P(200, 0, "line")] };
  assert.deepEqual(reverseContour(open).points.map((p) => [p.x, p.type]), [[200, "move"], [150, "line"], [100, "offcurve"], [50, "offcurve"], [0, "curve"]]);
});

test("path direction is corrected for outer shapes and counters", () => {
  const g: GlyphRecord = { ...glyph("o"), contours: [square(0, 0, 500, 500, false), square(100, 100, 400, 400, true), square(600, 0, 700, 100, true)] };
  assert.deepEqual(wrongDirections(g), [0, 1]);
  const fixed = correctDirections(g);
  assert.deepEqual(wrongDirections(fixed), []);
  assert.equal(outlineIssues(fixed).filter((i) => i.kind === "direction").length, 0);
  assert.equal(fixed.contours[2], g.contours[2]);
  assert.equal(correctDirections(fixed), fixed);
});

test("flipping mirrors around the shape's centre and keeps the direction right", () => {
  const g: GlyphRecord = { ...glyph("b"), contours: [square(100, 0, 300, 700, true)], anchors: [{ x: 200, y: 700, name: "top" }], components: [{ base: "dot", transform: [1, 0, 0, 1, 50, 0] }] };
  const h = flipContours(g, null, "x");
  assert.deepEqual(h.contours[0].points.map((p) => p.x).sort((a, b) => a - b), [100, 100, 300, 300]);
  assert.deepEqual(wrongDirections(h), []);
  assert.equal(h.anchors[0].x, 200);
  assert.deepEqual(h.components[0].transform, [-1, 0, 0, 1, 350, 0]);
  const v = flipContours(g, new Set([0]), "y");
  assert.deepEqual(v.contours[0].points.map((p) => p.y).sort((a, b) => a - b), [0, 0, 700, 700]);
  assert.deepEqual(wrongDirections(v), []);
  assert.equal(v.components, g.components);
});
