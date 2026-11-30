import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalizeLocation, normalizeValue, piecewiseMap, supportScalar, VariationModel, VariationModelError, type Location } from "../src/core/variation.ts";

interface Case {
  readonly locations: Location[];
  readonly axisOrder: string[];
  readonly values: number[];
  readonly probes: { at: Location; value: number }[];
  readonly supports: Record<string, [number, number, number]>[];
  readonly order: number[];
}

const cases: Case[] = JSON.parse(readFileSync(new URL("./data/varmodel.json", import.meta.url), "utf8"));
const close = (a: number, b: number) => Math.abs(a - b) < 1e-9;

test("supports, master order and interpolated values match fontTools", () => {
  for (const c of cases) {
    const model = new VariationModel(c.locations, c.axisOrder);
    assert.deepEqual(model.reverseMapping, c.order, JSON.stringify(c.locations));
    assert.deepEqual(model.supports.map((s) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, [...v]]))), c.supports);
    for (const p of c.probes) {
      const value = model.interpolate(p.at, c.values);
      assert.ok(close(value, p.value), `${JSON.stringify(p.at)}: ${value} vs ${p.value}`);
      const weights = model.masterWeights(p.at);
      const viaWeights = weights.reduce((sum, w, i) => sum + w * c.values[i], 0);
      assert.ok(close(viaWeights, p.value), `weights at ${JSON.stringify(p.at)}`);
    }
  }
});

test("a master's own location gives exactly that master", () => {
  const model = new VariationModel([{}, { wght: 1 }, { wght: 0.4 }]);
  assert.deepEqual(model.masterWeights({ wght: 0.4 }), [0, 0, 1]);
  assert.deepEqual(model.masterWeights({}), [1, 0, 0]);
});

test("the model refuses duplicate locations and a missing base master", () => {
  assert.throws(() => new VariationModel([{}, { wght: 1 }, { wght: 1, wdth: 0 }]), VariationModelError);
  assert.throws(() => new VariationModel([{ wght: -1 }, { wght: 1 }]), VariationModelError);
});

test("values normalize against min, default and max, and clamp outside", () => {
  assert.equal(normalizeValue(400, [100, 400, 900]), 0);
  assert.equal(normalizeValue(100, [100, 400, 900]), -1);
  assert.equal(normalizeValue(650, [100, 400, 900]), 0.5);
  assert.equal(normalizeValue(1200, [100, 400, 900]), 1);
  assert.equal(normalizeValue(50, [100, 100, 900]), 0);
  assert.deepEqual(normalizeLocation({ weight: 250 }, { weight: [100, 400, 900], width: [75, 100, 100] }), { weight: -0.5, width: 0 });
  assert.equal(supportScalar({ wght: 0.2 }, { wght: [0, 2, 3] }), 0.1);
  assert.equal(supportScalar({ wght: 2.5, wdth: 0.5 }, { wght: [0, 2, 4], wdth: [-1, 0, 1] }), 0.75);
  assert.equal(piecewiseMap(250, [[100, 20], [400, 80], [900, 200]]), 50);
  assert.equal(piecewiseMap(1000, [[100, 20], [400, 80], [900, 200]]), 300);
});
