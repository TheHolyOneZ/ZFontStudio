import { test } from "node:test";
import assert from "node:assert/strict";
import { matchesFilter, matchesRule, parseRange, readSmartFilters, writeSmartFilters, SMART_FILTERS_KEY, type GlyphFacts, type SmartFilter } from "../src/core/smartFilters.ts";

const facts = (over: Partial<GlyphFacts>): GlyphFacts => ({ name: "a", unicode: 0x61, category: "lower", width: 500, contours: 2, components: 0, anchors: 1, mark: null, ...over });

test("rules test names, categories, code points, widths and parts", () => {
  assert.ok(matchesRule({ field: "name", op: "ends", value: ".SC" }, facts({ name: "a.sc" })));
  assert.ok(!matchesRule({ field: "name", op: "starts", value: "b" }, facts({})));
  assert.ok(matchesRule({ field: "category", op: "isNot", value: "upper" }, facts({})));
  assert.ok(matchesRule({ field: "codepoint", op: "between", value: "U+0041-007A" }, facts({})));
  assert.ok(!matchesRule({ field: "codepoint", op: "between", value: "0400-04FF" }, facts({})));
  assert.ok(!matchesRule({ field: "codepoint", op: "between", value: "0041-007A" }, facts({ unicode: null })));
  assert.ok(matchesRule({ field: "width", op: "less", value: "600" }, facts({})));
  assert.ok(matchesRule({ field: "width", op: "is", value: "" }, facts({})));
  assert.ok(matchesRule({ field: "components", op: "no", value: "" }, facts({})));
  assert.ok(matchesRule({ field: "contours", op: "no", value: "" }, facts({ contours: 0 })));
  assert.ok(matchesRule({ field: "encoded", op: "yes", value: "" }, facts({})));
  assert.ok(matchesRule({ field: "mark", op: "is", value: "1,0,0,1" }, facts({ mark: "1,0,0,1" })));
  assert.deepEqual(parseRange("e000"), [0xe000, 0xe000]);
  assert.deepEqual(parseRange("7A – 41"), [0x41, 0x7a]);
  assert.equal(parseRange("hello"), null);
});

test("filters combine rules with all or any", () => {
  const f: SmartFilter = { name: "Accented capitals", match: "all", rules: [{ field: "category", op: "is", value: "upper" }, { field: "components", op: "yes", value: "" }] };
  assert.ok(matchesFilter(f, facts({ category: "upper", components: 2 })));
  assert.ok(!matchesFilter(f, facts({ category: "upper" })));
  assert.ok(matchesFilter({ ...f, match: "any" }, facts({ category: "upper" })));
  assert.ok(matchesFilter({ ...f, rules: [] }, facts({})));
});

test("smart filters round-trip through the font lib and bad rules are dropped", () => {
  const filters: SmartFilter[] = [{ name: "Small caps", match: "any", rules: [{ field: "name", op: "ends", value: ".sc" }] }];
  const lib = writeSmartFilters({}, filters);
  assert.deepEqual(readSmartFilters(lib), filters);
  const broken = { [SMART_FILTERS_KEY]: { t: "array" as const, v: [{ t: "dict" as const, v: { name: { t: "string" as const, v: "X" }, rules: { t: "array" as const, v: [{ t: "dict" as const, v: { field: { t: "string" as const, v: "name" }, op: { t: "string" as const, v: "less" } } }] } } }] } };
  assert.deepEqual(readSmartFilters(broken), [{ name: "X", match: "all", rules: [] }]);
  assert.equal(writeSmartFilters(lib, [])[SMART_FILTERS_KEY], undefined);
});
