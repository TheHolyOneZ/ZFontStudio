import { test } from "node:test";
import assert from "node:assert/strict";
import { movedPanel, orderedPanels } from "../src/core/panelOrder.ts";

const panels = ["a", "b", "c"].map((id) => ({ id }));
const ids = (saved: string, list = panels) => orderedPanels(list, saved).map((p) => p.id).join("");

test("saved order wins, unknown panels keep their place behind it", () => {
  assert.equal(ids(""), "abc");
  assert.equal(ids("c,a"), "cab");
  assert.equal(ids("x,b,y"), "bac");
});

test("moving a panel writes an order and never loses panels of other views", () => {
  const saved = movedPanel(panels, "z,a", "c", 0);
  assert.equal(ids(saved), "cab");
  assert.ok(saved.split(",").includes("z"));
  assert.equal(movedPanel(panels, "", "a", 0), "");
  assert.equal(movedPanel(panels, "", "a", -3), "");
  assert.equal(ids(movedPanel(panels, "", "a", 9)), "bca");
  assert.equal(movedPanel(panels, "keep", "missing", 1), "keep");
});
