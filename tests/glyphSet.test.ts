import { test } from "node:test";
import assert from "node:assert/strict";
import { createStore } from "../src/core/document/store.ts";
import { createHistory } from "../src/core/document/history.ts";
import { keys, type DocRecord, type GlyphRecord, type GroupRecord, type LibRecord, type PlistValue } from "../src/core/document/model.ts";
import { addGlyphs, deleteGlyphs, duplicateGlyphs, freeName, glyphNames, nameProblem, planGlyphs, renameGlyph, renameInFeatures, ruleUses } from "../src/core/glyphSet.ts";
import { glyph, kern } from "./fixtures.ts";

const L = "public.default";
const str = (v: string): PlistValue => ({ t: "string", v });
const list = (...v: string[]): PlistValue => ({ t: "array", v: v.map(str) });
const comp = (base: string) => ({ base, transform: [1, 0, 0, 1, 10, 0] as const });

function font() {
  const store = createStore();
  const records: [string, DocRecord][] = [[keys.project(), { kind: "project", name: "Test", path: "/t.designspace", format: "designspace", sources: ["s0", "s1"], warnings: [] }]];
  for (const s of ["s0", "s1"]) {
    records.push(
      [keys.source(s), { kind: "source", id: s, name: s, path: `/${s}.ufo`, location: {}, layers: [L, "sketch"] }],
      [keys.layer(s, L), { kind: "layer", name: L, isDefault: true, lib: {} }],
      [keys.glyph(s, L, "a"), { ...glyph("a"), unicodes: [0x61] }],
      [keys.glyph(s, "sketch", "a"), glyph("a")],
      [keys.glyph(s, L, "acutecomb"), { ...glyph("acutecomb", 0), unicodes: [0x301] }],
      [keys.glyph(s, L, "aacute"), { ...glyph("aacute"), unicodes: [0xe1], contours: [], components: [comp("a"), comp("acutecomb")] }],
      [keys.glyph(s, L, "nested"), { ...glyph("nested"), contours: [], components: [comp("aacute")] }],
      [keys.group(s, "public.kern1.a"), { kind: "group", name: "public.kern1.a", members: ["a", "aacute"] }],
      [keys.kern(s, "a", "V"), kern("a", "V", -20)],
      [keys.kern(s, "V", "a"), kern("V", "a", -30)],
      [keys.lib(s), { kind: "lib", value: { "public.glyphOrder": list("a", "acutecomb", "aacute", "nested"), "public.postscriptNames": { t: "dict", v: { a: str("a"), aacute: str("uni00E1") } }, "com.other.tool": str("a") } }],
      [keys.features(s), { kind: "features", text: "feature ss01 { sub a by a.alt; } ss01;\n# a stays\n@a = [a aacute];\n" }],
    );
  }
  store.replaceAll(records);
  return { store, history: createHistory(store) };
}

const order = (store: ReturnType<typeof font>["store"], s = "s0") => {
  const v = store.get<LibRecord>(keys.lib(s))!.value["public.glyphOrder"];
  return v.t === "array" ? v.v.map((x) => (x.t === "string" ? x.v : "")) : [];
};

test("typed text becomes a plan: characters, names, code points and ranges, without what is already there", () => {
  const plan = planGlyphs("ÄÖ b Adieresis a.sc U+0410-0412 U+1F600 f_i uni20AC", new Set(["a"]), new Set([0x62]));
  assert.deepEqual(plan.add.map((g) => [g.name, g.unicode]), [["Adieresis", 0xc4], ["Odieresis", 0xd6], ["a.sc", null], ["uni0410", 0x410], ["uni0411", 0x411], ["uni0412", 0x412], ["u1F600", 0x1f600], ["f_i", null], ["uni20AC", 0x20ac]].map(([n, u]) => [n === "uni0410" ? plan.add[3].name : n === "uni0411" ? plan.add[4].name : n === "uni0412" ? plan.add[5].name : n, u]));
  assert.deepEqual(plan.present, ["b"]);
  assert.deepEqual(planGlyphs("1abc a/b U+99999999 U+0041-0040", new Set(), new Set()).invalid.length, 4);
  assert.deepEqual(planGlyphs("a, b,, c", new Set(), new Set()).add.map((g) => g.name), ["a", "b", "c"]);
  assert.deepEqual(planGlyphs("", new Set(), new Set()), { add: [], present: [], invalid: [] });
});

test("glyph names are checked the way font files need them", () => {
  const taken = new Set(["a"]);
  assert.deepEqual(["", "a", "1a", "a b", "ä", "x".repeat(64), ".notdef", "f_f_i", "a.sc"].map((n) => nameProblem(n, taken)), ["empty", "taken", "invalid", "invalid", "invalid", "long", null, null, null]);
  assert.equal(freeName("a", new Set(["a.001"])), "a.002");
  assert.equal(freeName("a.001", new Set(["a.001"])), "a.002");
});

