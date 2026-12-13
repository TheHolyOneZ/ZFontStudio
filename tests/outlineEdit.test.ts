import { test } from "node:test";
import assert from "node:assert/strict";
import { addExtremes, insertPoint, nearestOutline, roundCoordinates, tidyPaths, toggleSmooth } from "../src/core/outlineEdit.ts";
import { cutGlyph, ellipse, lineCrossings, rotateAround, transformGlyph } from "../src/core/pathedit.ts";
import { alignSelection, distributeSelection } from "../src/modules/glyphs/geometry.ts";
import { contourCommands } from "../src/core/outline.ts";
import type { Contour, GlyphRecord, Point } from "../src/core/document/model.ts";
import { glyph } from "./fixtures.ts";

const P = (x: number, y: number, type: Point["type"] = "line", smooth = false): Point => ({ x, y, type, smooth });
const square = (x0: number, y0: number, x1: number, y1: number): Contour => ({ points: [P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)] });
const with_ = (...contours: Contour[]): GlyphRecord => ({ ...glyph("x"), contours });
const TRUETYPE: Contour = { points: [P(0, 100, "qcurve", true), P(0, 0, "offcurve"), P(200, 0, "offcurve"), P(200, 100, "qcurve", true), P(200, 200, "offcurve"), P(0, 200, "offcurve")] };
const at = (g: GlyphRecord, y: number) => lineCrossings(g, [-50, y], [300, y]).map((h) => Math.round(h.x));

test("a point goes onto a line, a cubic and a TrueType curve without changing the shape", () => {
  const line = with_(square(0, 0, 100, 100));
  const hit = nearestOutline(line, 40, 3, 5)!;
  assert.deepEqual([hit.contour, Math.round(hit.x), hit.y], [0, 40, 0]);
  const added = insertPoint(line, hit)!;
  assert.deepEqual(added.glyph.contours[0].points.map((p) => [p.x, p.y]), [[0, 0], [40, 0], [100, 0], [100, 100], [0, 100]]);
  assert.equal(added.point, 1);
  assert.equal(nearestOutline(line, 40, 30, 5), null);
  const round = with_(ellipse(0, 0, 200, 200));
  const curve = insertPoint(round, nearestOutline(round, 171, 29, 5)!)!;
  assert.equal(curve.glyph.contours[0].points.length, 15);
  assert.ok(curve.glyph.contours[0].points[curve.point].smooth);
  assert.deepEqual(at(curve.glyph, 60), at(round, 60));
  const tt = with_(TRUETYPE);
  const quad = insertPoint(tt, nearestOutline(tt, 30, 30, 8)!)!;
  assert.deepEqual(quad.glyph.contours[0].points.map((p) => p.type), ["qcurve", "offcurve", "qcurve", "offcurve", "qcurve", "offcurve", "qcurve", "offcurve", "offcurve"]);
  for (const y of [25, 60, 140]) at(quad.glyph, y).forEach((x, i) => assert.ok(Math.abs(x - at(tt, y)[i]) <= 1, `${y}: ${at(quad.glyph, y)} ${at(tt, y)}`));
});

test("the knife and the ruler work on TrueType outlines with implied points", () => {
  const tt = with_(TRUETYPE);
  assert.equal(lineCrossings(tt, [-50, 60], [300, 60]).length, 2);
  const cut = cutGlyph(tt, [100, -20], [100, 220]);
  assert.equal(cut.contours.length, 2);
  for (const c of cut.contours) assert.ok(c.points.every((p) => p.type !== "curve"));
  const allOff = with_({ points: [P(0, 0, "offcurve"), P(200, 0, "offcurve"), P(200, 200, "offcurve"), P(0, 200, "offcurve")] });
  assert.equal(lineCrossings(allOff, [-50, 110], [300, 110]).length, 2);
});

