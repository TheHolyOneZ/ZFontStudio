import { test } from "node:test";
import assert from "node:assert/strict";
import { bandsFor, inkProfile, pairGap, type GlyphRecord, type PathCommand } from "../src/core/api.ts";
import { auditKerning, tinyThreshold } from "../src/modules/kerning/audit.ts";

const P = (x: number, y: number) => ({ x, y, type: "line" as const, smooth: false });

function shape(name: string, width: number, points: [number, number][], extra: Partial<GlyphRecord> = {}): GlyphRecord {
  return { kind: "glyph", name, width, height: 0, unicodes: [], contours: [{ points: points.map(([x, y]) => P(x, y)) }], components: [], anchors: [], guidelines: [], lib: {}, ...extra };
}

const box = (name: string, width: number, x0: number, x1: number, y0 = 0, y1 = 700) =>
  shape(name, width, [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ]);

test("an ink profile holds the outermost ink of each band, slants and curves included", () => {
  const bands = bandsFor(-100, 800, 5);
  const square: PathCommand[] = [["M", 50, 0], ["L", 450, 0], ["L", 450, 700], ["L", 50, 700], ["Z"]];
  const p = inkProfile(square, bands);
  const at = (y: number) => Math.floor((y - bands.yMin) / bands.step);
  assert.equal(p.left[at(300)], 50);
  assert.equal(p.right[at(300)], 450);
  assert.ok(Number.isNaN(p.left[at(-50)]));
  const slant: PathCommand[] = [["M", 0, 0], ["L", 100, 0], ["L", 400, 600], ["L", 300, 600], ["Z"]];
  const s = inkProfile(slant, bands);
  assert.equal(s.left[at(300)], 150);
  assert.equal(s.right[at(300)], 252.5);
  const round: PathCommand[] = [["M", 0, 300], ["C", 0, 466, 134, 600, 300, 600], ["C", 466, 600, 600, 466, 600, 300], ["C", 600, 134, 466, 0, 300, 0], ["C", 134, 0, 0, 134, 0, 300], ["Z"]];
  const r = inkProfile(round, bands);
  assert.ok(Math.abs(r.right[at(300)] - 600) < 0.5);
  assert.ok(Math.abs(r.left[at(300)]) < 0.5);
});

test("the gap between two glyphs is the narrowest white space on any band, kerning applied", () => {
  const bands = bandsFor(0, 700, 5);
  const square: PathCommand[] = [["M", 50, 0], ["L", 450, 0], ["L", 450, 700], ["L", 50, 700], ["Z"]];
  const p = inkProfile(square, bands);
  assert.equal(pairGap(p, 500, p, 0), 100);
  assert.equal(pairGap(p, 500, p, -140), -40);
  const high: PathCommand[] = [["M", 0, 600], ["L", 100, 600], ["L", 100, 700], ["L", 0, 700], ["Z"]];
  const low: PathCommand[] = [["M", 0, 0], ["L", 100, 0], ["L", 100, 100], ["L", 0, 100], ["Z"]];
  assert.equal(pairGap(inkProfile(high, bands), 100, inkProfile(low, bands), -500), null);
});

test("the audit finds collisions, missing names, redundant and tiny pairs, and glyphs in two groups", () => {
  const glyphs = [box("T", 600, 0, 600, 600, 700), shape("T.stem", 600, []), box("o", 500, 50, 450, 0, 500), box("oacute", 500, 50, 450, 0, 760), box("H", 700, 80, 620), box("I", 300, 80, 220)];
  const result = auditKerning({
    upm: 1000,
    groups: [
      ["public.kern1.T", ["T"]],
      ["public.kern2.o", ["o", "oacute"]],
      ["public.kern2.round", ["o"]],
      ["public.kern1.empty", ["nothing"]],
    ],
    pairs: [
      ["public.kern1.T", "public.kern2.o", -120],
      ["T", "oacute", -120],
      ["H", "I", 3],
      ["H", "H", -200],
      ["X", "o", -20],
      ["public.kern1.empty", "o", -10],
      ["I", "I", 0],
    ],
    glyphs,
  });
  const by = (kind: string) => result.findings.filter((f) => f.kind === kind).map((f) => `${f.first}|${f.second}`);
  assert.deepEqual(by("redundant").sort(), ["I|I", "T|oacute"]);
  assert.deepEqual(by("tiny"), ["H|I"]);
  assert.deepEqual(by("missing").sort(), ["X|o", "public.kern1.empty|o"]);
  assert.deepEqual(by("conflict"), ["|o"]);
  const collisions = result.findings.filter((f) => f.kind === "collision");
  assert.deepEqual(collisions.map((f) => [`${f.first}|${f.second}`, f.gap, f.count]), [
    ["T|oacute", -70, 1],
    ["H|H", -40, 1],
  ]);
  assert.equal(result.findings.some((f) => f.kind === "collision" && f.first.startsWith("public.kern1.T")), false);
  assert.equal(result.pairs, 7);
});

test("an exception that only trims a big group value is not tiny, and the threshold follows the em size", () => {
  const glyphs = [box("A", 600, 0, 600), box("V", 600, 0, 600), box("W", 800, 0, 800)];
  const result = auditKerning({
    upm: 2048,
    groups: [
      ["public.kern1.A", ["A"]],
      ["public.kern2.V", ["V", "W"]],
    ],
    pairs: [
      ["public.kern1.A", "public.kern2.V", -80],
      ["A", "V", -2],
    ],
    glyphs,
  });
  assert.deepEqual(result.findings.filter((f) => f.kind === "tiny" || f.kind === "redundant"), []);
  assert.equal(tinyThreshold(2048), 10);
  assert.equal(tinyThreshold(200), 2);
});
