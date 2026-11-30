import { test } from "node:test";
import assert from "node:assert/strict";
import { keys, parseKey, scopeOf } from "../src/core/document/model.ts";
import { snapshotRecords, type ProjectSnapshot } from "../src/core/document/snapshot.ts";

const snap: ProjectSnapshot = {
  name: "Test Sans",
  path: "/fonts/Test.designspace",
  format: "designspace",
  warnings: [],
  sources: [
    {
      id: "masters/Light.ufo",
      name: "Light",
      path: "/fonts/masters/Light.ufo",
      location: { weight: 0 },
      info: { familyName: { t: "string", v: "Test Sans" } },
      lib: { "com.example.unknown": { t: "data", v: "AAE=" } },
      features: "languagesystem DFLT dflt;",
      groups: { "public.kern1.O": ["O", "D"] },
      kerning: [["public.kern1.O", "V", -30]],
      layers: [
        {
          name: "public.default",
          isDefault: true,
          lib: {},
          glyphs: [{ name: "a/b", width: 500, height: 0, unicodes: [97], contours: [], components: [], anchors: [], guidelines: [], lib: {} }],
        },
        { name: "public.background", isDefault: false, color: "1,0,0,0.5", lib: {}, glyphs: [] },
      ],
    },
  ],
};

test("a snapshot becomes one record per key", () => {
  const records = new Map(snapshotRecords(snap));
  const sid = "masters/Light.ufo";
  assert.equal(records.get(keys.project())?.kind, "project");
  assert.equal(records.get(keys.kern(sid, "public.kern1.O", "V"))?.kind, "kern");
  assert.equal(records.get(keys.group(sid, "public.kern1.O"))?.kind, "group");
  assert.equal(records.get(keys.glyph(sid, "public.default", "a/b"))?.kind, "glyph");
  assert.deepEqual(records.get(keys.lib(sid)), { kind: "lib", value: { "com.example.unknown": { t: "data", v: "AAE=" } } });
  assert.deepEqual(records.get(keys.designspace()), { kind: "designspace", axes: [], instances: [], masters: [{ index: 0, source: sid, name: "Light", location: { weight: 0 } }] });
  assert.equal(records.size, 1 + 1 + 1 + 1 + 1 + 1 + 1 + 1 + 2 + 1);
});

test("axes and instances arrive in one designspace record, and plain UFOs have none", () => {
  const axis = { name: "weight", tag: "wght", minimum: 100, default: 400, maximum: 900, map: [[100, 20], [900, 200]] as const, hidden: false };
  const masters = [{ source: "masters/Light.ufo", layer: "support", name: "Light / support", location: { weight: 60 } }];
  const withAxes = new Map(snapshotRecords({ ...snap, axes: [axis], instances: [{ name: "Medium", location: { weight: 140 } }], masters }));
  assert.deepEqual(withAxes.get(keys.designspace()), { kind: "designspace", axes: [axis], instances: [{ name: "Medium", location: { weight: 140 } }], masters });
  const ufo = new Map(snapshotRecords({ ...snap, format: "ufo" }));
  assert.equal(ufo.has(keys.designspace()), false);
});

test("keys survive slashes and other characters in names", () => {
  const key = keys.glyph("masters/Light.ufo", "public.default", "a/b c%");
  assert.deepEqual(parseKey(key), { kind: "glyph", parts: ["masters/Light.ufo", "public.default", "a/b c%"] });
  assert.ok(key.startsWith(keys.glyphsOf("masters/Light.ufo", "public.default")));
});

test("each glyph gets one undo scope across its layers, everything else is font scope", () => {
  assert.equal(scopeOf(keys.glyph("s", "l", "A")), "glyph:s/A");
  assert.equal(scopeOf(keys.glyph("s", "public.background", "A")), scopeOf(keys.glyph("s", "l", "A")));
  assert.equal(scopeOf(scopeOf(keys.glyph("s", "l", "A"))), "glyph:s/A");
  assert.equal(scopeOf(keys.kern("s", "A", "V")), "font");
  assert.equal(scopeOf(keys.info("s")), "font");
});
