import { test } from "node:test";
import assert from "node:assert/strict";
import { balanceCurves, cubicToQuadratic, cutGlyph, dragTunni, ellipse, harmonize, lineCrossings, quadraticToCubic, rectangle, rotateAround, scaleAround, segmentsOf, skewAround, transformGlyph, translate, tunniLines, tunniPoint } from "../src/core/pathedit.ts";
import { wrongDirections } from "../src/core/quality.ts";
import { snap } from "../src/core/snap.ts";
import type { Contour, GlyphRecord, Point } from "../src/core/document/model.ts";
import { glyph } from "./fixtures.ts";

const P = (x: number, y: number, type: Point["type"] = "line", smooth = false): Point => ({ x, y, type, smooth });
const square = (x0: number, y0: number, x1: number, y1: number): Contour => ({ points: [P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)] });
const with_ = (contours: Contour[]): GlyphRecord => ({ ...glyph("x"), contours });
const area = (c: Contour) => {
  let a = 0;
  const pts = c.points.filter((p) => p.type !== "offcurve");
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
};

test("transforms move, scale, rotate and skew around an origin and keep direction", () => {
  const g = { ...with_([square(0, 0, 100, 100)]), anchors: [{ x: 50, y: 100, name: "top" }], components: [{ base: "dot", transform: [1, 0, 0, 1, 0, 0] as const }] };
  assert.deepEqual(transformGlyph(g, null, translate(10, -5)).contours[0].points.map((p) => [p.x, p.y]), [[10, -5], [110, -5], [110, 95], [10, 95]]);
  const scaled = transformGlyph(g, null, scaleAround(2, 2, 50, 50));
  assert.deepEqual(scaled.contours[0].points[0], P(-50, -50));
  assert.deepEqual(scaled.anchors[0], { x: 50, y: 150, name: "top" });
  assert.deepEqual(scaled.components[0].transform, [2, 0, 0, 2, -50, -50]);
  const rotated = transformGlyph(g, null, rotateAround(90, 0, 0));
  assert.deepEqual(rotated.contours[0].points.map((p) => [p.x, p.y]), [[0, 0], [0, 100], [-100, 100], [-100, 0]]);
  const skewed = transformGlyph(g, new Set([0]), skewAround(45, 0, 0));
  assert.deepEqual(skewed.contours[0].points.map((p) => [p.x, p.y]), [[0, 0], [100, 0], [200, 100], [100, 100]]);
  assert.equal(skewed.anchors, g.anchors);
  const mirrored = transformGlyph(g, null, scaleAround(-1, 1, 50, 0));
  assert.deepEqual(wrongDirections(mirrored), []);
});

test("Tunni points, balancing and harmonizing", () => {
  assert.deepEqual(tunniPoint([0, 0], [0, 50], [50, 100], [100, 100]), [0, 100]);
  assert.equal(tunniPoint([0, 0], [0, -50], [50, 100], [100, 100]), null);
  const curve: Contour = { points: [P(0, 0, "curve", true), P(0, 30, "offcurve"), P(30, 100, "offcurve"), P(100, 100, "curve"), P(100, 0, "line")] };
  const g = with_([curve]);
  assert.equal(tunniLines(g).length, 1);
  const balanced = balanceCurves(g, null).contours[0].points;
  assert.deepEqual([balanced[1].y, 100 - balanced[2].x], [50, 50]);
  const line = tunniLines(g)[0];
  const pulled = dragTunni(g, line, 25, 75).contours[0].points;
  assert.deepEqual([pulled[1].y, pulled[2].x], [15, 65]);
  const pushed = dragTunni(g, line, 0, 100).contours[0].points;
  assert.deepEqual([pushed[1].y, pushed[2].x], [30, 30]);
  const once = balanceCurves(g, null);
  assert.equal(balanceCurves(once, null), once);
  const wave: Contour = { points: [P(0, 0, "curve"), P(0, 100, "offcurve"), P(60, 200, "offcurve"), P(100, 200, "curve", true), P(200, 200, "offcurve"), P(300, 100, "offcurve"), P(300, 0, "curve")] };
  const h = harmonize(with_([wave]), null).contours[0].points[3];
  assert.equal(h.y, 200);
  assert.ok(h.x > 60 && h.x < 200 && h.x !== 100, `moved to ${h.x}`);
});

test("rectangles and ellipses come out closed, counter-clockwise and with smooth curves", () => {
  const r = rectangle(10, 20, 110, 70);
  assert.deepEqual(r.points.map((p) => [p.x, p.y]), [[10, 20], [110, 20], [110, 70], [10, 70]]);
  assert.ok(area(r) > 0);
  const rr = rectangle(0, 0, 200, 100, 20);
  assert.equal(rr.points.filter((p) => p.type === "curve").length, 4);
  assert.equal(rr.points.filter((p) => p.type === "line").length, 4);
  assert.ok(rr.points.filter((p) => p.type !== "offcurve").every((p) => p.smooth));
  assert.ok(area(rr) > 0);
  const pill = rectangle(0, 0, 200, 100, 999);
  assert.equal(pill.points.filter((p) => p.type === "line").length, 2);
  const e = ellipse(0, 0, 200, 100);
  assert.equal(e.points.length, 12);
  assert.deepEqual(e.points.filter((p) => p.type === "curve").map((p) => [p.x, p.y]), [[100, 0], [200, 50], [100, 100], [0, 50]]);
  assert.ok(area(e) > 0);
});

