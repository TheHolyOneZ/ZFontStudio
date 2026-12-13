import { test } from "node:test";
import assert from "node:assert/strict";
import type { GlyphRecord, Point } from "../src/core/document/model.ts";
import { backgroundWith, constrainAngle, copyFragment, deleteSelection, expandSelection, fragmentText, moveSelection, nearestPoint, parseFragment, pasteFragment, penAdd, penClose, penContinue, penDrag, penFinish, penStart, pointsInRect, refId, selectAll, transformSelection } from "../src/modules/glyphs/geometry.ts";
import { fit, toFont, toScreen, zoomAt } from "../src/modules/glyphs/view.ts";

const p = (x: number, y: number, type: Point["type"], smooth = false): Point => ({ x, y, type, smooth });

function glyph(points: Point[]): GlyphRecord {
  return { kind: "glyph", name: "o", width: 500, height: 0, unicodes: [], contours: [{ points }], components: [], anchors: [], guidelines: [], lib: {} };
}

const bowl = () =>
  glyph([
    p(0, 0, "line"),
    p(100, 0, "curve", true),
    p(150, 0, "offcurve"),
    p(200, 50, "offcurve"),
    p(200, 100, "curve"),
    p(0, 100, "line"),
  ]);

test("a moved node takes its handles along", () => {
  const g = glyph([p(0, 0, "line"), p(50, 0, "offcurve"), p(100, 50, "offcurve"), p(100, 100, "curve"), p(0, 100, "line")]);
  const moved = moveSelection(g, new Set([refId(0, 3)]), 10, -5);
  assert.deepEqual(
    moved.contours[0].points.map((q) => [q.x, q.y]),
    [
      [0, 0],
      [50, 0],
      [110, 45],
      [110, 95],
      [0, 100],
    ],
  );
  assert.equal(moved.contours[0].points[0], g.contours[0].points[0]);
});

test("untouched contours keep their identity so their drawings can be cached", () => {
  const g: GlyphRecord = { ...bowl(), contours: [...bowl().contours, ...bowl().contours.map((c) => ({ ...c }))] };
  const moved = moveSelection(g, new Set([refId(0, 0)]), 1, 0);
  assert.notEqual(moved.contours[0], g.contours[0]);
  assert.equal(moved.contours[1], g.contours[1]);
});

test("a handle next to a line on a smooth node stays on the line's direction", () => {
  const g = bowl();
  const moved = moveSelection(g, new Set([refId(0, 2)]), 30, 30);
  const h = moved.contours[0].points[2];
  assert.deepEqual([h.x, h.y], [180, 0]);
});

test("dragging one handle of a smooth node turns the other with the same length", () => {
  const g = glyph([p(0, 0, "line"), p(40, 0, "offcurve"), p(100, 40, "offcurve"), p(100, 100, "curve", true), p(100, 160, "offcurve"), p(40, 200, "offcurve"), p(0, 200, "curve")]);
  const moved = moveSelection(g, new Set([refId(0, 2)]), -60, 60);
  const [a, o] = [moved.contours[0].points[3], moved.contours[0].points[4]];
  assert.deepEqual([a.x, a.y], [100, 100]);
  assert.deepEqual([o.x, o.y], [100 + 60, 100]);
});

test("selecting a node also moves both handles exactly once", () => {
  const g = glyph([p(0, 0, "line"), p(40, 0, "offcurve"), p(100, 40, "offcurve"), p(100, 100, "curve", true), p(100, 160, "offcurve"), p(40, 200, "offcurve"), p(0, 200, "curve")]);
  const sel = new Set([refId(0, 3), refId(0, 2)]);
  assert.equal(expandSelection(g, sel).size, 3);
  const moved = moveSelection(g, sel, 5, 5);
  assert.deepEqual(
    [2, 3, 4].map((i) => [moved.contours[0].points[i].x, moved.contours[0].points[i].y]),
    [
      [105, 45],
      [105, 105],
      [105, 165],
    ],
  );
});

