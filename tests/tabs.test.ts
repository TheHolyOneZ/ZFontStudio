import { test } from "node:test";
import assert from "node:assert/strict";
import { createStudio, type ProjectBackend, type RecoveryBackend, type RecoveryPayload, type SaveSummary } from "../src/core/api.ts";
import type { ProjectSnapshot } from "../src/core/document/snapshot.ts";
import type { GlyphRecord } from "../src/core/document/model.ts";
import { glyph, moved } from "./fixtures.ts";
import { CONTEXT_SETTING, parseContextMap, savedContext, setContext, withContext } from "../src/modules/glyphs/context.ts";

const t = (key: string) => key;

function snap(name: string, path: string): ProjectSnapshot {
  const { kind: _kind, ...plain } = glyph("A");
  return {
    name,
    path,
    format: "ufo",
    warnings: [],
    sources: [
      {
        id: "default",
        name: "Regular",
        path,
        location: {},
        info: {},
        lib: {},
        features: "",
        groups: {},
        kerning: [],
        layers: [{ name: "public.default", isDefault: true, lib: {}, glyphs: [plain] }],
      },
    ],
  };
}

function backend(confirmDiscard?: (unsaved: number) => Promise<boolean>): ProjectBackend {
  return {
    pick: async () => null,
    load: async (p) => snap((p.split(/[\\/]/).pop() ?? p).replace(/\.[^.]+$/, ""), p),
    ...(confirmDiscard ? { confirmDiscard } : {}),
  };
}

const A_PATH = "/tmp/Alpha.ufo";
const B_PATH = "/tmp/Beta.ufo";
const A_KEY = "glyph:default/public.default/A";

function editA(studio: ReturnType<typeof createStudio>) {
  studio.api.transact({ key: "move" }, (tx) => tx.set(A_KEY, moved(tx.get<GlyphRecord>(A_KEY)!, 4)));
}

test("opening a second project keeps the first as a tab with its edits and history", async () => {
  const studio = createStudio({ platform: "linux", t, projectBackend: backend() });
  assert.equal(await studio.api.project.openPath(A_PATH), true);
  editA(studio);
  assert.equal(studio.api.project.unsaved.count(), 1);

  assert.equal(await studio.api.project.openPath(B_PATH), true);
  const tabs = studio.api.project.tabs();
  assert.equal(tabs.length, 2);
  assert.deepEqual(tabs.map((tab) => tab.name), ["Alpha", "Beta"]);
  assert.deepEqual(tabs.map((tab) => tab.dirty), [1, 0]);
  assert.equal(studio.api.project.current()?.name, "Beta");
  assert.equal(studio.api.project.unsaved.count(), 0);
  assert.equal(studio.api.document.get<GlyphRecord>(A_KEY)?.contours[0].points[0].x, 0);

  studio.api.project.activateTab(tabs[0].id);
  assert.equal(studio.api.project.current()?.name, "Alpha");
  assert.equal(studio.api.project.unsaved.count(), 1);
  assert.equal(studio.api.history.canUndo(), true);
  assert.equal(studio.api.document.get<GlyphRecord>(A_KEY)?.contours[0].points[0].x, 4);

  studio.api.project.activateTab(tabs[1].id);
  assert.equal(studio.api.history.canUndo(), false);
  studio.api.project.activateTab(tabs[0].id);
  assert.equal(studio.api.history.canUndo(), true);
});

test("opening the same path again activates the existing tab instead of duplicating it", async () => {
  const studio = createStudio({ platform: "linux", t, projectBackend: backend() });
  await studio.api.project.openPath(A_PATH);
  await studio.api.project.openPath(B_PATH);
  assert.equal(await studio.api.project.openPath(A_PATH), true);
  assert.equal(studio.api.project.tabs().length, 2);
  assert.equal(studio.api.project.current()?.name, "Alpha");
  assert.equal(studio.api.project.tabs()[0].id, studio.api.project.activeTab());
});

