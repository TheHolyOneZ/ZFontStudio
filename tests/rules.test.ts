import { test } from "node:test";
import assert from "node:assert/strict";
import { ruleMatches, ruleSwaps } from "../src/core/rules.ts";
import type { RuleRecord } from "../src/core/document/model.ts";

const narrow: RuleRecord = { name: "narrow", conditionSets: [[{ name: "width", maximum: 328 }]], substitutions: [["I", "I.narrow"]] };
const closed: RuleRecord = {
  name: "closed",
  conditionSets: [
    [{ name: "width", minimum: 0, maximum: 1000 }, { name: "weight", minimum: 0, maximum: 500 }],
    [{ name: "weight", minimum: 900 }],
  ],
  substitutions: [["S", "S.closed"]],
};
const all = new Set(["I", "I.narrow", "S", "S.closed", "S.alt"]);
const exists = (n: string) => all.has(n);

test("a rule applies when every condition of any one set holds", () => {
  assert.equal(ruleMatches(narrow, { width: 300, weight: 0 }), true);
  assert.equal(ruleMatches(narrow, { width: 329 }), false);
  assert.equal(ruleMatches(closed, { width: 500, weight: 500 }), true);
  assert.equal(ruleMatches(closed, { width: 500, weight: 700 }), false);
  assert.equal(ruleMatches(closed, { width: 2000, weight: 950 }), true);
  assert.equal(ruleMatches(narrow, { weight: 0 }), false);
});

test("matching rules swap glyph pairs in order, and later rules see earlier swaps", () => {
  assert.deepEqual([...ruleSwaps([narrow, closed], { width: 100, weight: 100 }, exists)].sort(), [["I", "I.narrow"], ["I.narrow", "I"], ["S", "S.closed"], ["S.closed", "S"]]);
  assert.deepEqual([...ruleSwaps([narrow, closed], { width: 800, weight: 700 }, exists)], []);
  const chain: RuleRecord = { name: "alt", conditionSets: [[{ name: "weight", minimum: 0 }]], substitutions: [["S", "S.alt"]] };
  const swaps = ruleSwaps([closed, chain], { width: 100, weight: 100 }, exists);
  assert.equal(swaps.get("S"), "S.alt");
  assert.equal(swaps.get("S.alt"), "S.closed");
  assert.equal(swaps.get("S.closed"), "S");
  assert.deepEqual([...ruleSwaps([{ ...narrow, substitutions: [["I", "missing"]] }], { width: 0 }, exists)], []);
});
