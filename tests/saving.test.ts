import { test } from "node:test";
import assert from "node:assert/strict";
import { createStore } from "../src/core/document/store.ts";
import { createHistory } from "../src/core/document/history.ts";
import { createDirtyTracker } from "../src/core/document/dirty.ts";
import { planSave } from "../src/core/document/saveplan.ts";
import { snapshotRecords, type ProjectSnapshot } from "../src/core/document/snapshot.ts";
import { keys, type GlyphRecord } from "../src/core/document/model.ts";
import { createStudio, type RecoveryBackend, type RecoveryPayload, type SaveRequest } from "../src/core/api.ts";
import { contourCommands } from "../src/core/outline.ts";
import { glyph, moved } from "./fixtures.ts";

const t = (key: string) => key;
const { kind: _a, ...plainA } = glyph("A");
const { kind: _b, ...plainB } = glyph("B");

const snapshot: ProjectSnapshot = {
  name: "Fixture",
  path: "/fonts/Fixture.designspace",
  format: "designspace",
  warnings: [],
  sources: [
    {
      id: "Light.ufo",
      name: "Light",
      path: "/fonts/Light.ufo",
      location: { wght: 0 },
      info: { unitsPerEm: { t: "integer", v: 1000 } },
      lib: {},
      features: "",
      groups: { "public.kern1.A": ["A"] },
      kerning: [["public.kern1.A", "V", -20]],
      layers: [{ name: "public.default", isDefault: true, lib: {}, glyphs: [plainA, plainB] }],
    },
  ],
};

const A = keys.glyph("Light.ufo", "public.default", "A");
const B = keys.glyph("Light.ufo", "public.default", "B");

function loaded() {
  const store = createStore();
  store.replaceAll(snapshotRecords(snapshot));
  const history = createHistory(store);
  const dirty = createDirtyTracker(store);
  dirty.reset();
  return { store, history, dirty };
}

test("edits are unsaved until saved, and undoing back to the saved state clears them", () => {
  const { store, history, dirty } = loaded();
  history.transact({ key: "move" }, (tx) => tx.set(A, moved(tx.get<GlyphRecord>(A)!, 5)));
  assert.deepEqual(dirty.keys(), [A]);
  history.undo();
  assert.equal(dirty.count(), 0);
  history.redo();
  dirty.markSaved([A]);
  assert.equal(dirty.count(), 0);
  history.undo();
  assert.deepEqual(dirty.keys(), [A]);
  assert.ok(store.get(A));
});

test("the save plan sends changed glyphs, deleted glyphs and whole kerning and group files", () => {
  const { store, history, dirty } = loaded();
  history.transact({ key: "batch" }, (tx) => {
    tx.set(A, moved(tx.get<GlyphRecord>(A)!, 5));
    tx.delete(B);
    tx.set(keys.kern("Light.ufo", "A", "W"), { kind: "kern", first: "A", second: "W", value: -40 });
  });
  const plan = planSave(store, "/fonts/Fixture.designspace", dirty.keys());
  assert.deepEqual(plan.unsupported, []);
  assert.equal(plan.request.sources.length, 1);
  const src = plan.request.sources[0];
  assert.equal(src.path, "/fonts/Light.ufo");
  assert.deepEqual(
    src.glyphs.map((g) => [g.name, g.glyph === null]),
    [
      ["A", false],
      ["B", true],
    ],
  );
  assert.equal("kind" in src.glyphs[0].glyph!, false);
  assert.deepEqual(src.kerning?.sort(), [
    ["A", "W", -40],
    ["public.kern1.A", "V", -20],
  ]);
  assert.equal(src.groups, undefined);
});

test("changes to designspace sources are refused instead of silently dropped", () => {
  const { store, history, dirty } = loaded();
  history.transact({ key: "rename" }, (tx) => {
    const s = tx.get(keys.source("Light.ufo"))!;
    tx.set(keys.source("Light.ufo"), { ...s, name: "Thin" } as never);
  });
  assert.deepEqual(planSave(store, "/fonts/Fixture.designspace", dirty.keys()).unsupported, [keys.source("Light.ufo")]);
});

test("background glyphs save as glyph changes in their own layer", () => {
  const { store, history, dirty } = loaded();
  const sid = "Light.ufo";
  history.transact({ key: "background" }, (tx) => {
    tx.set(keys.glyph(sid, "public.background", "A"), { kind: "glyph", name: "A", width: 500, height: 0, unicodes: [], contours: [], components: [], anchors: [], guidelines: [], lib: {} });
  });
  const plan = planSave(store, "/fonts/Fixture.designspace", dirty.keys());
  assert.deepEqual(plan.unsupported, []);
  const src = plan.request.sources.find((s) => s.path.endsWith("Light.ufo"))!;
  assert.deepEqual(src.layers, []);
  assert.deepEqual(src.glyphs.map((g) => [g.layer, g.name]), [["public.background", "A"]]);
});

