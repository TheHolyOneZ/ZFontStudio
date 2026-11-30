import { test } from "node:test";
import assert from "node:assert/strict";
import { auditFont, validGlyphName, type AuditCode } from "../src/core/audit.ts";
import { createInterpolation } from "../src/core/designspace.ts";
import { keys, type DocRecord, type GlyphRecord, type PlistDict } from "../src/core/document/model.ts";
import { createStore } from "../src/core/document/store.ts";
import { glyph } from "./fixtures.ts";

const L = "public.default";
const int = (v: number) => ({ t: "integer" as const, v });
const text = (v: string) => ({ t: "string" as const, v });

function source(id: string, info: PlistDict, glyphs: GlyphRecord[], extra: [string, DocRecord][] = []): [string, DocRecord][] {
  return [
    [keys.source(id), { kind: "source", id, name: id, path: `/f/${id}`, location: {}, layers: [L] }],
    [keys.layer(id, L), { kind: "layer", name: L, isDefault: true, lib: {} }],
    [keys.info(id), { kind: "info", fields: info }],
    ...glyphs.map((g): [string, DocRecord] => [keys.glyph(id, L, g.name), g]),
    ...extra,
  ];
}

const codes = (store: ReturnType<typeof createStore>) => auditFont(store, createInterpolation(store)).findings.map((f) => f.code);
const goodInfo: PlistDict = { familyName: text("Test"), styleName: text("Regular"), unitsPerEm: int(1000), ascender: int(750), descender: int(-250) };

test("a clean font has nothing to report", () => {
  const store = createStore();
  const space = { ...glyph("space"), contours: [], unicodes: [0x20] };
  const notdef = glyph(".notdef");
  const closed = (g: GlyphRecord): GlyphRecord => ({ ...g, contours: [{ points: [{ x: 0, y: 0, type: "line", smooth: false }, { x: 100, y: 0, type: "line", smooth: false }, { x: 100, y: 100, type: "line", smooth: false }, { x: 0, y: 100, type: "line", smooth: false }] }] });
  store.replaceAll([[keys.project(), { kind: "project", name: "T", path: "/f/T.ufo", format: "ufo", sources: ["s"], warnings: [] }], ...source("s", goodInfo, [closed(notdef), space, { ...closed(glyph("A")), unicodes: [0x41] }])]);
  const report = auditFont(store, createInterpolation(store));
  assert.deepEqual(report.findings, []);
  assert.equal(report.glyphs, 3);
});

test("each kind of problem in a master is found and the glyphs are named", () => {
  const store = createStore();
  const A = { ...glyph("A"), unicodes: [0x41] };
  const Aalt = { ...glyph("A.alt"), unicodes: [0x41] };
  const acute = { ...glyph("acutecomb"), unicodes: [0x301], width: 300 };
  const empty = { ...glyph("B"), contours: [], unicodes: [0x42] };
  const broken = { ...glyph("C"), unicodes: [0x43], contours: [{ points: [{ x: 0, y: 0, type: "move" as const, smooth: false }, { x: 10, y: 10, type: "line" as const, smooth: false }] }] };
  const ghost = { ...glyph("D"), contours: [], components: [{ base: "nothere", transform: [1, 0, 0, 1, 0, 0] as const }] };
  const loopA = { ...glyph("E"), contours: [], components: [{ base: "F", transform: [1, 0, 0, 1, 0, 0] as const }] };
  const loopB = { ...glyph("F"), contours: [], components: [{ base: "E", transform: [1, 0, 0, 1, 0, 0] as const }] };
  const tall = { ...glyph("G"), contours: [{ points: [{ x: 0, y: 0, type: "line" as const, smooth: false }, { x: 100, y: 0, type: "line" as const, smooth: false }, { x: 100, y: 1200, type: "line" as const, smooth: false }] }] };
  const named = glyph("bad name");
  const info: PlistDict = { familyName: text(" "), unitsPerEm: int(8), ascender: int(-5), descender: int(-250), openTypeOS2WinAscent: int(900), openTypeOS2WinDescent: int(250) };
  store.replaceAll([
    [keys.project(), { kind: "project", name: "T", path: "/f/T.ufo", format: "ufo", sources: ["s"], warnings: [] }],
    ...source("s", info, [A, Aalt, acute, empty, broken, ghost, loopA, loopB, tall, named], [[keys.kern("s", "A", "zzz"), { kind: "kern", first: "A", second: "zzz", value: -20 }]]),
  ]);
  const report = auditFont(store, createInterpolation(store));
  const found = new Set(report.findings.map((f) => f.code));
  for (const code of ["noFamily", "noStyle", "badUpm", "badVertical", "noNotdef", "noSpace", "duplicateUnicode", "badName", "missingComponent", "componentCycle", "openContour", "emptyEncoded", "markWidth", "clipped", "kernMissing"] as AuditCode[]) assert.ok(found.has(code), `missing ${code}`);
  const of = (code: AuditCode) => report.findings.find((f) => f.code === code)?.glyphs;
  assert.deepEqual(of("duplicateUnicode"), ["A", "A.alt"]);
  assert.deepEqual(of("emptyEncoded"), ["B"]);
  assert.deepEqual(of("markWidth"), ["acutecomb"]);
  assert.deepEqual(of("componentCycle"), ["E", "F"]);
  assert.deepEqual(of("clipped"), ["G"]);
  assert.ok(report.errors > 0 && report.findings[0].severity === "error");
});

