import { test } from "node:test";
import assert from "node:assert/strict";
import { createStudio, isBlocking, type AxisRecord, type GlyphRecord } from "../src/core/api.ts";
import type { ProjectSnapshot } from "../src/core/document/snapshot.ts";
import { glyph } from "./fixtures.ts";

const t = (k: string) => k;
const axis: AxisRecord = { name: "Weight", tag: "wght", minimum: 100, default: 400, maximum: 900, map: [[100, 20], [400, 80], [900, 200]], hidden: false };
const box = (name: string, w: number, extra: Partial<GlyphRecord> = {}) => {
  const { kind: _k, ...g } = glyph(name, w);
  return { ...g, contours: [{ points: [0, 1, 2, 3].map((i) => ({ x: i === 1 || i === 2 ? w : 0, y: i >= 2 ? 700 : 0, type: "line" as const, smooth: false })) }], ...extra };
};

function snapshot(glyphsFor: (i: number) => ReturnType<typeof box>[]): ProjectSnapshot {
  return {
    name: "Fixture",
    path: "/fonts/Fixture.designspace",
    format: "designspace",
    warnings: [],
    axes: [axis],
    instances: [{ name: "Semibold", location: { Weight: 140 } }],
    sources: [
      { id: "Light.ufo", w: 20 },
      { id: "Regular.ufo", w: 80 },
      { id: "Bold.ufo", w: 200 },
    ].map((s, i) => ({
      id: s.id,
      name: s.id.replace(".ufo", ""),
      path: `/fonts/${s.id}`,
      location: { Weight: s.w },
      info: {},
      lib: {},
      features: "",
      groups: {},
      kerning: [["A", "V", [-40, -60, -100][i]] as const],
      layers: [{ name: "public.default", isDefault: true, lib: {}, glyphs: glyphsFor(i) }],
    })),
  };
}

async function open(snap: ProjectSnapshot) {
  const studio = createStudio({ platform: "linux", t, projectBackend: { pick: async () => null, load: async () => snap } });
  await studio.api.project.openPath(snap.path);
  return studio.api;
}

test("the master space finds the default master through the axis map and interpolates in design space", async () => {
  const api = await open(snapshot((i) => [box("A", [300, 400, 600][i]), box("V", 500)]));
  const space = api.interpolation.space();
  assert.ok(typeof space !== "string");
  assert.equal(space.defaultIndex, 1);
  assert.deepEqual(space.normalized, [{ Weight: -1 }, { Weight: 0 }, { Weight: 1 }]);
  assert.equal(api.interpolation.glyph("A", { Weight: 80 })?.width, 400);
  assert.equal(api.interpolation.glyph("A", { Weight: 140 })?.width, 500);
  assert.equal(api.interpolation.glyph("A", { Weight: 50 })?.width, 350);
  assert.equal(api.interpolation.userToDesign(axis, 650), 140);
  assert.equal(api.interpolation.designToUser(axis, 140), 650);
  assert.equal(api.interpolation.kern("A", "V", { Weight: 140 }, (sid) => api.glyphs.kerning(sid)), -80);
});

test("an edit to a master shows up in the next interpolation", async () => {
  const api = await open(snapshot((i) => [box("A", [300, 400, 600][i])]));
  assert.equal(api.interpolation.glyph("A", { Weight: 140 })?.width, 500);
  const key = api.keys.glyph("Bold.ufo", "public.default", "A");
  api.transact({ key: "widen" }, (tx) => tx.set(key, { ...tx.get<GlyphRecord>(key)!, width: 800 }));
  assert.equal(api.interpolation.glyph("A", { Weight: 140 })?.width, 600);
});

test("sparse masters interpolate from the masters that have the glyph, and broken glyphs fall back to the default master", async () => {
  const api = await open(snapshot((i) => [...(i === 2 ? [] : [box("A", [300, 400, 600][i])]), i === 2 ? { ...box("B", 999), contours: [] } : box("B", [300, 400, 600][i])]));
  assert.equal(api.interpolation.glyph("A", { Weight: 50 })?.width, 350);
  assert.equal(api.interpolation.glyph("A", { Weight: 140 })?.width, 400);
  assert.deepEqual(api.interpolation.problems("A").map((p) => [p.kind, p.master]), [["missing", 2]]);
  assert.ok(api.interpolation.problems("B").some(isBlocking));
  assert.equal(api.interpolation.glyph("B", { Weight: 140 })?.width, 400);
});

test("a family without a master on the default location says so", async () => {
  const snap = snapshot((i) => [box("A", 300 + i)]);
  const api = await open({ ...snap, sources: [snap.sources[0], snap.sources[2]] });
  assert.equal(api.interpolation.space(), "noDefault");
  const ufo = await open({ ...snap, format: "ufo", sources: [snap.sources[1]] });
  assert.equal(ufo.interpolation.space(), "single");
  assert.equal(ufo.interpolation.glyph("A", {})?.width, 301);
});

test("a layer inside a master's UFO joins the model as a master of its own", async () => {
  const snap = snapshot((i) => [box("A", [300, 400, 600][i])]);
  const light = snap.sources[0];
  const withSupport: ProjectSnapshot = {
    ...snap,
    sources: [{ ...light, layers: [...light.layers, { name: "support", isDefault: false, lib: {}, glyphs: [box("A", 1000)] }] }, snap.sources[1], snap.sources[2]],
    masters: [
      ...snap.sources.map((s) => ({ source: s.id, name: s.name, location: s.location })),
      { source: "Light.ufo", layer: "support", name: "Light / support", location: { Weight: 140 } },
    ],
  };
  const api = await open(withSupport);
  const space = api.interpolation.space();
  assert.ok(typeof space !== "string");
  assert.deepEqual(space.layers, ["public.default", "public.default", "public.default", "support"]);
  assert.equal(space.names[3], "Light / support");
  assert.equal(api.interpolation.glyph("A", { Weight: 140 })?.width, 1000);
  assert.equal(api.interpolation.glyph("A", { Weight: 170 })?.width, 800);
  assert.deepEqual(api.project.current()?.sources, ["Light.ufo", "Regular.ufo", "Bold.ufo"]);
});

test("kerning comes from whole masters only, never twice from a layer inside one", async () => {
  const snap = snapshot((i) => [box("A", [300, 400, 600][i]), box("V", 500)]);
  const light = snap.sources[0];
  const api = await open({
    ...snap,
    sources: [{ ...light, layers: [...light.layers, { name: "support", isDefault: false, lib: {}, glyphs: [box("A", 1000)] }] }, snap.sources[1], snap.sources[2]],
    masters: [...snap.sources.map((s, index) => ({ index, source: s.id, name: s.name, location: s.location })), { index: 3, source: "Light.ufo", layer: "support", name: "Light / support", location: { Weight: 140 } }],
  });
  assert.equal(api.interpolation.kern("A", "V", { Weight: 140 }, (sid) => api.glyphs.kerning(sid)), -80);
  assert.deepEqual(api.interpolation.fullMasterWeights({ Weight: 140 }).map((w) => [w.source, w.weight]), [["Light.ufo", 0], ["Regular.ufo", 0.5], ["Bold.ufo", 0.5]]);
});