function recoveryStore() {
  const files = new Map<string, RecoveryPayload>();
  const backend: RecoveryBackend = {
    write: async (p, payload) => void files.set(p, payload),
    read: async (p) => files.get(p) ?? null,
    clear: async (p) => void files.delete(p),
  };
  return { files, backend };
}

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

test("saving sends the plan, clears unsaved changes and keeps edits made while saving", async () => {
  const requests: SaveRequest[] = [];
  let release: () => void = () => {};
  const studio = createStudio({
    platform: "linux",
    t,
    projectBackend: {
      pick: async () => null,
      load: async () => snapshot,
      save: (request) => {
        requests.push(request);
        return new Promise((resolve) => {
          release = () => resolve({ written: ["/fonts/Light.ufo/glyphs/A_.glif"], removed: [], backup: null });
        });
      },
    },
  });
  await studio.api.project.openPath("/fonts/Fixture.designspace");
  studio.api.transact({ key: "move" }, (tx) => tx.set(A, moved(tx.get<GlyphRecord>(A)!, 5)));
  const saving = studio.api.project.save();
  assert.equal(studio.api.project.saving(), true);
  studio.api.transact({ key: "move" }, (tx) => tx.set(B, moved(tx.get<GlyphRecord>(B)!, 5)));
  release();
  assert.equal(await saving, true);
  assert.equal(requests[0].sources[0].glyphs[0].name, "A");
  assert.deepEqual(studio.api.project.unsaved.keys(), [B]);
});

test("a failed save keeps everything unsaved and reports why", async () => {
  const studio = createStudio({
    platform: "linux",
    t,
    projectBackend: {
      pick: async () => null,
      load: async () => snapshot,
      save: async () => {
        throw { kind: "notUfo3", path: "/fonts/Light.ufo", version: "2" };
      },
    },
  });
  await studio.api.project.openPath("/fonts/Fixture.designspace");
  studio.api.transact({ key: "move" }, (tx) => tx.set(A, moved(tx.get<GlyphRecord>(A)!, 5)));
  assert.equal(await studio.api.project.save(), false);
  assert.deepEqual(studio.api.project.saveFailure(), { kind: "notUfo3", path: "/fonts/Light.ufo", version: "2" });
  assert.equal(studio.api.project.unsaved.count(), 1);
});

test("unsaved changes are journaled and offered again after a crash", async () => {
  const { files, backend } = recoveryStore();
  const make = () =>
    createStudio({ platform: "linux", t, recoveryBackend: backend, recoveryDelayMs: 0, projectBackend: { pick: async () => null, load: async () => snapshot } });
  const first = make();
  await first.api.project.openPath("/fonts/Fixture.designspace");
  first.api.transact({ key: "move" }, (tx) => tx.set(A, moved(tx.get<GlyphRecord>(A)!, 9)));
  await tick();
  assert.equal(files.get("/fonts/Fixture.designspace")?.records[0][0], A);

  const second = make();
  await second.api.project.openPath("/fonts/Fixture.designspace");
  await tick();
  assert.equal(second.api.project.recovery()?.records.length, 1);
  assert.ok(files.has("/fonts/Fixture.designspace"), "the journal must survive until the user decides");
  assert.equal(second.api.project.restoreRecovery(), true);
  assert.equal(second.api.document.get<GlyphRecord>(A)!.contours[0].points[0].x, 9);
  assert.deepEqual(second.api.project.unsaved.keys(), [A]);
  second.api.history.undo();
  assert.equal(second.api.document.get<GlyphRecord>(A)!.contours[0].points[0].x, 0);
});

test("discarding a recovery removes the journal", async () => {
  const { files, backend } = recoveryStore();
  files.set("/fonts/Fixture.designspace", { format: 1, savedAt: 1, records: [[A, null]] });
  const studio = createStudio({ platform: "linux", t, recoveryBackend: backend, recoveryDelayMs: 0, projectBackend: { pick: async () => null, load: async () => snapshot } });
  await studio.api.project.openPath("/fonts/Fixture.designspace");
  await studio.api.project.discardRecovery();
  assert.equal(studio.api.project.recovery(), null);
  assert.equal(files.has("/fonts/Fixture.designspace"), false);
});

