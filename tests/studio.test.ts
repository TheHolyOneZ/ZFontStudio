import { test } from "node:test";
import assert from "node:assert/strict";
import { createStudio, toFailure, type ProjectBackend } from "../src/core/api.ts";
import type { ModuleManifest } from "../src/core/manifest.ts";
import type { ProjectSnapshot } from "../src/core/document/snapshot.ts";
import type { GlyphRecord } from "../src/core/document/model.ts";
import { glyph, moved } from "./fixtures.ts";

const t = (key: string) => key;
const { kind: _kind, ...plainA } = glyph("A");

const snapshot: ProjectSnapshot = {
  name: "Fixture",
  path: "/tmp/Fixture.ufo",
  format: "ufo",
  warnings: [],
  sources: [
    {
      id: "default",
      name: "Regular",
      path: "/tmp/Fixture.ufo",
      location: {},
      info: {},
      lib: {},
      features: "",
      groups: {},
      kerning: [],
      layers: [{ name: "public.default", isDefault: true, lib: {}, glyphs: [plainA] }],
    },
  ],
};

function backend(failure?: unknown): ProjectBackend {
  return {
    pick: async () => "/tmp/Fixture.ufo",
    load: async () => {
      if (failure !== undefined) throw failure;
      return snapshot;
    },
  };
}

test("opening a project fills the store, and reopening it activates the existing tab", async () => {
  const studio = createStudio({ platform: "linux", t, projectBackend: backend() });
  const opened: string[] = [];
  studio.api.events.on("project:opened", (p) => opened.push(p?.name ?? ""));
  assert.equal(await studio.api.project.open("folder"), true);
  assert.deepEqual(opened, ["Fixture"]);
  const key = studio.api.keys.glyph("default", "public.default", "A");
  assert.equal(studio.api.document.get<GlyphRecord>(key)?.kind, "glyph");
  studio.api.transact({ key: "move" }, (tx) => tx.set(key, moved(tx.get<GlyphRecord>(key)!, 4)));
  assert.equal(studio.api.history.canUndo(), true);
  const tabs = studio.api.project.tabs().map((tab) => tab.id);
  await studio.api.project.openPath("/tmp/Fixture.ufo");
  assert.deepEqual(studio.api.project.tabs().map((tab) => tab.id), tabs);
  assert.equal(studio.api.history.canUndo(), true);
});

test("a failing open reports the reason, remembers it and keeps the old document", async () => {
  const studio = createStudio({ platform: "linux", t, projectBackend: backend({ kind: "notAProject", path: "/x/readme.txt" }) });
  const seen: unknown[] = [];
  studio.api.events.on("project:failed", (e) => seen.push(e));
  assert.equal(await studio.api.project.openPath("/x/readme.txt"), false);
  assert.deepEqual(seen, [{ kind: "notAProject", path: "/x/readme.txt" }]);
  assert.deepEqual(studio.api.project.failure(), { kind: "notAProject", path: "/x/readme.txt" });
  assert.equal(studio.api.project.current(), undefined);
});

test("a successful open clears the last failure", async () => {
  let fail = true;
  const studio = createStudio({
    platform: "linux",
    t,
    projectBackend: {
      pick: async () => null,
      load: async () => {
        if (fail) throw new Error("disk gone");
        return snapshot;
      },
    },
  });
  await studio.api.project.openPath("/tmp/Fixture.ufo");
  assert.deepEqual(studio.api.project.failure(), { kind: "other", path: "/tmp/Fixture.ufo", message: "disk gone" });
  fail = false;
  await studio.api.project.openPath("/tmp/Fixture.ufo");
  assert.equal(studio.api.project.failure(), null);
});

test("errors from the backend are turned into known failure kinds", () => {
  assert.deepEqual(toFailure("/a", { kind: "ufo", path: "/a/B.ufo", message: "bad plist" }), { kind: "ufo", path: "/a/B.ufo", message: "bad plist" });
  assert.deepEqual(toFailure("/a", { kind: "noSources", path: "/a/F.designspace" }), { kind: "noSources", path: "/a/F.designspace" });
  assert.deepEqual(toFailure("/a", { kind: "surprise" }), { kind: "other", path: "/a", message: "[object Object]" });
  assert.deepEqual(toFailure("/a", "plain text"), { kind: "other", path: "/a", message: "plain text" });
});

