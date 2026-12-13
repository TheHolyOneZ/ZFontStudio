import { test } from "node:test";
import assert from "node:assert/strict";
import type { PlistDict } from "../src/core/api.ts";
import { differs, FAMILY_NUMBERS, MASTER_NUMBERS, numberProblem, readNumber, readText, withNumber, withText } from "../src/modules/fontinfo/fields.ts";

const spec = (key: string) => [...FAMILY_NUMBERS, ...MASTER_NUMBERS].find((s) => s.key === key)!;
const base: PlistDict = {
  familyName: { t: "string", v: "Mutator Sans" },
  ascender: { t: "real", v: 700.5 },
  descender: { t: "integer", v: -200 },
  openTypeOS2Panose: { t: "array", v: [{ t: "integer", v: 2 }] },
};

test("text fields set and clear keys and leave the rest alone", () => {
  const renamed = withText(base, "familyName", "Mutator");
  assert.equal(readText(renamed, "familyName"), "Mutator");
  assert.deepEqual(renamed.openTypeOS2Panose, base.openTypeOS2Panose);
  assert.equal("familyName" in withText(base, "familyName", ""), false);
  assert.equal(readText(base, "openTypeNameDesigner"), "");
});

test("numbers keep the stored type, use integers when whole, and clear to nothing", () => {
  assert.deepEqual(withNumber(base, spec("ascender"), 720).ascender, { t: "real", v: 720 });
  assert.deepEqual(withNumber(base, spec("descender"), -210).descender, { t: "integer", v: -210 });
  assert.deepEqual(withNumber(base, spec("descender"), -210.5).descender, { t: "real", v: -210.5 });
  assert.deepEqual(withNumber(base, spec("capHeight"), 660).capHeight, { t: "integer", v: 660 });
  assert.deepEqual(withNumber(base, spec("unitsPerEm"), 2048).unitsPerEm, { t: "integer", v: 2048 });
  assert.equal("descender" in withNumber(base, spec("descender"), null), false);
  assert.equal(readNumber(base, "ascender"), 700.5);
  assert.equal(readNumber(base, "familyName"), null);
});

test("limits follow the UFO rules for each field", () => {
  assert.equal(numberProblem(spec("unitsPerEm"), 8), "range");
  assert.equal(numberProblem(spec("unitsPerEm"), 1000.5), "whole");
  assert.equal(numberProblem(spec("versionMinor"), -1), "range");
  assert.equal(numberProblem(spec("italicAngle"), -12.5), null);
  assert.equal(numberProblem(spec("italicAngle"), 120), "range");
  assert.equal(numberProblem(spec("ascender"), 812.25), null);
});

test("fields that differ between masters are found", () => {
  const other = withText(base, "familyName", "Other");
  assert.equal(differs([base, other], "familyName"), true);
  assert.equal(differs([base, base], "familyName"), false);
  assert.equal(differs([base, undefined], "openTypeNameDesigner"), false);
});

const UFO3_FONTINFO = new Set([
  "familyName", "styleName", "styleMapFamilyName", "styleMapStyleName", "versionMajor", "versionMinor", "year",
  "copyright", "trademark", "unitsPerEm", "descender", "xHeight", "capHeight", "ascender", "italicAngle", "note",
  "openTypeNameDesigner", "openTypeNameDesignerURL", "openTypeNameManufacturer", "openTypeNameManufacturerURL",
  "openTypeNameLicense", "openTypeNameLicenseURL", "openTypeNameVersion", "openTypeNameUniqueID", "openTypeNameDescription",
  "openTypeNamePreferredFamilyName", "openTypeNamePreferredSubfamilyName", "openTypeNameCompatibleFullName",
  "openTypeNameSampleText", "openTypeNameWWSFamilyName", "openTypeNameWWSSubfamilyName",
  "openTypeOS2WeightClass", "openTypeOS2WidthClass", "openTypeHeadLowestRecPPEM", "postscriptFontName", "postscriptFullName",
  "postscriptUniqueID", "macintoshFONDName",
]);

test("every field the info view writes is a UFO 3 fontinfo key", async () => {
  const fields = await import("../src/modules/fontinfo/fields.ts");
  const used = [...fields.FAMILY_TEXT, ...fields.FAMILY_NUMBERS.map((s) => s.key), ...fields.MASTER_TEXT, ...fields.MASTER_NUMBERS.map((s) => s.key)];
  assert.deepEqual(used.filter((k) => !UFO3_FONTINFO.has(k)), []);
});