test("the knife splits a closed shape in two and leaves misses alone", () => {
  const g = with_([square(0, 0, 100, 100), square(300, 0, 400, 100)]);
  const cut = cutGlyph(g, [50, -10], [50, 110]);
  assert.equal(cut.contours.length, 3);
  const halves = cut.contours.slice(0, 2).map((c) => c.points.map((p) => p.x));
  assert.equal(cut.contours[2], g.contours[1]);
  assert.deepEqual(halves.map((xs) => [Math.min(...xs), Math.max(...xs)]).sort((a, b) => a[0] - b[0]), [[0, 50], [50, 100]]);
  assert.ok(cut.contours.slice(0, 2).every((c) => area(c) > 0 && Math.abs(area(c) - 5000) < 1));
  assert.equal(cutGlyph(g, [500, -10], [500, 110]), g);
  const ring = with_([square(0, 0, 300, 300), { points: [P(100, 100), P(100, 200), P(200, 200), P(200, 100)] }]);
  const through = cutGlyph(ring, [150, -10], [150, 310]);
  assert.equal(through.contours.length, 2);
  assert.ok(through.contours.every((c) => Math.abs(area(c) - (150 * 300 - 50 * 100)) < 1), through.contours.map(area).join(","));
  const endsInside = cutGlyph(with_([square(0, 0, 100, 100), square(150, 0, 250, 100)]), [50, -10], [50, 110]);
  assert.equal(cutGlyph(with_([square(0, 0, 100, 100), square(150, 0, 250, 100)]), [-10, 50], [200, 50]).contours.length, 3);
  assert.equal(endsInside.contours.length, 3);
  const circle = with_([ellipse(0, 0, 200, 200)]);
  const sliced = cutGlyph(circle, [-10, 100], [210, 100]);
  assert.equal(sliced.contours.length, 2);
  assert.ok(sliced.contours.every((c) => c.points.some((p) => p.type === "curve")));
});

test("measuring a line finds where it crosses the outlines", () => {
  const g = with_([square(0, 0, 100, 100), square(150, 0, 230, 100)]);
  const hits = lineCrossings(g, [-50, 50], [300, 50]);
  assert.deepEqual(hits.map((h) => Math.round(h.x)), [0, 100, 150, 230]);
});

test("cubic outlines become quadratic within tolerance and back", () => {
  const e = ellipse(0, 0, 400, 400);
  const q = cubicToQuadratic(e, 1);
  assert.ok(q.points.every((p) => p.type !== "curve"));
  assert.ok(q.points.some((p) => p.type === "qcurve"));
  assert.ok(segmentsOf(q).every((s) => s.controls.length === 1));
  const ons = q.points.filter((p) => p.type !== "offcurve");
  for (const p of ons) assert.ok(Math.abs(Math.hypot(p.x - 200, p.y - 200) - 200) <= 2, `${p.x},${p.y}`);
  const back = quadraticToCubic(q);
  assert.ok(back.points.every((p) => p.type !== "qcurve"));
  assert.equal(back.points.filter((p) => p.type === "curve").length, q.points.filter((p) => p.type === "qcurve").length);
  const tt: Contour = { points: [P(0, 0, "qcurve"), P(100, 0, "offcurve"), P(200, 100, "offcurve"), P(200, 200, "qcurve"), P(0, 200, "line")] };
  const cubic = quadraticToCubic(tt);
  assert.equal(cubic.points.filter((p) => p.type === "curve").length, 2);
  assert.ok(cubic.points.some((p) => p.x === 150 && p.y === 50 && p.smooth));
  assert.equal(quadraticToCubic(square(0, 0, 1, 1)).points.length, 4);
});

test("snapping prefers points, then lines, then slanted guides", () => {
  const targets = { xs: [0, 500], ys: [0, 500, 700], points: [[100, 100] as const], guides: [{ x: 0, y: 0, angle: 45 }] };
  assert.deepEqual(snap(103, 98, targets, 6), { x: 100, y: 100, lineX: 100, lineY: 100, point: [100, 100], guide: null });
  const line = snap(497, 300, targets, 6);
  assert.equal(line.x, 500);
  assert.equal(line.y, 300);
  assert.equal(line.lineY, null);
  const slant = snap(300, 304, targets, 6);
  assert.ok(Math.abs(slant.x - 302) < 1e-9 && Math.abs(slant.y - 302) < 1e-9);
  assert.equal(snap(250, 350, targets, 6).lineX, null);
});

test("moving keeps decimals exactly and never touches a component's scale", () => {
  const g: GlyphRecord = { ...with_([{ points: [{ ...P(10.25, 0.5), identifier: "id1" } as Point, P(100.75, 0), P(50, 90)] }]), anchors: [{ x: 1.5, y: 2.5, name: "top" }], components: [{ base: "dot", transform: [0.123456789, 0, 0, 1, 10.5, 0] as const }] };
  const moved = transformGlyph(g, null, translate(5, -1));
  assert.deepEqual(moved.contours[0].points[0], { ...g.contours[0].points[0], x: 15.25, y: -0.5 });
  assert.deepEqual(moved.anchors[0], { x: 6.5, y: 1.5, name: "top" });
  assert.deepEqual(moved.components[0].transform, [0.123456789, 0, 0, 1, 15.5, -1]);
});

test("cutting keeps the points it does not touch, with their names and decimals", () => {
  const named = { x: 0.5, y: 0.25, type: "line", smooth: false, name: "corner", identifier: "abc" } as Point;
  const cut = cutGlyph(with_([{ points: [named, P(100, 0), P(100, 100), P(0, 100)] }]), [50, -10], [50, 110]);
  const all = cut.contours.flatMap((c) => c.points);
  assert.equal(all.filter((p) => JSON.stringify(p) === JSON.stringify(named)).length, 1);
});
