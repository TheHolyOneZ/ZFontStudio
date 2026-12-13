import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDashed, dashedIndices, dashedLib, DASHED_LIB_KEY } from "../src/core/document/guidedash.ts";
import { snapshotRecords, type ProjectSnapshot } from "../src/core/document/snapshot.ts";

const guides = [
  { x: 100 },
  { y: 500, dashed: true },
  { x: 20, y: 30, angle: 45 },
  { x: 0, dashed: true },
];

test("dashedLib records the dashed indices and drops stale ones", () => {
  const lib = dashedLib(guides, { other: { t: "string", v: "keep" } });
  assert.deepEqual(lib.other, { t: "string", v: "keep" });
  assert.deepEqual(lib[DASHED_LIB_KEY], { t: "dict", v: { "1": { t: "bool", v: true }, "3": { t: "bool", v: true } } });
  const cleared = dashedLib(guides.filter((_, i) => i !== 1 && i !== 3), lib);
  assert.equal(cleared[DASHED_LIB_KEY], undefined);
});

test("applyDashed restores the style from the lib entry on load", () => {
  const lib = dashedLib(guides, {});
  const plain = guides.map(({ dashed: _d, ...g }) => g);
  const restored = applyDashed(plain, lib);
  assert.deepEqual(restored, guides);
  assert.deepEqual(applyDashed(plain, {}), plain);
  assert.equal(dashedIndices(undefined).size, 0);
});

test("dashed indices survive removal because they are rebuilt from the guides", () => {
  const lib = dashedLib(guides, {});
  const without = guides.filter((_, i) => i !== 0);
  const shifted = dashedLib(without, lib);
  assert.deepEqual(shifted[DASHED_LIB_KEY], { t: "dict", v: { "0": { t: "bool", v: true }, "2": { t: "bool", v: true } } });
});

test("snapshotRecords merges the lib dashed style into loaded guidelines", () => {
  const lib = dashedLib(guides, {});
  const plain = guides.map(({ dashed: _d, ...g }) => g);
  const snap: ProjectSnapshot = {
    name: "Test",
    path: "/fonts/Test.ufo",
    format: "ufo",
    warnings: [],
    sources: [
      {
        id: "s",
        name: "S",
        path: "/fonts/Test.ufo",
        location: {},
        info: {},
        lib: {},
        features: "",
        groups: {},
        kerning: [],
        layers: [
          {
            name: "foreground",
            isDefault: true,
            lib: {},
            glyphs: [{ name: "A", width: 500, height: 0, unicodes: [], contours: [], components: [], anchors: [], guidelines: plain, lib }],
          },
        ],
      },
    ],
  };
  const rec = [...snapshotRecords(snap)].map(([, r]) => r).find((r) => (r as { kind?: string }).kind === "glyph") as { guidelines: unknown[] };
  assert.deepEqual(rec.guidelines, guides);
});
