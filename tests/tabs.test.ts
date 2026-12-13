import { test } from "node:test";
import assert from "node:assert/strict";
import { createStudio, type ProjectBackend } from "../src/core/api.ts";
import type { ProjectSnapshot } from "../src/core/document/snapshot.ts";
import type { GlyphRecord } from "../src/core/document/model.ts";
import { glyph, moved } from "./fixtures.ts";
import { savedContext, setContext } from "../src/modules/glyphs/context.ts";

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
  studio.api.settings.define([{ id: "glyphs.context-map", type: "string", default: "" }]);
  assert.equal(await studio.api.project.openPath(A_PATH), true);
  setContext(studio.api, "before", "jkl");
  setContext(studio.api, "after", "pqr");
  assert.equal(await studio.api.project.openPath(B_PATH), true);
  const [alpha, beta] = studio.api.project.tabs();
  assert.deepEqual(savedContext(studio.api), { before: "", after: "" }, "Beta starts without context text");
  studio.api.project.activateTab(alpha.id);
  assert.deepEqual(savedContext(studio.api), { before: "jkl", after: "pqr" }, "Alpha remembers its own text");
  studio.api.project.activateTab(beta.id);
  assert.deepEqual(savedContext(studio.api), { before: "", after: "" }, "Beta still has none");
});