test("designspace problems: axis ranges, tags, missing default, duplicate and missing Regular instances", () => {
  const store = createStore();
  const g = (name: string) => ({ ...glyph(name), unicodes: [] });
  store.replaceAll([
    [keys.project(), { kind: "project", name: "T", path: "/f/T.designspace", format: "designspace", sources: ["a", "b"], warnings: [] }],
    ...source("a", { ...goodInfo, styleName: text("Thin") }, [g("x")]),
    ...source("b", { ...goodInfo, styleName: text("Black") }, [g("x")]),
    [
      keys.designspace(),
      {
        kind: "designspace",
        axes: [
          { name: "Weight", tag: "wght", minimum: 0, default: 100, maximum: 1000, map: [], hidden: false },
          { name: "Odd", tag: "od", minimum: 0, default: 0, maximum: 1, map: [], hidden: false },
        ],
        masters: [
          { source: "a", name: "Thin", location: { Weight: 100, Odd: 0.5 } },
          { source: "b", name: "Black", location: { Weight: 1000, Odd: 0.5 } },
        ],
        instances: [
          { name: "Bold", styleName: "Bold", location: { Weight: 700 } },
          { name: "Bold", styleName: "Bold", location: { Weight: 750 } },
        ],
      },
    ],
  ]);
  const found = new Set(codes(store));
  for (const code of ["axisRange", "axisTag", "noDefaultMaster", "duplicateInstance", "noRegular"] as AuditCode[]) assert.ok(found.has(code), `missing ${code}`);
});

test("glyph names follow the production name rules", () => {
  for (const ok of ["A", "a.sc", "uni0041", "f_f_i", ".notdef", "one.tf", "a-cy"]) assert.equal(validGlyphName(ok), true, ok);
  for (const bad of ["1a", ".hidden", "a b", "ä", "x".repeat(64)]) assert.equal(validGlyphName(bad), false, bad);
});

test("blank zero-width letters that spell icon names are expected in an icon font", () => {
  const store = createStore();
  const blank = (name: string, u: number, width = 0): GlyphRecord => ({ ...glyph(name), contours: [], unicodes: [u], width });
  const icon = { ...glyph("ok"), unicodes: [0xe000] };
  const lib: DocRecord = { kind: "lib", value: { "com.zfontstudio.icons": { t: "dict", v: { ok: text("ok") } } } };
  store.replaceAll([
    [keys.project(), { kind: "project", name: "T", path: "/f/T.ufo", format: "ufo", sources: ["s"], warnings: [] }],
    ...source("s", goodInfo, [glyph(".notdef"), { ...glyph("space"), contours: [], unicodes: [0x20] }, icon, blank("o", 0x6f), blank("k", 0x6b), blank("x", 0x78), blank("K", 0x4b, 500)], [[keys.lib("s"), lib]]),
  ]);
  const report = auditFont(store, createInterpolation(store));
  assert.deepEqual(report.findings.find((f) => f.code === "emptyEncoded")?.glyphs, ["K", "x"]);
});
