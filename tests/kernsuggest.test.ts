import { test } from "node:test";
import assert from "node:assert/strict";
import type { GlyphRecord } from "../src/core/api.ts";
import { fitRidge, MIN_PAIRS, roundKern, suggestFloor, suggestKerning } from "../src/modules/kerning/suggest.ts";

const P = (x: number, y: number) => ({ x, y, type: "line" as const, smooth: false });
const rect = (x0: number, y0: number, x1: number, y1: number) => ({ points: [P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)] });

function glyph(ch: string, width: number, contours: ReturnType<typeof rect>[]): GlyphRecord {
  return { kind: "glyph", name: ch === "." ? "period" : ch, width, height: 0, unicodes: [ch.codePointAt(0)!], contours, components: [], anchors: [], guidelines: [], lib: {} };
}

const OVERHANG = ["T", "F", "P", "Y"];
const upper = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
const lower = "abcdefghijklmnopqrstuvwxyz".split("");
const glyphs = [
  ...upper.map((c) => (OVERHANG.includes(c) ? glyph(c, 700, [rect(50, 600, 650, 700), rect(80, 0, 180, 600)]) : glyph(c, 700, [rect(50, 0, 650, 700)]))),
  ...lower.map((c) => glyph(c, 500, [rect(50, 0, 450, 500)])),
  glyph(".", 250, [rect(75, 0, 175, 100)]),
];
const straight = ["H", "I", "M", "N", "E", "B", "D", "K", "L", "R", "U", "Z"];

test("the ridge fit recovers a known linear rule", () => {
  const rows = Array.from({ length: 40 }, (_v, i) => {
    const a = (i % 7) - 3;
    const b = Math.floor(i / 7) - 2;
    return { x: [a, b, 1], y: 2 * a - 3 * b + 5 };
  });
  const w = fitRidge(rows, 1e-9);
  assert.ok(Math.abs(w[0] - 2) < 1e-6 && Math.abs(w[1] + 3) < 1e-6 && Math.abs(w[2] - 5) < 1e-6, String(w));
});

test("values are rounded to fives and small ones are dropped", () => {
  assert.equal(suggestFloor(1000), 30);
  assert.equal(suggestFloor(200), 10);
  assert.equal(roundKern(-62, 1000), -60);
  assert.equal(roundKern(-27, 1000), 0);
  assert.equal(roundKern(33, 1000), 35);
});

test("with too few pairs the suggestions ask for more hand kerning first", () => {
  const r = suggestKerning({ upm: 1000, pairs: [["T", "a", -60]], groups: [], glyphs });
  assert.deepEqual(r, { status: "tooFew", pairs: 1, needed: MIN_PAIRS });
});

test("a glyph shaped like the kerned ones gets their kind of value, and reviewed pairs are left alone", () => {
  const pairs: [string, string, number][] = [];
  for (const l of ["T", "F", "P"]) for (const r of lower) pairs.push([l, r, -60]);
  for (const l of straight) for (const r of lower) pairs.push([l, r, 0]);
  const result = suggestKerning({ upm: 1000, pairs, groups: [], glyphs });
  assert.equal(result.status, "ok");
  if (result.status !== "ok") return;
  assert.equal(result.pairs, pairs.length);
  const forY = result.suggestions.filter((s) => s.left === "Y" && lower.includes(s.right));
  assert.equal(forY.length, lower.length);
  for (const s of forY) assert.ok(s.value <= -40 && s.value >= -80, `${s.left}${s.right} ${s.value}`);
  assert.equal(result.suggestions.some((s) => straight.includes(s.left) && lower.includes(s.right)), false);
  assert.equal(result.suggestions.some((s) => ["T", "F", "P"].includes(s.left) && lower.includes(s.right)), false);
});

test("suggestions for glyphs in kerning groups go to the group pair once", () => {
  const pairs: [string, string, number][] = [];
  for (const l of ["T", "F", "P"]) for (const r of lower) pairs.push([l, r, -60]);
  for (const l of straight) for (const r of lower) pairs.push([l, r, 0]);
  const result = suggestKerning({ upm: 1000, pairs, groups: [["public.kern2.round", ["o", "c", "e"]]], glyphs });
  if (result.status !== "ok") return assert.fail("expected suggestions");
  const grouped = result.suggestions.filter((s) => s.first === "Y" && s.second === "public.kern2.round");
  assert.equal(grouped.length, 1);
  assert.equal(result.suggestions.some((s) => s.first === "Y" && ["o", "c", "e"].includes(s.second)), false);
});