test("closing the active tab switches to a neighbour; the last close returns to the start state", async () => {
  const studio = createStudio({ platform: "linux", t, projectBackend: backend() });
  await studio.api.project.openPath(A_PATH);
  await studio.api.project.openPath(B_PATH);
  const active = studio.api.project.activeTab();
  assert.ok(active);
  assert.equal(await studio.api.project.closeTab(active), true);
  assert.equal(studio.api.project.tabs().length, 1);
  assert.equal(studio.api.project.current()?.name, "Alpha");
  assert.equal(studio.api.project.tabs()[0].id, studio.api.project.activeTab());

  assert.equal(await studio.api.project.closeTab(studio.api.project.activeTab()!), true);
  assert.deepEqual(studio.api.project.tabs(), []);
  assert.equal(studio.api.project.activeTab(), null);
  assert.equal(studio.api.project.current(), undefined);
  assert.equal(studio.api.document.size(), 0);
  assert.equal(studio.api.project.unsaved.count(), 0);
});

test("closing a dirty tab asks before discarding and keeps the tab when refused", async () => {
  let allow = false;
  const studio = createStudio({ platform: "linux", t, projectBackend: backend(async () => allow) });
  await studio.api.project.openPath(A_PATH);
  editA(studio);
  const id = studio.api.project.activeTab()!;
  assert.equal(await studio.api.project.closeTab(id), false);
  assert.equal(studio.api.project.tabs().length, 1);
  assert.equal(studio.api.project.current()?.name, "Alpha");
  allow = true;
  assert.equal(await studio.api.project.closeTab(id), true);
  assert.equal(studio.api.project.tabs().length, 0);
});

test("closing a background tab leaves the active session untouched", async () => {
  const studio = createStudio({ platform: "linux", t, projectBackend: backend() });
  await studio.api.project.openPath(A_PATH);
  await studio.api.project.openPath(B_PATH);
  studio.api.transact({ key: "move" }, (tx) => tx.set(A_KEY, moved(tx.get<GlyphRecord>(A_KEY)!, 4)));
  const tabs = studio.api.project.tabs();
  const background = tabs.find((tab) => tab.id !== studio.api.project.activeTab())!;
  assert.equal(await studio.api.project.closeTab(background.id), true);
  assert.equal(studio.api.project.tabs().length, 1);
  assert.equal(studio.api.project.current()?.name, "Beta");
  assert.equal(studio.api.project.unsaved.count(), 1);
  assert.equal(studio.api.history.canUndo(), true);
});

test("each tab remembers its own view and a new font opens on the default one", async () => {
  const studio = createStudio({ platform: "linux", t, projectBackend: backend() });
  const blank = () => null;
  studio.registry.register({
    id: "views",
    name: "module.history",
    modes: ["designer"],
    contributes: {
      views: [
        { id: "v.font", title: "view.text", component: blank, order: 1 },
        { id: "v.glyph", title: "view.glyph", component: blank, order: 2 },
      ],
    },
  });
  const { api } = studio;
  assert.equal(await api.project.openPath(A_PATH), true);
  api.view.set("v.glyph");
  assert.equal(api.activeView()?.id, "v.glyph");

  assert.equal(await api.project.openPath(B_PATH), true);
  assert.equal(api.activeView()?.id, "v.font", "a freshly opened font starts on the default view");

  const [alpha, beta] = api.project.tabs();
  api.project.activateTab(alpha.id);
  assert.equal(api.activeView()?.id, "v.glyph", "the first tab keeps the view it was left on");
  api.project.activateTab(beta.id);
  assert.equal(api.activeView()?.id, "v.font", "the second tab keeps its own view");
});

