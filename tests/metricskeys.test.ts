import { test } from "node:test";
import assert from "node:assert/strict";
import { applyMetricsKeys, glyphBounds, METRICS_LIB_KEYS, parseMetricsKey, sidebearings, type GlyphRecord, type MetricsSide } from "../src/core/api.ts";
import { glyph } from "./fixtures.ts";

function box(name: string, x0: number, x1: number, width: number, keys: Partial<Record<MetricsSide, string>> = {}, components: GlyphRecord["components"] = []): GlyphRecord {
  const lib: Record<string, { t: "string"; v: string }> = {};
  for (const [side, v] of Object.entries(keys)) lib[METRICS_LIB_KEYS[side as MetricsSide]] = { t: "string", v };
  const contours =
    x1 > x0
      ? [{ points: [{ x: x0, y: 0, type: "line" as const, smooth: false }, { x: x1, y: 0, type: "line" as const, smooth: false }, { x: x1, y: 700, type: "line" as const, smooth: false }, { x: x0, y: 700, type: "line" as const, smooth: false }] }]
      : [];
  return { ...glyph(name, width), contours, components, lib };
}

test("keys parse the Glyphs forms: glyph, opposite side, numbers and arithmetic", () => {
  assert.deepEqual(parseMetricsKey("=H", "left"), { term: { kind: "glyph", name: "H", opposite: false }, op: null, operand: 0 });
  assert.deepEqual(parseMetricsKey("|n", "right"), { term: { kind: "glyph", name: "n", opposite: true }, op: null, operand: 0 });
  assert.deepEqual(parseMetricsKey("=o+10", "left"), { term: { kind: "glyph", name: "o", opposite: false }, op: "+", operand: 10 });
  assert.deepEqual(parseMetricsKey("= o.sc * 1.5", "left"), { term: { kind: "glyph", name: "o.sc", opposite: false }, op: "*", operand: 1.5 });
  assert.deepEqual(parseMetricsKey("=40", "right"), { term: { kind: "number", value: 40 }, op: null, operand: 0 });
  assert.deepEqual(parseMetricsKey("=-12", "left"), { term: { kind: "number", value: -12 }, op: null, operand: 0 });
  assert.deepEqual(parseMetricsKey("=a-b", "left"), { term: { kind: "glyph", name: "a-b", opposite: false }, op: null, operand: 0 });
  assert.equal(parseMetricsKey("=|H", "width"), null);
  assert.equal(parseMetricsKey("=H/0", "left"), null);
  assert.equal(parseMetricsKey("= ", "left"), null);
  assert.equal(parseMetricsKey("=H H", "left"), null);
});

test("sides follow their references, in dependency order, across components", () => {
  const glyphs = new Map<string, GlyphRecord>(
    [
      box("H", 60, 540, 600),
      box("n", 50, 450, 500, { left: "=H", right: "=|H-10" }),
      box("m", 20, 700, 760, { left: "=n", right: "=n" }),
      box("space", 0, 0, 250, { width: "=n*0.5" }),
      box("o", 30, 470, 520, { left: "=40", width: "=H" }),
      box("nacute", 0, 0, 500, {}, [{ base: "n", transform: [1, 0, 0, 1, 0, 0] }]),
    ].map((g) => [g.name, g]),
  );
  const lookup = (n: string) => glyphs.get(n);
  const { updates, problems } = applyMetricsKeys([...glyphs.keys()], lookup);
  assert.deepEqual(problems, []);
  const final = (n: string) => updates.get(n) ?? lookup(n);
  const after = (n: string) => sidebearings(final(n)!, glyphBounds(final(n)!, final));
  assert.deepEqual(after("n"), { left: 60, right: 50 });
  assert.deepEqual(after("m"), { left: 60, right: 50 });
  assert.equal(final("m")!.width, 790);
  assert.equal(final("n")!.width, 510);
  assert.equal(final("space")!.width, 255, "a key sees the new width of the glyph it points at");
  assert.equal(final("o")!.width, 600);
  assert.equal(after("o")!.left, 40);
  assert.equal(updates.has("H"), false);
  assert.equal(updates.has("nacute"), false, "unchanged glyphs are not rewritten");
});

test("broken keys are reported per side and do not stop the others", () => {
  const glyphs = new Map<string, GlyphRecord>(
    [
      box("a", 10, 400, 450, { left: "=b", right: "=Q" }),
      box("b", 10, 400, 450, { left: "=a" }),
      box("c", 10, 400, 450, { left: "=%%", right: "=30" }),
      box("d", 0, 0, 300, { left: "=a" }),
    ].map((g) => [g.name, g]),
  );
  const { updates, problems } = applyMetricsKeys([...glyphs.keys()], (n) => glyphs.get(n));
  const sorted = problems.map((p) => `${p.glyph}.${p.side}:${p.kind}`).sort();
  assert.deepEqual(sorted, ["a.left:cycle", "a.right:missing", "b.left:cycle", "c.left:syntax", "d.left:empty"]);
  const c = updates.get("c")!;
  assert.equal(sidebearings(c, glyphBounds(c, () => undefined))!.right, 30);
});
