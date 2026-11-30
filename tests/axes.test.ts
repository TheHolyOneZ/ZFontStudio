import { test } from "node:test";
import assert from "node:assert/strict";
import { formatMap, nextInstanceName, parseMap, rangeProblem, curvePoints, movePointTo, withoutPoint, withPointAt } from "../src/modules/fontinfo/axes.ts";

test("axis mappings read and write as value pairs", () => {
  assert.deepEqual(parseMap("100=20, 400=80; 900:200"), { ok: true, map: [[100, 20], [400, 80], [900, 200]] });
  assert.deepEqual(parseMap("400=80, 100=20"), { ok: true, map: [[100, 20], [400, 80]] });
  assert.deepEqual(parseMap(""), { ok: true, map: [] });
  assert.deepEqual(parseMap("100=20, 100=30"), { ok: false, reason: "order" });
  assert.deepEqual(parseMap("100=80, 400=20"), { ok: false, reason: "order" });
  assert.deepEqual(parseMap("light=20"), { ok: false, reason: "number" });
  assert.equal(formatMap([[100, 20], [400, 80.12345]]), "100=20, 400=80.123");
});

test("ranges and new instance names", () => {
  assert.equal(rangeProblem(100, 400, 900), false);
  assert.equal(rangeProblem(100, 50, 900), true);
  assert.equal(nextInstanceName(["New instance", "New instance 2"], "New instance"), "New instance 3");
  assert.equal(nextInstanceName([], "New instance"), "New instance");
});

test("the mapping curve moves, adds and removes points without ever folding back", () => {
  const axis = { minimum: 100, default: 400, maximum: 900, map: [[100, 20], [400, 90], [900, 190]] as [number, number][] };
  const pts = curvePoints(axis);
  assert.deepEqual(pts, axis.map);
  assert.deepEqual(curvePoints({ ...axis, map: [] }), [[100, 100], [400, 400], [900, 900]]);
  assert.deepEqual(movePointTo(pts, 1, 9999, 9999)[1], [899, 190]);
  assert.deepEqual(movePointTo(pts, 1, -5, -5)[1], [101, 20]);
  assert.deepEqual(movePointTo(pts, 0, 300, 50)[0], [100, 50]);
  assert.deepEqual(withPointAt(pts, 650), [[100, 20], [400, 90], [650, 140], [900, 190]]);
  assert.deepEqual(withPointAt(pts, 50), pts);
  assert.deepEqual(withPointAt(pts, 400), pts);
  assert.deepEqual(withoutPoint(withPointAt(pts, 650), 2), pts);
  assert.deepEqual(withoutPoint(pts, 0), pts);
});