test("deleting a curve node merges its neighbours into one segment", () => {
  const g = glyph([p(0, 0, "line"), p(40, 0, "offcurve"), p(100, 40, "offcurve"), p(100, 100, "curve"), p(100, 160, "offcurve"), p(40, 200, "offcurve"), p(0, 200, "curve")]);
  const out = deleteSelection(g, new Set([refId(0, 3)]));
  assert.deepEqual(
    out.contours[0].points.map((q) => q.type),
    ["line", "offcurve", "offcurve", "curve"],
  );
});

test("deleting the handles of a curve turns it into a line", () => {
  const g = glyph([p(0, 0, "line"), p(40, 0, "offcurve"), p(100, 40, "offcurve"), p(100, 100, "curve", true), p(0, 100, "line")]);
  const out = deleteSelection(g, new Set([refId(0, 1), refId(0, 2)]));
  assert.deepEqual(
    out.contours[0].points.map((q) => [q.type, q.smooth]),
    [
      ["line", false],
      ["line", false],
      ["line", false],
    ],
  );
});

test("a contour left with fewer than two nodes disappears", () => {
  const g = glyph([p(0, 0, "line"), p(100, 0, "line"), p(100, 100, "line")]);
  assert.equal(deleteSelection(g, new Set([refId(0, 0), refId(0, 1)])).contours.length, 0);
});

test("marquee and hit testing find points", () => {
  const g = bowl();
  assert.deepEqual(pointsInRect(g, -1, -1, 120, 10), [refId(0, 0), refId(0, 1)]);
  assert.deepEqual(nearestPoint(g, 101, 2, 5), { contour: 0, point: 1 });
  assert.equal(nearestPoint(g, 400, 400, 5), null);
  assert.equal(selectAll(g).length, 6);
});

test("the pen draws lines, a curve from a drag and closes on the first node", () => {
  let g = glyph([]);
  g = { ...g, contours: [] };
  let { glyph: a, pen } = penStart(g, 0, 0);
  ({ glyph: a, pen } = penAdd(a, pen, 100, 0));
  ({ glyph: a, pen } = penAdd(a, pen, 100, 100));
  ({ glyph: a, pen } = penDrag(a, pen, 100, 150));
  const closed = penClose(a, pen);
  assert.deepEqual(
    closed.contours[0].points.map((q) => [q.type, q.x, q.y, q.smooth]),
    [
      ["curve", 0, 0, false],
      ["line", 100, 0, false],
      ["offcurve", 100, 0, false],
      ["offcurve", 100, 50, false],
      ["curve", 100, 100, true],
      ["offcurve", 100, 150, false],
      ["offcurve", 0, 0, false],
    ],
  );
});

test("an open contour with a single node is dropped when the pen finishes", () => {
  const { glyph: a, pen } = penStart({ ...glyph([]), contours: [] }, 10, 10);
  assert.equal(penFinish(a, pen).contours.length, 0);
  const { glyph: b, pen: pen2 } = penAdd(a, pen, 50, 50);
  assert.equal(penFinish(b, pen2).contours[0].points[0].type, "move");
});

test("the viewport maps font units to the screen and back", () => {
  const v = fit(800, 600, { xMin: 0, yMin: -200, xMax: 500, yMax: 800 }, 50);
  const [sx, sy] = toScreen(v, 250, 300);
  assert.deepEqual(toFont(v, sx, sy).map((n) => Math.round(n)), [250, 300]);
  assert.ok(Math.abs(toScreen(v, 0, 800)[1] - 50) < 1e-9);
  const z = zoomAt(v, 2, 400, 300);
  const before = toFont(v, 400, 300);
  const after = toFont(z, 400, 300);
  assert.ok(Math.abs(before[0] - after[0]) < 1e-9 && Math.abs(before[1] - after[1]) < 1e-9);
  assert.equal(z.scale, v.scale * 2);
});