test("smooth and corner toggle, and smoothing lines the handles up", () => {
  const c: Contour = { points: [P(0, 0, "curve"), P(0, 50, "offcurve"), P(50, 104, "offcurve"), P(100, 100, "curve"), P(150, 98, "offcurve"), P(200, 50, "offcurve"), P(200, 0, "curve")] };
  const g = with_(c);
  const smooth = toggleSmooth(g, [{ contour: 0, point: 3 }]);
  const [a, p, b] = smooth.contours[0].points.slice(2, 5);
  assert.equal(p.smooth, true);
  assert.deepEqual([a.y, p.y, b.y], [100, 100, 100]);
  const tilted = toggleSmooth(with_({ points: c.points.map((q, i) => (i === 2 ? P(50, 130, "offcurve") : q)) }), [{ contour: 0, point: 3 }]).contours[0].points.slice(2, 5);
  const cross = (tilted[1].x - tilted[0].x) * (tilted[2].y - tilted[1].y) - (tilted[1].y - tilted[0].y) * (tilted[2].x - tilted[1].x);
  assert.ok(Math.abs(cross) / Math.hypot(tilted[2].x - tilted[0].x, tilted[2].y - tilted[0].y) < 50);
  const corner = toggleSmooth(smooth, [{ contour: 0, point: 3 }]);
  assert.equal(corner.contours[0].points[3].smooth, false);
  assert.equal(toggleSmooth(g, [{ contour: 0, point: 1 }]), g);
  const flat = with_(square(0, 0, 10, 10));
  assert.equal(toggleSmooth(flat, [{ contour: 0, point: 0 }]), flat);
  const mixed: Contour = { points: [P(0, 0), P(100, 0), P(150, 20, "offcurve"), P(200, 60, "offcurve"), P(200, 100, "curve"), P(0, 100)] };
  assert.deepEqual(toggleSmooth(with_(mixed), [{ contour: 0, point: 1 }]).contours[0].points[2], P(154, 0, "offcurve"));
});

test("extremes are added to tilted curves, cubic and TrueType, and a second run changes nothing", () => {
  for (const shape of [ellipse(0, 0, 400, 200), { points: TRUETYPE.points }]) {
    const tilted = transformGlyph(with_(shape), null, rotateAround(30, 100, 100));
    const done = addExtremes(tilted, null);
    assert.ok(done.contours[0].points.length > tilted.contours[0].points.length);
    const xs = contourCommands(done.contours[0]).flatMap((c) => (c[0] === "Z" ? [] : [c[c.length - 2] as number]));
    const ons = done.contours[0].points.filter((p) => p.type !== "offcurve").map((p) => p.x);
    assert.ok(Math.min(...xs) >= Math.min(...ons) - 1);
    assert.equal(addExtremes(done, null), done);
    for (const y of [60, 100, 140]) at(done, y).forEach((x, i) => assert.ok(Math.abs(x - at(tilted, y)[i]) <= 3));
  }
  const done = with_(ellipse(0, 0, 400, 200));
  assert.equal(addExtremes(done, null), done);
});

test("rounding touches only what has decimals", () => {
  const g: GlyphRecord = { ...with_({ points: [P(0.4, 0), P(100, 0), P(50, 99.6)] }, square(0, 0, 5, 5)), width: 500.5, anchors: [{ x: 1.5, y: 2, name: "top" }] };
  const r = roundCoordinates(g, null);
  assert.deepEqual(r.contours[0].points.map((p) => [p.x, p.y]), [[0, 0], [100, 0], [50, 100]]);
  assert.equal(r.contours[1], g.contours[1]);
  assert.deepEqual([r.width, r.anchors[0].x], [501, 2]);
  assert.equal(roundCoordinates(r, null), r);
  assert.equal(roundCoordinates(g, new Set([0])).width, 500.5);
});

test("tidying drops doubled points, points on a straight line and straight curves", () => {
  const messy: Contour = { points: [P(0, 0), P(50, 0), P(100, 0), P(100, 0), P(100, 30, "offcurve"), P(100, 70, "offcurve"), P(100, 100, "curve"), P(0, 100)] };
  assert.deepEqual(tidyPaths(with_(messy), null).contours[0].points.map((p) => [p.x, p.y, p.type]), [[0, 0, "line"], [100, 0, "line"], [100, 100, "line"], [0, 100, "line"]]);
  const round = with_(ellipse(0, 0, 200, 200));
  assert.equal(tidyPaths(round, null), round);
});

test("align and distribute work on points and on whole contours", () => {
  const g = with_(square(0, 0, 10, 10), square(30, 20, 50, 40), square(100, 5, 110, 15));
  const all = new Set(g.contours.flatMap((c, i) => c.points.map((_, j) => `${i}:${j}`)));
  assert.deepEqual(alignSelection(g, all, "bottom").contours.map((c) => c.points[0].y), [0, 0, 0]);
  assert.deepEqual(alignSelection(g, all, "right").contours.map((c) => c.points[1].x), [110, 110, 110]);
  const spread = distributeSelection(g, all, "x").contours.map((c) => c.points[0].x);
  assert.deepEqual(spread, [0, 45, 100]);
  const points = alignSelection(g, new Set(["0:0", "0:1", "0:2"]), "top").contours[0].points;
  assert.deepEqual(points.map((p) => p.y), [10, 10, 10, 10]);
  assert.equal(alignSelection(g, new Set(["0:0"]), "left"), g);
});
