import { test } from "node:test";
import assert from "node:assert/strict";
import { createRegistry, RegistryError } from "../src/core/registry.ts";
import type { ModuleManifest } from "../src/core/manifest.ts";

const View = () => null;

function mod(id: string, extra: Partial<ModuleManifest> = {}): ModuleManifest {
  return { id, name: "module.project", modes: ["designer"], ...extra };
}

test("contributions are listed per mode and in order", () => {
  const r = createRegistry("linux");
  r.register(
    mod("a", {
      modes: ["designer", "beginner"],
      contributes: {
        views: [
          { id: "a.second", title: "view.start", component: View, order: 2 },
          { id: "a.first", title: "view.start", component: View, order: 1 },
          { id: "a.pro", title: "view.start", component: View, order: 3, modes: ["designer"] },
        ],
      },
    }),
  );
  assert.deepEqual(r.list("views", "designer").map((v) => v.id), ["a.first", "a.second", "a.pro"]);
  assert.deepEqual(r.list("views", "beginner").map((v) => v.id), ["a.first", "a.second"]);
  assert.equal(r.ownerOf("views", "a.pro"), "a");
});

test("unregistering removes every contribution and notifies", () => {
  const r = createRegistry("linux");
  let calls = 0;
  r.subscribe(() => calls++);
  const off = r.register(mod("a", { contributes: { commands: [{ id: "a.go", title: "command.undo", run: () => {} }] } }));
  off();
  assert.equal(r.list("commands").length, 0);
  assert.equal(r.modules().length, 0);
  assert.equal(calls, 2);
});

test("bad manifests are rejected with the module named", () => {
  const r = createRegistry("linux");
  assert.throws(() => r.register(mod("Bad Id")), /Module "Bad Id"/);
  assert.throws(() => r.register(mod("empty", { modes: [] })), RegistryError);
  r.register(mod("one", { contributes: { commands: [{ id: "shared", title: "command.undo", run: () => {} }] } }));
  assert.throws(() => r.register(mod("one")), /already registered/);
  assert.throws(() => r.register(mod("two", { contributes: { commands: [{ id: "shared", title: "command.undo", run: () => {} }] } })), /already taken/);
  assert.throws(
    () => r.register(mod("three", { contributes: { views: [{ id: "three.v", title: "view.start", component: View, modes: ["beginner"] }] } })),
    /does not declare/,
  );
});

test("a shortcut must point at a command of its own module", () => {
  const r = createRegistry("linux");
  r.register(mod("a", { contributes: { commands: [{ id: "a.go", title: "command.undo", run: () => {} }] } }));
  assert.throws(
    () => r.register(mod("b", { contributes: { shortcuts: [{ id: "b.keys", command: "a.go", keys: "Mod+G" }] } })),
    /does not contribute/,
  );
});

test("shortcut clashes are found across modules and modes", () => {
  const r = createRegistry("mac");
  r.register(
    mod("a", {
      contributes: {
        commands: [{ id: "a.go", title: "command.undo", run: () => {} }],
        shortcuts: [{ id: "a.keys", command: "a.go", keys: "Mod+G" }],
      },
    }),
  );
  assert.throws(
    () =>
      r.register(
        mod("b", {
          contributes: {
            commands: [{ id: "b.go", title: "command.undo", run: () => {} }],
            shortcuts: [{ id: "b.keys", command: "b.go", keys: "Meta+G" }],
          },
        }),
      ),
    /already used by "a.keys"/,
  );
  r.register(
    mod("c", {
      modes: ["beginner"],
      contributes: {
        commands: [{ id: "c.go", title: "command.undo", run: () => {} }],
        shortcuts: [{ id: "c.keys", command: "c.go", keys: "Mod+G" }],
      },
    }),
  );
});

test("platform-only shortcuts are ignored elsewhere", () => {
  const r = createRegistry("linux");
  r.register(
    mod("a", {
      contributes: {
        commands: [{ id: "a.go", title: "command.undo", run: () => {} }, { id: "a.redo", title: "command.redo", run: () => {} }],
        shortcuts: [
          { id: "a.keys", command: "a.go", keys: "Ctrl+Y" },
          { id: "a.win", command: "a.redo", keys: "Ctrl+Y", platforms: ["windows"] },
        ],
      },
    }),
  );
  assert.equal(r.list("shortcuts").length, 2);
});