test("before/after context text is remembered per font tab", async () => {
  const studio = createStudio({ platform: "linux", t, projectBackend: backend() });
  studio.api.settings.define([{ id: CONTEXT_SETTING, type: "string", default: "{}" }]);
  assert.equal(await studio.api.project.openPath(A_PATH), true);
  setContext(studio.api, { before: "jkl" });
  setContext(studio.api, { after: "pqr" });
  assert.equal(await studio.api.project.openPath(B_PATH), true);
  const [alpha, beta] = studio.api.project.tabs();
  assert.deepEqual(savedContext(studio.api), { before: "", after: "" }, "Beta starts without context text");
  studio.api.project.activateTab(alpha.id);
  assert.deepEqual(savedContext(studio.api), { before: "jkl", after: "pqr" }, "Alpha remembers its own text");
  assert.equal(savedContext(studio.api), savedContext(studio.api), "the same object comes back while nothing changes");
  studio.api.project.activateTab(beta.id);
  assert.deepEqual(savedContext(studio.api), { before: "", after: "" }, "Beta still has none");
  studio.api.project.activateTab(alpha.id);
  setContext(studio.api, { before: "", after: "" });
  assert.equal(studio.api.settings.get<string>(CONTEXT_SETTING), "{}", "clearing both fields drops the entry");
});

test("the stored context text survives bad values", () => {
  assert.equal(parseContextMap("").size, 0);
  assert.equal(parseContextMap("not json").size, 0);
  assert.equal(parseContextMap("[[\"/a.ufo\", {\"before\": \"x\"}]]").size, 0);
  const map = parseContextMap(JSON.stringify({ "/a.ufo": { before: "nn", after: 5 }, "/b.ufo": { before: "", after: "" }, "/c.ufo": null, "": { before: "x" } }));
  assert.deepEqual([...map], [["/a.ufo", { before: "nn", after: "" }]]);
  assert.equal(withContext(map, "/b.ufo", { before: "HH", after: "OO" }), JSON.stringify({ "/a.ufo": { before: "nn", after: "" }, "/b.ufo": { before: "HH", after: "OO" } }));
  assert.equal(withContext(map, "/a.ufo", { before: "", after: "" }), "{}");
});

interface Disk {
  x: number;
}

function movable(disk: Disk): ProjectBackend {
  const load = async (path: string) => {
    const base = snap(path, path);
    const { kind: _kind, ...shifted } = moved(glyph("A"), disk.x);
    return { ...base, sources: [{ ...base.sources[0], layers: [{ name: "public.default", isDefault: true, lib: {}, glyphs: [shifted] }] }] };
  };
  return { pick: async () => null, load };
}

const xOf = (studio: ReturnType<typeof createStudio>) => studio.api.document.get<GlyphRecord>(A_KEY)!.contours[0].points[0].x;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function journal() {
  const files = new Map<string, RecoveryPayload>();
  const recoveryBackend: RecoveryBackend = {
    read: async (path) => files.get(path) ?? null,
    write: async (path, payload) => void files.set(path, payload),
    clear: async (path) => void files.delete(path),
  };
  return { files, recoveryBackend };
}

const journaledX = (payload: RecoveryPayload | undefined) => (payload?.records[0]?.[1] as GlyphRecord | undefined)?.contours[0].points[0].x;

test("restoring a backup loads the restored font into its tab", async () => {
  const disk = { x: 0 };
  const studio = createStudio({
    platform: "linux",
    t,
    projectBackend: movable(disk),
    backupBackend: { list: async () => [], restore: async () => (disk.x = 50) },
  });
  await studio.api.project.openPath(A_PATH);
  editA(studio);
  assert.equal(await studio.api.project.restoreBackup("one"), true);
  assert.equal(xOf(studio), 50);
  assert.equal(studio.api.project.tabs().length, 1);
  assert.equal(studio.api.project.unsaved.count(), 0);
  assert.equal(studio.api.history.canUndo(), false);
});

test("a background tab can be reloaded without leaving the active one", async () => {
  const disk = { x: 0 };
  const studio = createStudio({ platform: "linux", t, projectBackend: movable(disk) });
  await studio.api.project.openPath(A_PATH);
  await studio.api.project.openPath(B_PATH);
  disk.x = 50;
  const [alpha, beta] = studio.api.project.tabs();
  assert.equal(await studio.api.project.reload(alpha.id), true);
  assert.equal(studio.api.project.activeTab(), beta.id);
  assert.equal(xOf(studio), 0);
  studio.api.project.activateTab(alpha.id);
  assert.equal(xOf(studio), 50);
  assert.equal(studio.api.project.unsaved.count(), 0);
});

