import { test } from "node:test";
import assert from "node:assert/strict";
import { areaOf, byArea } from "../src/modules/report/areas.ts";

const f = (code: Parameters<typeof areaOf>[0], severity: "error" | "warning" | "note") => ({ finding: { code, severity, vars: {} } });

test("findings group by area in a fixed order, errors first, and follow the filter", () => {
  const items = [f("outlineNotes", "note"), f("noFamily", "error"), f("wrongDirection", "warning"), f("openContour", "error")];
  const all = byArea(items, "all");
  assert.deepEqual(all.map((g) => g.area), ["info", "outlines"]);
  assert.deepEqual(all[1].items.map((i) => i.finding.code), ["openContour", "wrongDirection", "outlineNotes"]);
  assert.deepEqual(byArea(items, "note").map((g) => g.area), ["outlines"]);
  assert.deepEqual(byArea(items, "warning")[0].items.map((i) => i.finding.code), ["wrongDirection"]);
});