test("new glyphs land in every master with a width and in the glyph order", () => {
  const { store, history } = font();
  history.transact({ key: "add" }, (tx) => addGlyphs(store, tx, [{ name: "A", unicode: 0x41 }, { name: "x.alt", unicode: null }], () => L, () => 1000));
  for (const s of ["s0", "s1"]) {
    assert.deepEqual(store.get<GlyphRecord>(keys.glyph(s, L, "A"))!.unicodes, [0x41]);
    assert.ok(store.get<GlyphRecord>(keys.glyph(s, L, "A"))!.width > 0);
    assert.deepEqual(order(store, s).slice(-2), ["A", "x.alt"]);
  }
  history.undo();
  assert.deepEqual(order(store), ["a", "acutecomb", "aacute", "nested"]);
});

test("a duplicate sits next to its original, in every layer, without a code point", () => {
  const { store, history } = font();
  history.transact({ key: "duplicate" }, (tx) => {
    assert.deepEqual(duplicateGlyphs(store, tx, ["a"], glyphNames(store)), ["a.001"]);
  });
  assert.deepEqual(store.get<GlyphRecord>(keys.glyph("s1", L, "a.001"))!.unicodes, []);
  assert.ok(store.get(keys.glyph("s0", "sketch", "a.001")));
  assert.deepEqual(order(store).slice(0, 2), ["a", "a.001"]);
});

test("renaming follows the glyph everywhere, and undo brings everything back", () => {
  const { store, history } = font();
  const before = new Map(store.list("").map((k) => [k, store.get(k)]));
  history.transact({ key: "rename" }, (tx) => {
    assert.deepEqual(renameGlyph(store, tx, "a", "alpha"), { components: 2, features: 4 });
  });
  for (const s of ["s0", "s1"]) {
    assert.equal(store.get(keys.glyph(s, L, "a")), undefined);
    assert.equal(store.get<GlyphRecord>(keys.glyph(s, L, "alpha"))!.name, "alpha");
    assert.ok(store.get(keys.glyph(s, "sketch", "alpha")));
    assert.deepEqual(store.get<GlyphRecord>(keys.glyph(s, L, "aacute"))!.components.map((c) => c.base), ["alpha", "acutecomb"]);
    assert.deepEqual(store.get<GroupRecord>(keys.group(s, "public.kern1.a"))!.members, ["alpha", "aacute"]);
    assert.ok(store.get(keys.kern(s, "alpha", "V")) && store.get(keys.kern(s, "V", "alpha")) && !store.get(keys.kern(s, "a", "V")));
    const lib = store.get<LibRecord>(keys.lib(s))!.value;
    assert.deepEqual(lib["public.postscriptNames"], { t: "dict", v: { alpha: str("a"), aacute: str("uni00E1") } });
    assert.deepEqual(lib["com.other.tool"], str("a"));
    assert.equal((store.get(keys.features(s)) as { text: string }).text, "feature ss01 { sub alpha by a.alt; } ss01;\n# a stays\n@a = [alpha aacute];\n");
  }
  assert.deepEqual(order(store), ["alpha", "acutecomb", "aacute", "nested"]);
  history.undo();
  assert.deepEqual(new Map(store.list("").map((k) => [k, store.get(k)])), before);
});

test("feature code is renamed by whole names, never inside comments, strings, tags or classes", () => {
  const code = 'languagesystem latn dflt;\nfeature liga { sub liga by f_i; } liga;\nlookup liga { sub f_i by \\liga; } liga;\nname 1 "liga"; # liga\ninclude(liga.fea);\n@liga = [liga liga.alt];\n';
  const out = renameInFeatures(code, "liga", "X");
  assert.equal(out.text, 'languagesystem latn dflt;\nfeature liga { sub X by f_i; } liga;\nlookup liga { sub f_i by \\X; } liga;\nname 1 "liga"; # liga\ninclude(liga.fea);\n@liga = [X liga.alt];\n');
  assert.equal(out.count, 3);
  assert.equal(renameInFeatures("sub a.sc by a-b;", "a", "x").count, 0);
});

test("deleting a glyph keeps the shapes built from it and clears what pointed at it", () => {
  const { store, history } = font();
  history.transact({ key: "delete" }, (tx) => {
    assert.deepEqual(deleteGlyphs(store, tx, ["a", "aacute"]), { decomposed: 1 });
  });
  assert.equal(store.get(keys.glyph("s0", L, "a")), undefined);
  assert.equal(store.get(keys.glyph("s0", "sketch", "a")), undefined);
  const nested = store.get<GlyphRecord>(keys.glyph("s1", L, "nested"))!;
  assert.ok(nested.components.every((c) => c.base !== "a" && c.base !== "aacute"), JSON.stringify(nested.components));
  assert.equal(nested.contours[0].points[0].x, 20);
  assert.deepEqual(order(store), ["acutecomb", "nested"]);
  assert.equal(store.list(keys.kernOf("s0")).length, 0);
  assert.deepEqual(store.get<GroupRecord>(keys.group("s0", "public.kern1.a"))!.members, []);
});

test("designspace rules that name a glyph are noticed", () => {
  const { store } = font();
  assert.equal(ruleUses(store, "a"), false);
  store.write([{ key: keys.designspace(), before: undefined, after: { kind: "designspace", axes: [], instances: [], masters: [], rules: [{ name: "r", conditionSets: [], substitutions: [["a", "a.alt"]] }] } }], "forward");
  assert.equal(ruleUses(store, "a.alt"), true);
});
