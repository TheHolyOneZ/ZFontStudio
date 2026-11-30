import { test } from "node:test";
import assert from "node:assert/strict";
import { createStage } from "../src/core/stage.ts";

test("the stage runs entrances at once when nothing holds it", () => {
  const stage = createStage();
  let ran = 0;
  stage.whenFree(() => ran++);
  assert.equal(ran, 1);
  assert.equal(stage.busy(), false);
});

test("entrances wait for every hold, and holds are idempotent per key", () => {
  const stage = createStage();
  const order: string[] = [];
  stage.hold("intro");
  stage.hold("intro");
  stage.hold("tour");
  stage.whenFree(() => order.push("a"));
  const cancel = stage.whenFree(() => order.push("b"));
  cancel();
  stage.release("intro");
  assert.deepEqual(order, []);
  assert.equal(stage.busy(), true);
  stage.release("tour");
  assert.deepEqual(order, ["a"]);
  stage.release("tour");
  assert.deepEqual(order, ["a"]);
});

test("a screen can wait for everything except its own hold", () => {
  const stage = createStage();
  const order: string[] = [];
  stage.hold("intro");
  stage.hold("choice");
  stage.whenFree(() => order.push("choice"), "choice");
  stage.whenFree(() => order.push("start"));
  assert.equal(stage.busy("choice"), true);
  stage.release("intro");
  assert.deepEqual(order, ["choice"]);
  stage.release("choice");
  assert.deepEqual(order, ["choice", "start"]);
});
