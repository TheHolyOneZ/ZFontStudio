import { test } from "node:test";
import assert from "node:assert/strict";
import { RULER_PX, rulerHit, tickStep } from "../src/modules/glyphs/rulers.ts";

test("rulerHit classifies canvas regions", () => {
  assert.equal(rulerHit(150, 150), null);
  assert.equal(rulerHit(150, RULER_PX - 1), "x");
  assert.equal(rulerHit(RULER_PX - 1, 150), "y");
  assert.equal(rulerHit(5, 5), null);
  assert.equal(rulerHit(150, RULER_PX), null);
  assert.equal(rulerHit(RULER_PX, 150), null);
});

const SERIES = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000];

test("tickStep picks the smallest nice step keeping ticks >= ~52px apart", () => {
  for (const scale of [0.05, 0.2, 0.5, 1, 2, 5, 20, 200]) {
    const step = tickStep(scale);
    assert.ok(step * scale >= 52 - 1e-9, `spacing too tight at scale ${scale}: ${step}`);
    const idx = SERIES.indexOf(step);
    if (idx > 0) assert.ok(SERIES[idx - 1] * scale < 52, `smaller step would fit at scale ${scale}`);
  }
  assert.equal(tickStep(0), 1000);
  assert.equal(tickStep(-1), 1000);
});

test("tickStep shrinks as zoom grows", () => {
  let prev = Infinity;
  for (const scale of [0.01, 0.1, 1, 10, 100, 1000]) {
    const step = tickStep(scale);
    assert.ok(step <= prev, `step grew with zoom at ${scale}`);
    prev = step;
  }
});
