import { test } from "node:test";
import assert from "node:assert/strict";
import { createStudio } from "../src/core/api.ts";
import { edgesShown, toggleEdges } from "../src/modules/glyphs/edges.ts";

const IDS = ["glyphs.nodes", "glyphs.handles", "glyphs.anchors", "glyphs.checks"];

function studio() {
  const { api, settings } = createStudio({ platform: "linux", t: (key) => key });
  settings.define([...IDS.map((id) => ({ id, type: "boolean" as const, default: true })), { id: "glyphs.edges-kept", type: "string" as const, default: "" }]);
  return api;
}

test("hiding the edges and showing them again keeps what was switched off before", () => {
  const api = studio();
  api.settings.set("glyphs.checks", false);
  api.settings.set("glyphs.handles", false);
  toggleEdges(api);
  assert.deepEqual(IDS.map((id) => api.settings.get(id)), [false, false, false, false]);
  assert.equal(edgesShown(api), false);
  toggleEdges(api);
  assert.deepEqual(IDS.map((id) => api.settings.get(id)), [true, false, true, false]);
});

test("edges switched off one by one all come back with one press", () => {
  const api = studio();
  for (const id of IDS) api.settings.set(id, false);
  toggleEdges(api);
  assert.deepEqual(IDS.map((id) => api.settings.get(id)), [true, true, true, true]);
});
