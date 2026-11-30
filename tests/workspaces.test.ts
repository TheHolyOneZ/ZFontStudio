import { test } from "node:test";
import assert from "node:assert/strict";
import { parseWorkspaces, withWorkspace } from "../src/modules/workspaces/store.ts";
import { bind, formatOverrides, parseOverrides, unbind } from "../src/core/keymap.ts";
import { stampTime } from "../src/modules/backups/stamp.ts";

const w = { name: "Mine", view: "v", collapsed: "a,b", order: "b,a", left: 300, right: 280, bottom: 120 };

test("workspaces survive storing, and damaged entries are dropped", () => {
  assert.deepEqual(parseWorkspaces(JSON.stringify([w])), [w]);
  assert.deepEqual(parseWorkspaces("nonsense"), []);
  assert.deepEqual(parseWorkspaces('[null, {"name": " "}, {"name": "x", "left": "wide"}, {"name": "x"}]').map((x) => [x.name, x.left, x.view]), [["x", 248, null]]);
  assert.deepEqual(withWorkspace([w], { ...w, left: 1 }).map((x) => x.left), [1]);
  assert.equal(withWorkspace([w], { ...w, name: "Other" }).length, 2);
});

test("shortcut overrides round-trip, including removed shortcuts", () => {
  let map = bind(new Map(), "a.b", "ctrl+k");
  map = bind(map, "c.d", null);
  assert.deepEqual(parseOverrides(formatOverrides(map)), map);
  assert.equal(formatOverrides(unbind(unbind(map, "a.b"), "c.d")), "");
  assert.deepEqual(parseOverrides('{"a":5,"b":"","c":"ctrl+c"}'), new Map([["c", "ctrl+c"]]));
  assert.deepEqual(parseOverrides("["), new Map());
});

test("backup names carry their time", () => {
  assert.equal(stampTime("20261129-031500")!.toISOString(), "2026-11-29T03:15:00.000Z");
  for (const bad of ["", "20261329-031500", "20260231-000000", "x"]) assert.equal(stampTime(bad), null, bad);
});
