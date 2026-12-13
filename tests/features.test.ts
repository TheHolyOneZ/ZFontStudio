import { test } from "node:test";
import assert from "node:assert/strict";
import { createStudio, type ExportRequest } from "../src/core/api.ts";
import type { ProjectSnapshot } from "../src/core/document/snapshot.ts";
import featuresModule from "../src/modules/features/index.ts";
import { autoFeatures, definedFeatures, type FeatureGlyph } from "../src/modules/features/auto.ts";
import { glyph } from "./fixtures.ts";

const g = (name: string, u?: number): FeatureGlyph => ({ name, unicodes: u === undefined ? [] : [u] });
const figures = ["zero", "one", "two"].map((n, i) => g(n, 0x30 + i));
const font: FeatureGlyph[] = [
  g("A", 0x41),
  g("a", 0x61),
  g("f", 0x66),
  g("i", 0x69),
  g("l", 0x6c),
  g("slash", 0x2f),
  g("fraction", 0x2044),
  ...figures,
  g("f_i"),
  g("f_f_i"),
  g("f_l.dlig"),
  g("x_y"),
  g("a.sc"),
  g("A.case"),
  g("zero.zero"),
  ...["zero", "one", "two"].flatMap((n) => [g(`${n}.osf`), g(`${n}.tf`), g(`${n}.tosf`), g(`${n}.numr`), g(`${n}.dnom`)]),
  g("a.ss01"),
  g("A.ss02"),
  g("a.cv01"),
  g("a.salt"),
];

test("feature blocks the user wrote are found, and commented ones are not", () => {
  assert.deepEqual([...definedFeatures("languagesystem DFLT dflt;\nfeature liga {\n} liga;\n# feature smcp {\nfeature ss01{ } ss01;")], ["liga", "ss01"]);
  assert.deepEqual([...definedFeatures('featureNames { name "feature onum {"; };')], []);
});

test("suffixes become features in a fixed order with longest ligatures first", () => {
  const code = autoFeatures(font, "");
  const tags = [...code.matchAll(/^feature (\w{4}) \{/gm)].map((m) => m[1]);
  assert.deepEqual(tags, ["numr", "dnom", "frac", "case", "liga", "dlig", "zero", "smcp", "c2sc", "onum", "tnum", "salt", "cv01", "ss01", "ss02"]);
  assert.match(code, /feature liga \{\n {2}sub f f i by f_i;|sub f f i by f_f_i;\n {2}sub f i by f_i;/);
  assert.ok(code.indexOf("sub f f i by f_f_i;") < code.indexOf("sub f i by f_i;"));
  assert.doesNotMatch(code, /x_y/, "a ligature needs every part in the font");
  assert.match(code, /feature dlig \{\n {2}sub f l by f_l\.dlig;\n\} dlig;/);
  assert.match(code, /feature smcp \{\n {2}sub a by a\.sc;\n\} smcp;/);
  assert.match(code, /feature c2sc \{\n {2}sub A by a\.sc;\n\} c2sc;/);
  assert.match(code, /sub zero\.tf by zero\.tosf;/);
  assert.match(code, /feature tnum \{\n {2}sub zero by zero\.tf;[\s\S]*sub zero\.osf by zero\.tosf;/);
  assert.match(code, /sub \[zero one two\] by \[zero\.numr one\.numr two\.numr\];/);
  assert.match(code, /sub \[zero\.numr one\.numr two\.numr\] slash' by fraction;/);
  assert.match(code, /sub \[fraction zero\.dnom one\.dnom two\.dnom\] \[zero\.numr one\.numr two\.numr\]' by \[zero\.dnom one\.dnom two\.dnom\];/);
});

test("small caps named after capitals, Adobe case forms and slashed zeros are picked up", () => {
  const code = autoFeatures([g("A", 0x41), g("a", 0x61), g("A.sc"), g("zero", 0x30), g("zero.slash"), g("parenleft", 0x28), g("parenleft.cap")], "");
  assert.match(code, /feature smcp \{\n {2}sub a by A\.sc;\n\} smcp;/);
  assert.match(code, /feature c2sc \{\n {2}sub A by A\.sc;\n\} c2sc;/);
  assert.match(code, /feature case \{\n {2}sub parenleft by parenleft\.cap;\n\} case;/);
  assert.match(code, /feature zero \{\n {2}sub zero by zero\.slash;\n\} zero;/);
});

test("features the user wrote are left out of the generated code", () => {
  const code = autoFeatures(font, "feature liga {\n  sub f i by f_i;\n} liga;\nfeature ss01 { sub a by a.ss01; } ss01;");
  assert.doesNotMatch(code, /feature liga/);
  assert.doesNotMatch(code, /feature ss01/);
  assert.match(code, /feature ss02/);
  assert.equal(autoFeatures([g("A", 0x41), g("B", 0x42)], ""), "");
});

test("export adds the generated code to every source and leaves the document untouched", async () => {
  const { kind: _k, ...A } = { ...glyph("A"), unicodes: [0x41] };
  const { kind: _k2, ...Ass01 } = glyph("A.ss01");
  const snap: ProjectSnapshot = {
    name: "Fixture",
    path: "/fonts/Fixture.designspace",
    format: "designspace",
    warnings: [],
    sources: ["S0", "S1"].map((id, i) => ({
      id: `${id}.ufo`,
      name: id,
      path: `/fonts/${id}.ufo`,
      location: { wght: i * 100 },
      info: {},
      lib: {},
      features: i === 0 ? "languagesystem DFLT dflt;\n" : "",
      groups: {},
      kerning: [],
      layers: [{ name: "public.default", isDefault: true, lib: {}, glyphs: [A, Ass01] }],
    })),
  };
  const requests: ExportRequest[] = [];
  const studio = createStudio({
    platform: "linux",
    t: (k: string) => k,
    projectBackend: { pick: async () => null, load: async () => snap },
    exportBackend: { pickFolder: async () => "/out", run: async (r) => (requests.push(r), { folder: r.folder, fonts: [] }) },
  });
  studio.registry.register(featuresModule);
  await studio.api.project.openPath("/fonts/Fixture.designspace");
  assert.equal(await studio.api.exports.run("staticOtf"), true);
  const sent = requests[0].sources.map((s) => [s.path, s.features]);
  assert.deepEqual(sent, [
    ["/fonts/S0.ufo", "languagesystem DFLT dflt;\n\nfeature ss01 {\n  sub A by A.ss01;\n} ss01;\n"],
    ["/fonts/S1.ufo", "feature ss01 {\n  sub A by A.ss01;\n} ss01;\n"],
  ]);
  assert.equal(studio.api.project.unsaved.count(), 0);
});