test("opening another font parks unsaved work in its own tab instead of asking to discard", async () => {
  let asked = 0;
  const studio = createStudio({
    platform: "linux",
    t,
    projectBackend: { pick: async () => null, load: async (path) => ({ ...snapshot, path }), confirmDiscard: async () => (asked++, false) },
  });
  await studio.api.project.openPath("/fonts/Fixture.designspace");
  studio.api.transact({ key: "move" }, (tx) => tx.set(A, moved(tx.get<GlyphRecord>(A)!, 5)));
  assert.equal(await studio.api.project.openPath("/fonts/Other.ufo"), true);
  assert.equal(asked, 0, "tabs keep the work, so opening must not ask to discard anything");
  const tabs = studio.api.project.tabs();
  assert.equal(tabs.length, 2);
  assert.equal(tabs[0].path, "/fonts/Fixture.designspace");
  assert.equal(tabs[0].dirty, 1);
  assert.equal(studio.api.project.unsaved.count(), 0);

  studio.api.project.activateTab(tabs[0].id);
  assert.equal(studio.api.project.current()?.path, "/fonts/Fixture.designspace");
  assert.equal(studio.api.project.unsaved.count(), 1);
  assert.equal(studio.api.document.get<GlyphRecord>(A)!.contours[0].points[0].x, 5);
  assert.equal(studio.api.history.canUndo(), true);
});

test("outlines follow UFO point rules", () => {
  const p = (x: number, y: number, type: "line" | "curve" | "qcurve" | "offcurve" | "move") => ({ x, y, type, smooth: false });
  assert.deepEqual(contourCommands({ points: [p(0, 0, "line"), p(50, 0, "offcurve"), p(100, 50, "offcurve"), p(100, 100, "curve")] }), [
    ["M", 0, 0],
    ["C", 50, 0, 100, 50, 100, 100],
    ["L", 0, 0],
    ["Z"],
  ]);
  assert.deepEqual(contourCommands({ points: [p(0, 0, "qcurve"), p(100, 100, "offcurve"), p(200, 100, "offcurve"), p(300, 0, "qcurve")] }), [
    ["M", 0, 0],
    ["Q", 100, 100, 150, 100],
    ["Q", 200, 100, 300, 0],
    ["L", 0, 0],
    ["Z"],
  ]);
  assert.deepEqual(contourCommands({ points: [p(0, 0, "move"), p(10, 10, "line")] }), [
    ["M", 0, 0],
    ["L", 10, 10],
  ]);
});

test("an edited designspace record is saved as a designspace edit with the original indexes", async () => {
  const { createStudio } = await import("../src/core/api.ts");
  const snap = {
    name: "F",
    path: "/f/F.designspace",
    format: "designspace" as const,
    warnings: [],
    axes: [{ name: "Weight", tag: "wght", minimum: 100, default: 400, maximum: 900, map: [] as [number, number][], hidden: false }],
    instances: [{ index: 0, name: "Medium", styleName: "Medium", location: { Weight: 500 } }],
    masters: [
      { index: 1, source: "R.ufo", name: "Regular", location: { Weight: 400 } },
      { index: 2, source: "B.ufo", name: "Bold", location: { Weight: 900 } },
    ],
    sources: ["R.ufo", "B.ufo"].map((id, i) => ({
      id,
      name: id,
      path: `/f/${id}`,
      location: { Weight: [400, 900][i] },
      info: {},
      lib: {},
      features: "",
      groups: {},
      kerning: [],
      layers: [{ name: "public.default", isDefault: true, lib: {}, glyphs: [] }],
    })),
  };
  const saved: unknown[] = [];
  const studio = createStudio({
    platform: "linux",
    t: (k: string) => k,
    projectBackend: { pick: async () => null, load: async () => snap, save: async (r) => (saved.push(r), { written: [], removed: [], backup: null }) },
  });
  await studio.api.project.openPath(snap.path);
  const key = studio.api.keys.designspace();
  studio.api.transact({ key: "instances" }, (tx) => {
    const ds = tx.get<import("../src/core/api.ts").DesignspaceRecord>(key)!;
    tx.set(key, { ...ds, instances: [...ds.instances, { name: "Black", styleName: "Black", location: { Weight: 900 } }] });
  });
  assert.equal(await studio.api.project.save(), true);
  const request = saved[0] as { sources: unknown[]; designspace: { masters: unknown[]; instances: { index?: number; name: string }[] } };
  assert.deepEqual(request.sources, []);
  assert.deepEqual(request.designspace.masters, [
    { index: 1, filename: "R.ufo", styleName: "Regular", location: { Weight: 400 } },
    { index: 2, filename: "B.ufo", styleName: "Bold", location: { Weight: 900 } },
  ]);
  assert.deepEqual(request.designspace.instances.map((i) => [i.index, i.name]), [[0, "Medium"], [undefined, "Black"]]);
  assert.equal(studio.api.project.unsaved.count(), 0);
});