test("a background keeps everything the copy does not replace", () => {
  const back: GlyphRecord = { ...glyph([]), name: "A", anchors: [{ x: 1, y: 2, name: "top" }], guidelines: [{ y: 100 }], note: "keep me", lib: { "com.other.tool": { t: "string", v: "data" } } };
  const front: GlyphRecord = { ...glyph([]), name: "A", width: 777, contours: [{ points: [{ x: 1, y: 1, type: "line", smooth: false }] }] };
  const next = backgroundWith(back, front);
  assert.deepEqual(next, { ...back, width: 777, contours: front.contours, components: front.components });
  const fresh = backgroundWith(undefined, { ...front, unicodes: [0x41], lib: { x: { t: "bool", v: true } } });
  assert.deepEqual([fresh.name, fresh.unicodes, fresh.lib, fresh.contours], ["A", [], {}, front.contours]);
});

test("transforming a selection moves only what is selected, handles along with their point", () => {
  const p = (x: number, y: number, type: "line" | "curve" | "offcurve") => ({ x, y, type, smooth: false });
  const g: GlyphRecord = { ...glyph([]), name: "A", contours: [{ points: [p(0, 0, "curve"), p(0, 10, "offcurve"), p(90, 100, "offcurve"), p(100, 100, "curve"), p(100, 0, "line")] }] };
  const moved = transformSelection(g, new Set(["0:0"]), [1, 0, 0, 1, 2.5, 0]);
  assert.deepEqual(moved.contours[0].points.map((q) => q.x), [2.5, 2.5, 90, 100, 100]);
  const flipped = transformSelection(g, new Set(["0:0", "0:3", "0:4"]), [-1, 0, 0, 1, 100, 0]);
  assert.equal(flipped.contours[0].points.length, 5);
  assert.notDeepEqual(flipped.contours[0].points.map((q) => q.type), g.contours[0].points.map((q) => q.type));
});

const TRI = [p(0, 0, "line"), p(100, 0, "line"), p(100, 100, "line")];

test("copied outlines paste back exactly, and nothing else is accepted", () => {
  const g: GlyphRecord = { ...glyph(TRI), components: [{ base: "b", transform: [1, 0, 0, 1, 5, 6], identifier: "x" }], anchors: [{ x: 1, y: 2, name: "top" }] };
  const all = new Set(["0:0", "k:0", "a:0"]);
  const text = fragmentText(copyFragment(g, all)!);
  const back = parseFragment(text)!;
  assert.deepEqual(back.contours, g.contours);
  const pasted = pasteFragment({ ...glyph(TRI), contours: [] }, back, 10, 0);
  assert.equal(pasted.glyph.contours[0].points[0].x, g.contours[0].points[0].x + 10);
  assert.deepEqual(pasted.glyph.components, [{ base: "b", transform: [1, 0, 0, 1, 15, 6] }]);
  assert.deepEqual([...pasted.selection], ["0:0", "0:1", "0:2", "k:0", "a:0"]);
  assert.equal(pasteFragment(g, back).glyph.anchors.length, 1);
  assert.equal(copyFragment(g, new Set()), null);
  for (const bad of ["", "{}", "<svg/>", '{"format":"zfontstudio-outlines","contours":[{"points":[{"x":"1","y":2,"type":"line"}]}]}', '{"format":"zfontstudio-outlines"']) assert.equal(parseFragment(bad), null, bad);
});

test("handles turn in steps of 45 degrees and the pen picks an open path up at either end", () => {
  assert.deepEqual(constrainAngle(0, 0, 100, 8), [100, 0]);
  assert.deepEqual(constrainAngle(0, 0, 60, 50), [55, 55]);
  const open: GlyphRecord = { ...glyph(TRI), contours: [{ points: [{ x: 0, y: 0, type: "move", smooth: false }, { x: 10, y: 0, type: "line", smooth: false }, { x: 10, y: 10, type: "line", smooth: false }] }] };
  assert.equal(penContinue(open, { contour: 0, point: 1 }), null);
  assert.equal(penContinue(open, { contour: 0, point: 2 })!.glyph, open);
  const turned = penContinue(open, { contour: 0, point: 0 })!.glyph.contours[0].points;
  assert.deepEqual(turned.map((p) => [p.x, p.y, p.type]), [[10, 10, "move"], [10, 0, "line"], [0, 0, "line"]]);
  assert.equal(penContinue(glyph(TRI), { contour: 0, point: 0 }), null);
});