test("keys run commands of the current mode only", async () => {
  const studio = createStudio({ platform: "mac", t });
  const ran: string[] = [];
  const pro: ModuleManifest = {
    id: "pro",
    name: "module.project",
    modes: ["designer"],
    contributes: {
      commands: [{ id: "pro.go", title: "command.undo", run: () => void ran.push("pro") }],
      shortcuts: [{ id: "pro.keys", command: "pro.go", keys: "Mod+G" }],
      settings: [{ id: "pro.size", title: "command.undo", type: "number", default: 3 }],
    },
  };
  const saveLike: ModuleManifest = {
    id: "savelike",
    name: "module.project",
    modes: ["designer"],
    contributes: {
      commands: [{ id: "savelike.go", title: "command.undo", enabled: () => ran.includes("typed"), run: () => void ran.push("saved") }],
      shortcuts: [{ id: "savelike.keys", command: "savelike.go", keys: "Mod+J" }],
    },
  };
  studio.install([pro, saveLike]);
  const typed = { key: "j", ctrlKey: false, altKey: false, shiftKey: false, metaKey: true };
  assert.equal(studio.dispatchKey(typed, () => void ran.push("typed")), true);
  ran.length = 0;
  const key = { key: "g", ctrlKey: false, altKey: false, shiftKey: false, metaKey: true };
  assert.equal(studio.dispatchKey(key, () => void ran.push("field committed")), true);
  assert.equal(studio.dispatchKey({ ...key, metaKey: false, ctrlKey: true }, () => void ran.push("never")), false);
  studio.api.setMode("beginner");
  assert.equal(studio.dispatchKey(key), false);
  assert.equal(await studio.api.commands.execute("pro.go"), false);
  assert.deepEqual(ran, ["field committed", "pro"]);
  assert.equal(studio.api.settings.get("pro.size"), 3);
  assert.equal(studio.api.commands.shortcutLabel("pro.go"), null);
  studio.api.setMode("designer");
  assert.equal(studio.api.commands.shortcutLabel("pro.go"), "⌘G");
});

test("disabled commands do not run", async () => {
  const studio = createStudio({ platform: "linux", t });
  let runs = 0;
  studio.install([
    {
      id: "gate",
      name: "module.project",
      modes: ["designer"],
      contributes: { commands: [{ id: "gate.go", title: "command.undo", enabled: () => false, run: () => void runs++ }] },
    },
  ]);
  assert.equal(await studio.api.commands.execute("gate.go"), false);
  assert.equal(runs, 0);
});

test("modules can read the host version", () => {
  assert.equal(createStudio({ platform: "linux", t, version: "0.1.0" }).api.version, "0.1.0");
});

test("undo follows the active view: per glyph in a glyph view, font-wide everywhere else", async () => {
  const studio = createStudio({ platform: "linux", t, projectBackend: backend() });
  const blank = () => null;
  const views: ModuleManifest = {
    id: "views",
    name: "module.history",
    modes: ["designer"],
    contributes: {
      views: [
        { id: "views.text", title: "view.text", component: blank, order: 1 },
        { id: "views.glyph", title: "view.glyph", component: blank, order: 2, undoScope: "glyph" },
        { id: "views.info", title: "view.info", component: blank, order: 3, sharedPanels: false },
      ],
      panels: [
        { id: "views.shared", title: "panel.glyph", slot: "right", component: blank },
        { id: "views.own", title: "panel.glyphs", slot: "left", component: blank, views: ["views.glyph"] },
      ],
    },
  };
  studio.registry.register(views);
  const { api } = studio;
  await api.project.openPath("/tmp/Fixture.ufo");
  const key = api.keys.glyph("default", "public.default", "A");
  api.glyph.set({ source: "default", layer: "public.default", glyph: "A" });
  assert.equal(api.activeView()?.id, "views.text");
  assert.equal(api.undoScope(), undefined);
  api.view.set("views.glyph");
  assert.equal(api.undoScope(), key);
  assert.deepEqual(api.panels().map((p) => p.id).sort(), ["views.own", "views.shared"]);
  api.view.set("views.info");
  assert.deepEqual(api.panels().map((p) => p.id), [], "a view can keep shared panels away");
  api.view.set("views.text");
  assert.deepEqual(api.panels().map((p) => p.id), ["views.shared"]);
  api.view.set("views.missing");
  assert.equal(api.activeView()?.id, "views.text");
  api.glyph.set(null);
  api.view.set("views.glyph");
  assert.equal(api.undoScope(), undefined);
});

