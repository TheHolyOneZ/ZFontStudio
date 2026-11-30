import { test } from "node:test";
import assert from "node:assert/strict";
import { coerce, createSettings } from "../src/core/settings.ts";

test("values are checked against their definition", () => {
  assert.equal(coerce({ id: "n", type: "number", default: 1, min: 0, max: 2 }, 5), 2);
  assert.equal(coerce({ id: "n", type: "number", default: 1 }, Number.NaN), undefined);
  assert.equal(coerce({ id: "e", type: "enum", default: "a", options: ["a", "b"] }, "c"), undefined);
  assert.equal(coerce({ id: "b", type: "boolean", default: false }, "yes"), undefined);
});

test("stored values win, defaults fill in, and bad values fall back", () => {
  const s = createSettings();
  assert.equal(s.get("core.theme"), "dark");
  s.hydrate({ "core.theme": "light", "core.radius": 99 });
  assert.equal(s.get("core.theme"), "light");
  assert.equal(s.get("core.radius"), 2);
  assert.equal(s.set("core.theme", "neon"), false);
  assert.equal(s.get("core.theme"), "light");
});

test("keys from other versions are kept when saving", () => {
  const saved: Record<string, unknown>[] = [];
  const s = createSettings({ save: (v) => saved.push({ ...v }) });
  s.hydrate({ "future.option": { nested: true } });
  s.set("core.theme", "system");
  assert.deepEqual(saved.at(-1), { "future.option": { nested: true }, "core.theme": "system" });
});

test("unknown settings and double definitions are errors", () => {
  const s = createSettings();
  assert.throws(() => s.get("nope"));
  assert.throws(() => s.define([{ id: "core.theme", type: "string", default: "x" }]));
});

test("session settings live only in memory and an old saved value is ignored and dropped", () => {
  const saved: Record<string, unknown>[] = [];
  const settings = createSettings({ save: (v) => saved.push({ ...v }) });
  settings.hydrate({ "glyphs.preview": true, "core.theme": "light" });
  settings.define([{ id: "glyphs.preview", type: "boolean", default: false, session: true }]);
  assert.equal(settings.get("glyphs.preview"), false);
  settings.set("glyphs.preview", true);
  assert.equal(settings.get("glyphs.preview"), true);
  assert.equal(saved.length, 0);
  settings.set("core.theme", "dark");
  assert.deepEqual(saved.at(-1), { "core.theme": "dark" });
  assert.equal("glyphs.preview" in settings.snapshot(), false);
});
