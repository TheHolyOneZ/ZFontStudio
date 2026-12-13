import { test } from "node:test";
import assert from "node:assert/strict";
import { completions, definedClasses, lineCol, tokenize } from "../src/modules/featurecode/syntax.ts";

const kinds = (text: string) => tokenize(text).filter((t) => t.kind !== "space").map((t) => `${t.kind}:${text.slice(t.start, t.end)}`);

test("feature code splits into keywords, classes, names, numbers, strings and comments", () => {
  assert.deepEqual(kinds('feature liga { sub f i by f_i; } liga; # done'), [
    "keyword:feature",
    "name:liga",
    "punct:{",
    "keyword:sub",
    "name:f",
    "name:i",
    "keyword:by",
    "name:f_i",
    "punct:;",
    "punct:}",
    "name:liga",
    "punct:;",
    "comment:# done",
  ]);
  assert.deepEqual(kinds('pos @A V -40; name "x # y";'), ["keyword:pos", "class:@A", "name:V", "number:-40", "punct:;", "name:name", "string:\"x # y\"", "punct:;"]);
  const all = tokenize("a\n\tb");
  assert.equal(all.map((t) => t.end - t.start).reduce((a, b) => a + b, 0), 4);
});

test("feature and lookup tags are names even when they spell a keyword, and include paths are strings", () => {
  assert.deepEqual(kinds("feature mark { include ( ../a/mark.fea ); } mark;"), [
    "keyword:feature",
    "name:mark",
    "punct:{",
    "keyword:include",
    "punct:(",
    "string:../a/mark.fea",
    "punct:)",
    "punct:;",
    "punct:}",
    "name:mark",
    "punct:;",
  ]);
  assert.deepEqual(kinds("lookup KERN useExtension {"), ["keyword:lookup", "name:KERN", "keyword:useExtension", "punct:{"]);
  assert.deepEqual(kinds("include(x.fea);"), ["keyword:include", "punct:(", "string:x.fea", "punct:)", "punct:;"]);
  assert.deepEqual(kinds("# feature mark\nsub a by b;").slice(0, 2), ["comment:# feature mark", "keyword:sub"]);
  const text = "include ( a.fea ) ;";
  assert.equal(tokenize(text).map((t) => text.slice(t.start, t.end)).join(""), text);
});

test("classes defined in the code are found, including mark classes", () => {
  assert.deepEqual(definedClasses("@lower = [a b];\nmarkClass acutecomb <anchor 0 500> @TOP;\n@Upper=[A];"), ["@TOP", "@Upper", "@lower"]);
});

test("completion offers glyph names, keywords and classes for the word at the caret", () => {
  const glyphs = ["a", "a.sc", "aacute", "A", "Aacute", "f_i"];
  const text = "@lower = [a b];\nfeature smcp { sub aa";
  assert.deepEqual(completions(text, text.length, glyphs), { from: text.length - 2, prefix: "aa", items: ["aacute", "Aacute"] });
  const cls = "@lower = [a b];\nsub @lo";
  assert.deepEqual(completions(cls, cls.length, glyphs)?.items, ["@lower"]);
  const kw = "look";
  assert.deepEqual(completions(kw, 4, glyphs)?.items, ["lookup", "lookupflag"]);
  assert.equal(completions("# aac", 5, glyphs), null);
  assert.equal(completions('name "aac', 9, glyphs), null);
  assert.equal(completions("sub a", 5, glyphs), null);
});

test("offsets turn into line and column numbers", () => {
  assert.deepEqual(lineCol("ab\ncd", 4), [2, 2]);
  assert.deepEqual(lineCol("ab", 0), [1, 1]);
});

test("the checker gets the master's glyph names, its path and the designspace axes", async () => {
  const { createStudio } = await import("../src/core/api.ts");
  const featuresModule = (await import("../src/modules/features/index.ts")).default;
  const { glyph } = await import("./fixtures.ts");
  const box = (name: string) => {
    const { kind: _k, ...g } = glyph(name, 500);
    return { ...g, unicodes: [] };
  };
  const calls: unknown[][] = [];
  const exported: { sources: readonly { path: string; features?: string }[] }[] = [];
  const studio = createStudio({
    platform: "linux",
    t: (k: string) => k,
    projectBackend: {
      pick: async () => null,
      load: async () => ({
        name: "Fixture",
        path: "/fonts/Fixture.designspace",
        format: "designspace" as const,
        warnings: [],
        axes: [{ name: "Weight", tag: "wght", minimum: 100, default: 400, maximum: 900, map: [], hidden: false }],
        instances: [],
        sources: ["Light", "Bold"].map((style, i) => ({
          id: `${style}.ufo`,
          name: style,
          path: `/fonts/${style}.ufo`,
          location: { Weight: [100, 900][i] },
          info: {},
          lib: {},
          features: "feature liga { sub f i by f_i; } liga;\n",
          groups: {},
          kerning: [],
          layers: [{ name: "public.default", isDefault: true, lib: {}, glyphs: [box("a"), box("a.ss01"), box("f"), box("i"), box("f_i")] }],
        })),
      }),
    },
    featureBackend: { check: async (...args) => (calls.push(args), { diagnostics: [{ start: 0, end: 7, message: "x", error: true }], features: ["ss01"] }) },
    exportBackend: { pickFolder: async () => "/out", run: async (r) => (exported.push(r), { folder: r.folder, fonts: [] }) },
  });
  studio.registry.register(featuresModule);
  await studio.api.project.openPath("/fonts/Fixture.designspace");
  assert.equal(studio.api.featureCode.available(), true);
  const found = await studio.api.featureCode.check("Light.ufo", "feature");
  assert.equal(found.diagnostics.length, 1);
  assert.deepEqual(found.features, ["ss01"]);
  const [text, glyphs, path, axes] = calls[0] as [string, string[], string, { tag: string; minimum: number }[]];
  assert.equal(text, "feature");
  assert.deepEqual([...glyphs].sort(), ["a", "a.ss01", "f", "f_i", "i"]);
  assert.equal(path, "/fonts/Light.ufo");
  assert.deepEqual(axes.map((a) => [a.tag, a.minimum]), [["wght", 100]]);
  assert.match(studio.api.featureCode.generated("Light.ufo"), /feature ss01 \{\n {2}sub a by a\.ss01;/);
  assert.doesNotMatch(studio.api.featureCode.generated("Light.ufo"), /feature liga/);
  assert.equal(studio.api.featureCode.generated("Light.ufo", ["ss01"]), "");
  assert.equal(await studio.api.exports.run("staticTtf"), true);
  const light = exported[0].sources.find((s) => s.path === "/fonts/Light.ufo");
  assert.equal(light?.features, undefined);
});

test("after undo the caret lands at the end of the text that changed", async () => {
  const { changedEnd, sentence } = await import("../src/modules/featurecode/syntax.ts");
  assert.equal(changedEnd("sub a by b;", "sub a by a.sc;"), 13);
  assert.equal(changedEnd("abc def", "abc"), 3);
  assert.equal(changedEnd("abc", "abc xyz"), 7);
  assert.equal(changedEnd("aaaa", "aa"), 2);
  assert.equal(changedEnd("same", "same"), 4);
  assert.equal(sentence("glyph not in font"), "Glyph not in font");
});