test("shortcuts can be changed, removed and reset, and internal commands stay out of the list", () => {
  const studio = createStudio({ platform: "linux", t: (k: string) => k });
  const ran: string[] = [];
  studio.install([
    {
      id: "keys",
      name: "module.history",
      modes: ["designer", "beginner"],
      contributes: {
        commands: [
          { id: "keys.a", title: "command.undo", run: () => void ran.push("a") },
          { id: "keys.b", title: "command.redo", run: () => void ran.push("b") },
          { id: "keys.hidden", title: "command.redo", palette: false, run: () => void ran.push("hidden") },
        ],
        shortcuts: [{ id: "keys.a.keys", command: "keys.a", keys: "Mod+K" }],
      },
    },
  ]);
  const press = (key: string, ctrl = false) => studio.dispatchKey({ key, ctrlKey: ctrl, altKey: false, shiftKey: false, metaKey: false });
  const api = studio.api;
  assert.deepEqual(api.shortcuts.list().map((b) => b.command).filter((c) => c.startsWith("keys.")), ["keys.a", "keys.b"]);
  assert.equal(press("k", true), true);
  api.shortcuts.set("keys.b", "ctrl+k");
  api.shortcuts.set("keys.a", "ctrl+j");
  assert.equal(api.shortcuts.owner("ctrl+k"), "keys.b");
  press("k", true);
  press("j", true);
  api.shortcuts.set("keys.a", null);
  assert.equal(press("j", true), false);
  assert.equal(api.commands.shortcutLabel("keys.b"), "Ctrl+K");
  api.shortcuts.reset("keys.a");
  assert.equal(api.shortcuts.list().find((b) => b.command === "keys.a")!.changed, false);
  api.shortcuts.set("keys.a", "ctrl+k");
  assert.equal(api.shortcuts.list().find((b) => b.command === "keys.a")!.changed, false);
  api.shortcuts.resetAll();
  assert.equal(api.settings.get("core.shortcuts"), "");
  assert.deepEqual(ran, ["a", "b", "a"]);
});

test("switching master carries the open glyph along, or closes it when the master lacks it", async () => {
  const { kind: _b, ...plainB } = glyph("B");
  const second = { ...snapshot.sources[0], id: "bold", name: "Bold", layers: [{ name: "public.default", isDefault: true, lib: {}, glyphs: [plainA] }] };
  const first = { ...snapshot.sources[0], layers: [{ name: "public.default", isDefault: true, lib: {}, glyphs: [plainA, plainB] }] };
  const two: ProjectSnapshot = { ...snapshot, sources: [first, second] };
  const studio = createStudio({ platform: "linux", t, projectBackend: { pick: async () => "/tmp/Fixture.ufo", load: async () => two } });
  await studio.api.project.open("folder");
  studio.api.glyph.set({ source: "default", layer: "public.default", glyph: "A" });
  studio.api.master.set("bold");
  assert.deepEqual(studio.api.glyph.get(), { source: "bold", layer: "public.default", glyph: "A" });
  studio.api.glyph.set({ source: "default", layer: "public.default", glyph: "B" });
  assert.equal(studio.api.master.get(), "default");
  studio.api.master.set("bold");
  assert.equal(studio.api.glyph.get(), null);
  assert.equal(studio.api.master.get(), "bold");
});
