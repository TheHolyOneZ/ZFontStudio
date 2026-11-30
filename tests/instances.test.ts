import { test } from "node:test";
import assert from "node:assert/strict";
import { createStudio, instanceInfo, postscriptName, type AxisRecord, type ExportRequest } from "../src/core/api.ts";
import type { ProjectSnapshot } from "../src/core/document/snapshot.ts";
import featuresModule from "../src/modules/features/index.ts";
import { glyph } from "./fixtures.ts";

const axis: AxisRecord = { name: "Weight", tag: "wght", minimum: 100, default: 400, maximum: 900, map: [[100, 20], [400, 80], [900, 200]], hidden: false };
const box = (name: string, w: number, unicode?: number) => {
  const { kind: _k, ...g } = glyph(name, w);
  return { ...g, unicodes: unicode === undefined ? [] : [unicode] };
};

const snap: ProjectSnapshot = {
  name: "Fixture",
  path: "/fonts/Fixture.designspace",
  format: "designspace",
  warnings: [],
  axes: [axis],
  instances: [
    { index: 0, name: "Semibold", styleName: "Semibold", location: { Weight: 140 } },
    { index: 1, name: "Book", familyName: "Fixture Text", styleName: "Book", postscriptName: "FixtureText-Bk", location: { Weight: 50 } },
  ],
  sources: ["Light", "Regular", "Bold"].map((style, i) => ({
    id: `${style}.ufo`,
    name: style,
    path: `/fonts/${style}.ufo`,
    location: { Weight: [20, 80, 200][i] },
    info: {
      familyName: { t: "string", v: "Fixture" },
      styleName: { t: "string", v: style },
      styleMapStyleName: { t: "string", v: "regular" },
      unitsPerEm: { t: "integer", v: 1000 },
      capHeight: { t: "integer", v: [680, 700, 720][i] },
      italicAngle: { t: "real", v: 0 },
    },
    lib: {},
    features: "",
    groups: { "public.kern1.A": ["A"] },
    kerning: i === 2 ? [["public.kern1.A", "V", -100] as const] : [["public.kern1.A", "V", -60] as const, ["V", "A", -20] as const],
    layers: [{ name: "public.default", isDefault: true, lib: {}, glyphs: [box("A", [300, 400, 600][i], 0x41), box("V", 500, 0x56), box("A.ss01", 400)] }],
  })),
};

test("instances carry interpolated glyphs, kerning and metrics with their own names", async () => {
  const requests: ExportRequest[] = [];
  const studio = createStudio({
    platform: "linux",
    t: (k: string) => k,
    projectBackend: { pick: async () => null, load: async () => snap },
    exportBackend: { pickFolder: async () => "/out", run: async (r) => (requests.push(r), { folder: r.folder, fonts: [] }) },
  });
  studio.registry.register(featuresModule);
  await studio.api.project.openPath(snap.path);
  assert.equal(studio.api.exports.canInstances(), true);
  assert.equal(await studio.api.exports.run("instancesOtf"), true);
  const [semibold, book] = requests[0].instances!;
  assert.equal(semibold.stem, "Fixture-Semibold");
  assert.equal(semibold.changes.path, "/fonts/Regular.ufo");
  assert.equal(semibold.changes.glyphs.find((g) => g.name === "A")?.glyph?.width, 500);
  assert.deepEqual([...(semibold.changes.kerning ?? [])].sort(), [["V", "A", -10], ["public.kern1.A", "V", -80]]);
  assert.deepEqual(semibold.changes.info?.capHeight, { t: "integer", v: 710 });
  assert.deepEqual(semibold.changes.info?.openTypeOS2WeightClass, { t: "integer", v: 650 });
  assert.equal(semibold.changes.info?.styleMapStyleName, undefined);
  assert.match(semibold.changes.features ?? "", /feature ss01 \{\n {2}sub A by A\.ss01;/);
  assert.equal(book.stem, "FixtureText-Bk");
  assert.deepEqual(book.changes.info?.familyName, { t: "string", v: "Fixture Text" });
  assert.equal(book.changes.glyphs.find((g) => g.name === "A")?.glyph?.width, 350);
  assert.equal(studio.api.project.unsaved.count(), 0);
});

test("PostScript names drop spaces and characters PostScript does not allow", () => {
  assert.equal(postscriptName("Fixture Sans", "Semi Bold (Italic)"), "FixtureSans-SemiBoldItalic");
  assert.equal(postscriptName("Ünïcode", "Bold"), "ncode-Bold");
  const info = instanceInfo({ unitsPerEm: { t: "integer", v: 1000 }, ascender: { t: "real", v: 700.5 } }, [{ fields: { ascender: { t: "real", v: 700.5 } }, weight: 1 }], { name: "X", location: {} }, null);
  assert.deepEqual(info.ascender, { t: "real", v: 700.5 });
  assert.deepEqual(info.styleName, { t: "string", v: "X" });
  assert.deepEqual(info.familyName, { t: "string", v: "Untitled" });
});
