import { test } from "node:test";
import assert from "node:assert/strict";
import { createFontImport, needsLicenceCheck, type FontLicence, type FontSummary } from "../src/core/fontimport.ts";

const open: FontLicence = { fsType: 0, restricted: false, previewPrint: false, editable: false, noSubsetting: false, bitmapOnly: false, ofl: true, open: true, reservedNames: [] };
const summary = (licence: Partial<FontLicence>, extra: Partial<FontSummary> = {}): FontSummary => ({
  path: "/fonts/Font.ttf",
  family: "Font",
  style: "Regular",
  glyphs: 10,
  variable: false,
  outlines: "truetype",
  index: 0,
  faces: [],
  licence: { ...open, ...licence },
  ...extra,
});

function harness(found: FontSummary | Error) {
  const calls: string[] = [];
  const access = createFontImport(
    {
      pick: async () => "/fonts/Font.ttf",
      inspect: async () => {
        if (found instanceof Error) throw found;
        return found;
      },
      convert: async (path) => (calls.push(`convert ${path}`), { ufo: "/fonts/Font.ufo", glyphs: 10, kerning: 3, features: true, variable: false, pointAnchored: 0 }),
    },
    async (path) => (calls.push(`open ${path}`), true),
  );
  return { access, calls };
}

test("an open licence without reserved names needs no check", () => {
  assert.equal(needsLicenceCheck(open), false);
  assert.equal(needsLicenceCheck({ ...open, reservedNames: ["Source"] }), true);
  assert.equal(needsLicenceCheck({ ...open, open: false, ofl: false }), true);
  assert.equal(needsLicenceCheck({ ...open, restricted: true }), true);
});

test("an open font is converted and opened straight away", async () => {
  const { access, calls } = harness(summary({}));
  assert.equal(await access.start(), true);
  assert.deepEqual(calls, ["convert /fonts/Font.ttf", "open /fonts/Font.ufo"]);
  assert.equal(access.report()?.kerning, 3);
  assert.equal(access.pending(), null);
});

test("a restricted font waits for the user, and cancelling converts nothing", async () => {
  const { access, calls } = harness(summary({ restricted: true, open: false, ofl: false }));
  await access.start();
  assert.equal(access.pending()?.licence.restricted, true);
  assert.deepEqual(calls, []);
  access.cancel();
  assert.equal(access.pending(), null);
  await access.start();
  assert.equal(await access.confirm(), true);
  assert.deepEqual(calls, ["convert /fonts/Font.ttf", "open /fonts/Font.ufo"]);
});

test("a variable font is shown before converting, and a file that is not a font says why", async () => {
  const variable = harness(summary({}, { variable: true }));
  await variable.access.start();
  assert.equal(variable.access.pending()?.variable, true);
  const broken = harness(new Error("unknown file format"));
  assert.equal(await broken.access.start(), false);
  assert.deepEqual(broken.access.failure(), { path: "/fonts/Font.ttf", message: "unknown file format" });
});

test("reserved font names are found and matched against the family name as whole words", async () => {
  const { isOfl, reservedConflicts, reservedNames } = await import("../src/modules/export/licence.ts");
  assert.deepEqual(reservedNames("Copyright 2014 Adobe (http://www.adobe.com/), with Reserved Font Name 'Source'."), ["Source"]);
  assert.deepEqual(reservedNames("Copyright 2012 Mozilla, with Reserved Font Names “Fira” and \"Fira Sans\". Other 'x'."), ["Fira", "Fira Sans"]);
  assert.equal(isOfl("This Font Software is licensed under the SIL Open Font License, Version 1.1."), true);
  assert.equal(isOfl("All rights reserved."), false);
  assert.deepEqual(reservedConflicts("Source Serif 4", ["Source"]), ["Source"]);
  assert.deepEqual(reservedConflicts("Resource Sans", ["Source"]), []);
  assert.deepEqual(reservedConflicts("Fira Sans Condensed", ["Fira", "Fira Sans"]), ["Fira", "Fira Sans"]);
  assert.deepEqual(reservedConflicts("My Grotesk", ["Fira"]), []);
});

test("a collection asks which font to open and opens that one", async () => {
  const calls: string[] = [];
  const faces = ["Family Regular", "Family Bold"];
  const access = createFontImport(
    {
      pick: async () => "/fonts/Both.ttc",
      inspect: async (path, index) => summary({}, { path, index, faces, style: index === 0 ? "Regular" : "Bold" }),
      convert: async (path, index) => (calls.push(`${path} ${index}`), { ufo: "/fonts/Both.ufo", glyphs: 1, kerning: 0, features: false, variable: false, pointAnchored: 0 }),
    },
    async () => true,
  );
  await access.start();
  assert.equal(access.pending()?.style, "Regular");
  await access.pickFace(1);
  assert.equal(access.pending()?.style, "Bold");
  assert.equal(await access.confirm(), true);
  assert.deepEqual(calls, ["/fonts/Both.ttc 1"]);
});