test("a font opened through a file inside it stays one tab", async () => {
  const studio = createStudio({ platform: "linux", t, projectBackend: { pick: async () => null, load: async () => snap("Alpha", A_PATH) } });
  await studio.api.project.openPath(A_PATH);
  editA(studio);
  assert.equal(await studio.api.project.openPath(`${A_PATH}/metainfo.plist`), true);
  assert.equal(studio.api.project.tabs().length, 1);
  assert.equal(studio.api.project.unsaved.count(), 1);
});

test("leaving a tab writes its recovery journal at once, closing it unsaved removes the journal", async () => {
  const { files, recoveryBackend } = journal();
  const studio = createStudio({ platform: "linux", t, projectBackend: backend(async () => true), recoveryBackend, recoveryDelayMs: 60_000 });
  await studio.api.project.openPath(A_PATH);
  editA(studio);
  await studio.api.project.openPath(B_PATH);
  assert.equal(journaledX(files.get(A_PATH)), 4);
  assert.equal(await studio.api.project.closeTab(studio.api.project.tabs()[0].id), true);
  assert.equal(files.has(A_PATH), false);
  assert.equal(studio.api.project.current()?.name, "Beta");
});

test("later edits to a glyph that is already unsaved reach the journal too", async () => {
  const { files, recoveryBackend } = journal();
  const studio = createStudio({ platform: "linux", t, projectBackend: backend(), recoveryBackend, recoveryDelayMs: 5 });
  await studio.api.project.openPath(A_PATH);
  editA(studio);
  await pause(30);
  assert.equal(journaledX(files.get(A_PATH)), 4);
  editA(studio);
  await pause(30);
  assert.equal(journaledX(files.get(A_PATH)), 8);
});

test("a save that ends after switching tabs settles in the font it belongs to", async () => {
  const pending: { done: () => void; fail: (e: unknown) => void }[] = [];
  const save = () => new Promise<SaveSummary>((resolve, reject) => pending.push({ done: () => resolve({ written: [], removed: [], backup: null }), fail: reject }));
  const studio = createStudio({ platform: "linux", t, projectBackend: { ...backend(), save } });
  await studio.api.project.openPath(A_PATH);
  await studio.api.project.openPath(B_PATH);
  const [alpha, beta] = studio.api.project.tabs();

  editA(studio);
  const failing = studio.api.project.save();
  studio.api.project.activateTab(alpha.id);
  pending[0].fail({ kind: "io", path: B_PATH, message: "disk full" });
  assert.equal(await failing, false);
  assert.equal(studio.api.project.saveFailure(), null);
  studio.api.project.activateTab(beta.id);
  assert.equal(studio.api.project.saveFailure()?.kind, "io");

  const saving = studio.api.project.save();
  studio.api.project.activateTab(alpha.id);
  pending[1].done();
  assert.equal(await saving, true);
  assert.deepEqual(studio.api.project.tabs().map((tab) => tab.dirty), [0, 0]);
  studio.api.project.activateTab(beta.id);
  assert.equal(studio.api.project.unsaved.count(), 0);
  assert.equal(xOf(studio), 4);
});

test("switching tabs waits for a drag to end, so it never writes into another font", async () => {
  const studio = createStudio({ platform: "linux", t, projectBackend: backend() });
  await studio.api.project.openPath(A_PATH);
  await studio.api.project.openPath(B_PATH);
  const [alpha, beta] = studio.api.project.tabs();
  const start = studio.api.document.get<GlyphRecord>(A_KEY)!;
  const gesture = studio.api.gesture({ key: "move" });
  gesture.update((tx) => tx.set(A_KEY, moved(start, 5)));
  studio.api.project.activateTab(alpha.id);
  assert.equal(studio.api.project.activeTab(), beta.id);
  gesture.update((tx) => tx.set(A_KEY, moved(start, 9)));
  gesture.commit();
  await pause(80);
  assert.equal(studio.api.project.activeTab(), alpha.id);
  assert.equal(xOf(studio), 0);
  assert.deepEqual(studio.api.project.tabs().map((tab) => tab.dirty), [0, 1]);
});
