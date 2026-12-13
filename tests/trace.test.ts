import { test } from "node:test";
import assert from "node:assert/strict";
import type { Contour } from "../src/core/document/model.ts";
import { contourPolygon, signedArea } from "../src/core/quality.ts";
import { boundaries, despeckle, inkMask, otsu, placementFor, placeTrace, traceBitmap, type Bitmap } from "../src/core/trace.ts";

function paint(width: number, height: number, ink: (x: number, y: number) => boolean, paper = 245, pen = 20): Bitmap {
  const luminance = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) luminance[y * width + x] = ink(x + 0.5, y + 0.5) ? pen : paper;
  return { width, height, luminance };
}

const opts = { threshold: 128, smoothing: 0.5, speckle: 4 };
const place = { scale: 1, x: 0, y: 0 };
const onCurve = (c: Contour) => c.points.filter((p) => p.type !== "offcurve");

test("Otsu finds the gap between paper and ink, and the mask follows it", () => {
  const b = paint(20, 20, (x) => x < 10, 230, 40);
  const t = otsu(b);
  assert.ok(t > 40 && t <= 230, String(t));
  const mask = inkMask(b, t);
  assert.equal(mask.reduce((s, v) => s + v, 0), 200);
  assert.equal(inkMask(b, t, true).reduce((s, v) => s + v, 0), 200);
});

test("specks and pinholes smaller than the limit disappear, larger shapes stay", () => {
  const w = 30;
  const h = 30;
  const b = paint(w, h, (x, y) => (x > 5 && x < 25 && y > 5 && y < 25 && !(x > 15 && x < 16 && y > 15 && y < 16)) || (x > 1 && x < 2 && y > 1 && y < 2));
  const mask = inkMask(b, 128);
  despeckle(mask, w, h, 4);
  assert.equal(mask[1 * w + 1], 0, "a one pixel speck is removed");
  assert.equal(mask[15 * w + 15], 1, "a one pixel hole is filled");
  assert.equal(mask[10 * w + 10], 1);
});

test("a square traces to four corners joined by lines, counter-clockwise in font space", () => {
  const r = traceBitmap(paint(40, 40, (x, y) => x > 10 && x < 30 && y > 10 && y < 30), opts);
  const [c] = placeTrace(r, place);
  assert.equal(r.paths.length, 1);
  assert.deepEqual(new Set(onCurve(c).map((p) => `${p.x},${p.y}`)), new Set(["10,10", "30,10", "30,30", "10,30"]));
  assert.ok(c.points.every((p) => p.type === "line" && !p.smooth));
  assert.ok(signedArea(contourPolygon(c)) > 0);
});

test("a disk traces to a few smooth curves with nodes on the extremes", () => {
  const cx = 100;
  const cy = 100;
  const radius = 70;
  const r = traceBitmap(paint(200, 200, (x, y) => Math.hypot(x - cx, y - cy) <= radius), opts);
  const [c] = placeTrace(r, place);
  const nodes = onCurve(c);
  assert.ok(nodes.length >= 4 && nodes.length <= 8, `node count ${nodes.length}`);
  assert.ok(nodes.every((p) => p.type === "curve" && p.smooth));
  const pts = c.points;
  const near = (x: number, y: number) => pts.some((p) => p.type !== "offcurve" && Math.abs(p.x - x) <= 1 && Math.abs(p.y - y) <= 1);
  assert.ok(near(cx, 200 - (cy - radius)) && near(cx, 200 - (cy + radius)) && near(cx - radius, 100) && near(cx + radius, 100), "a node at each extreme");
  for (const [x, y] of contourPolygon(c)) assert.ok(Math.abs(Math.hypot(x - cx, y - (200 - cy)) - radius) < 1.6, `${x},${y} strays from the circle`);
  assert.ok(signedArea(contourPolygon(c)) > 0);
  const handlesFlat = pts.every((p, i) => {
    if (p.type === "offcurve") return true;
    const prev = pts[(i - 1 + pts.length) % pts.length];
    const next = pts[(i + 1) % pts.length];
    return (prev.x === p.x && next.x === p.x) || (prev.y === p.y && next.y === p.y);
  });
  assert.ok(handlesFlat, "handles at extremes are horizontal or vertical");
});

test("a ring gives an outer contour and a hole running the other way", () => {
  const r = traceBitmap(paint(160, 160, (x, y) => {
    const d = Math.hypot(x - 80, y - 80);
    return d <= 70 && d >= 40;
  }), opts);
  const contours = placeTrace(r, place);
  assert.equal(contours.length, 2);
  const areas = contours.map((c) => signedArea(contourPolygon(c))).sort((a, b) => a - b);
  assert.ok(areas[0] < 0 && areas[1] > 0, String(areas));
});

test("diagonal neighbours stay one shape and two separate blobs stay two", () => {
  const diagonal = new Uint8Array([1, 0, 0, 1]);
  assert.equal(boundaries(diagonal, 2, 2).length, 1);
  const apart = new Uint8Array([1, 0, 1, 0, 0, 0, 1, 0, 1]);
  assert.equal(boundaries(apart, 3, 3).length, 4);
});

test("placement maps the image or the ink onto the font's heights", () => {
  const m = { ascender: 800, descender: -200, capHeight: 700, xHeight: 500, upm: 1000 };
  const result = { height: 500, ink: { x0: 50, y0: 100, x1: 250, y1: 450 } };
  assert.deepEqual(placementFor("image", result, m), { scale: 2, x: 0, y: -200 });
  const cap = placementFor("cap", result, m);
  assert.equal(cap.scale, 2);
  assert.equal(cap.x, -100);
  assert.equal(cap.y, -100);
  const r = traceBitmap(paint(100, 100, (x, y) => x > 20 && x < 60 && y > 30 && y < 90), opts);
  const fit = placementFor("cap", r, m);
  const [c] = placeTrace(r, fit);
  const ys = c.points.map((p) => p.y);
  const xs = c.points.map((p) => p.x);
  assert.equal(Math.min(...ys), 0);
  assert.equal(Math.max(...ys), 700);
  assert.equal(Math.min(...xs), 0);
});

test("an empty or blank image traces to nothing", () => {
  const r = traceBitmap(paint(10, 10, () => false), opts);
  assert.equal(r.paths.length, 0);
  assert.equal(r.ink, null);
});

test("traced scans come out clean: no kinks, no almost-straight lines or handles", async () => {
  const { outlineIssues } = await import("../src/core/quality.ts");
  const shapes: [string, (x: number, y: number) => boolean][] = [
    ["tilted bar", (x, y) => Math.abs((x - 100) * Math.cos(0.03) - (y - 100) * Math.sin(0.03)) < 20 && y > 20 && y < 180],
    ["ring", (x, y) => {
      const d = Math.hypot(x - 100, (y - 100) * 1.2);
      return d < 80 && d > 45;
    }],
    ["d", (x, y) => (x > 120 && x < 145 && y > 15 && y < 185) || (Math.hypot(x - 95, y - 130) < 55 && Math.hypot(x - 95, y - 130) > 30) && x < 135],
  ];
  for (const [name, ink] of shapes) {
    const r = traceBitmap(paint(200, 200, ink), opts);
    const contours = placeTrace(r, { scale: 5, x: 0, y: 0 });
    const glyph = { kind: "glyph" as const, name, width: 1000, height: 0, unicodes: [], contours, components: [], anchors: [], guidelines: [], lib: {} };
    const issues = outlineIssues(glyph).filter((i) => i.kind === "kink" || i.kind === "slanted");
    assert.deepEqual(issues.map((i) => i.kind), [], name);
  }
});
