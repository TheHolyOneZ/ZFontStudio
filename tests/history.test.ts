import { test } from "node:test";
import assert from "node:assert/strict";
import { createStore } from "../src/core/document/store.ts";
import { createHistory } from "../src/core/document/history.ts";
import { keys, scopeOf, type GlyphRecord } from "../src/core/document/model.ts";
import { A, AV, B, glyph, kern, moved } from "./fixtures.ts";

function setup() {
  const store = createStore();
  store.replaceAll([
    [A, glyph("A")],
    [B, glyph("B")],
  ]);
  const history = createHistory(store, { now: () => 0 });
  return { store, history };
}

const label = (key: string) => ({ key });

test("a transaction applies, undoes and redoes", () => {
  const { store, history } = setup();
  const before = store.get<GlyphRecord>(A)!;
  history.transact(label("move"), (tx) => tx.set(A, moved(tx.get<GlyphRecord>(A)!, 10)));
  assert.equal(store.get<GlyphRecord>(A)!.contours[0].points[0].x, 10);
  assert.deepEqual(history.undo(), { label: label("move"), applied: 1, skipped: 0 });
  assert.equal(store.get(A), before);
  history.redo();
  assert.equal(store.get<GlyphRecord>(A)!.contours[0].points[0].x, 10);
});

test("a transaction without changes records nothing", () => {
  const { history } = setup();
  assert.equal(history.transact(label("noop"), (tx) => tx.set(A, tx.get(A)!)), null);
  assert.equal(history.canUndo(), false);
});

test("glyph undo reverts only that glyph, out of order", () => {
  const { store, history } = setup();
  history.transact(label("edit A"), (tx) => tx.set(A, moved(tx.get<GlyphRecord>(A)!, 5)));
  const bAfter = moved(store.get<GlyphRecord>(B)!, 7);
  history.transact(label("edit B"), (tx) => tx.set(B, bAfter));
  const res = history.undo(A);
  assert.equal(res?.label.key, "edit A");
  assert.equal(store.get<GlyphRecord>(A)!.contours[0].points[0].x, 0);
  assert.equal(store.get(B), bAfter);
  assert.equal(history.canUndo(A), false);
  assert.equal(history.canRedo(A), true);
});

test("a batch can be undone in one glyph and the rest stays applied", () => {
  const { store, history } = setup();
  history.transact({ key: "batch", vars: { count: 2 } }, (tx) => {
    tx.set(A, moved(tx.get<GlyphRecord>(A)!, 1));
    tx.set(B, moved(tx.get<GlyphRecord>(B)!, 1));
  });
  history.undo(B);
  assert.equal(store.get<GlyphRecord>(A)!.contours[0].points[0].x, 1);
  assert.equal(store.get<GlyphRecord>(B)!.contours[0].points[0].x, 0);
  assert.equal(history.entries()[0].status, "partial");
  const res = history.undo();
  assert.equal(res?.applied, 1);
  assert.equal(store.get<GlyphRecord>(A)!.contours[0].points[0].x, 0);
  assert.equal(history.entries()[0].status, "undone");
  history.redo();
  assert.equal(store.get<GlyphRecord>(A)!.contours[0].points[0].x, 1);
  assert.equal(store.get<GlyphRecord>(B)!.contours[0].points[0].x, 1);
});

test("font-level parts like kerning form their own scope", () => {
  const { store, history } = setup();
  const entry = history.transact(label("kern and glyph"), (tx) => {
    tx.set(AV, kern("A", "V", -40));
    tx.set(A, moved(tx.get<GlyphRecord>(A)!, 3));
  });
  assert.deepEqual([...entry!.scopes].sort(), [scopeOf(A), "font"].sort());
  history.undo(A);
  assert.equal(store.get(AV)?.kind, "kern");
  history.undo();
  assert.equal(store.get(AV), undefined);
});

test("a new change clears the redo of the scopes it touches", () => {
  const { history } = setup();
  history.transact(label("one"), (tx) => tx.set(A, moved(tx.get<GlyphRecord>(A)!, 1)));
  history.undo(A);
  assert.equal(history.canRedo(A), true);
  history.transact(label("two"), (tx) => tx.set(A, moved(tx.get<GlyphRecord>(A)!, 2)));
  assert.equal(history.canRedo(A), false);
  assert.equal(history.canRedo(), false);
});

test("redo never overwrites newer work", () => {
  const { store, history } = setup();
  history.transact(label("batch"), (tx) => {
    tx.set(A, moved(tx.get<GlyphRecord>(A)!, 1));
    tx.set(B, moved(tx.get<GlyphRecord>(B)!, 1));
  });
  history.undo();
  history.transact(label("later B"), (tx) => tx.set(B, moved(tx.get<GlyphRecord>(B)!, 50)));
  assert.equal(history.canRedo(), false);
  assert.equal(store.get<GlyphRecord>(B)!.contours[0].points[0].x, 50);
});

test("scope redo skips a part whose records changed since", () => {
  const { store, history } = setup();
  history.transact(label("batch"), (tx) => {
    tx.set(A, moved(tx.get<GlyphRecord>(A)!, 1));
    tx.set(B, moved(tx.get<GlyphRecord>(B)!, 1));
  });
  history.undo(A);
  store.write([{ key: A, before: store.get(A), after: glyph("A", 999) }], "forward");
  const res = history.redo(A);
  assert.equal(res?.applied, 0);
  assert.equal(res?.skipped, 1);
  assert.equal(store.get<GlyphRecord>(A)!.width, 999);
});

test("a gesture shows live and lands as one step", () => {
  const { store, history } = setup();
  const g = history.gesture(label("drag"));
  for (let i = 1; i <= 5; i++) g.update((tx) => tx.set(A, moved(tx.get<GlyphRecord>(A)!, 1)));
  assert.equal(store.get<GlyphRecord>(A)!.contours[0].points[0].x, 5);
  assert.equal(history.canUndo(), false);
  assert.throws(() => history.transact(label("x"), () => {}));
  g.commit();
  assert.equal(history.entries().length, 1);
  history.undo();
  assert.equal(store.get<GlyphRecord>(A)!.contours[0].points[0].x, 0);
});

test("a cancelled gesture restores the records and records nothing", () => {
  const { store, history } = setup();
  const before = store.get(A);
  const g = history.gesture(label("drag"));
  g.update((tx) => tx.set(A, moved(tx.get<GlyphRecord>(A)!, 9)));
  g.cancel();
  assert.equal(store.get(A), before);
  assert.equal(history.canUndo(), false);
  assert.equal(g.active, false);
});

test("labels name the next step", () => {
  const { history } = setup();
  history.transact({ key: "move", vars: { count: 3 } }, (tx) => tx.set(A, moved(tx.get<GlyphRecord>(A)!, 1)));
  assert.deepEqual(history.undoLabel(), { key: "move", vars: { count: 3 } });
  assert.equal(history.redoLabel(), null);
  history.undo();
  assert.deepEqual(history.redoLabel(), { key: "move", vars: { count: 3 } });
});

test("the history is capped and the oldest steps fall off", () => {
  const store = createStore();
  store.replaceAll([[A, glyph("A")]]);
  const history = createHistory(store, { limit: 3 });
  for (let i = 0; i < 5; i++) history.transact(label(`step ${i}`), (tx) => tx.set(A, moved(tx.get<GlyphRecord>(A)!, 1)));
  assert.equal(history.entries().length, 3);
  assert.equal(history.entries()[0].label.key, "step 2");
});

test("a change made in a glyph's view is undone there as a whole, font-level parts included", () => {
  const { store, history } = setup();
  history.transact(label("move"), (tx) => tx.set(A, moved(tx.get<GlyphRecord>(A)!, 5)), A);
  history.transact(label("guide"), (tx) => {
    tx.set(A, moved(tx.get<GlyphRecord>(A)!, 7));
    tx.set(keys.info("s"), { kind: "info", fields: { x: { t: "integer", v: 1 } } });
  }, A);
  const after = store.get(A);
  assert.equal(history.undoLabel(A)?.key, "guide");
  assert.deepEqual(history.undo(A), { label: label("guide"), applied: 2, skipped: 0 });
  assert.equal(store.get(keys.info("s")), undefined);
  assert.deepEqual(history.redo(A), { label: label("guide"), applied: 2, skipped: 0 });
  assert.equal(store.get(A), after);
  history.undo(A);
  assert.equal(history.undoLabel(A)?.key, "move");
});

test("undo in a glyph's view steps past a font-level change that newer work replaced", () => {
  const { store, history } = setup();
  history.transact(label("move"), (tx) => tx.set(A, moved(tx.get<GlyphRecord>(A)!, 5)), A);
  history.transact(label("guide"), (tx) => tx.set(keys.info("s"), { kind: "info", fields: { x: { t: "integer", v: 1 } } }), A);
  history.transact(label("rename"), (tx) => tx.set(keys.info("s"), { kind: "info", fields: { x: { t: "integer", v: 2 } } }));
  assert.equal(history.undoLabel(A)?.key, "move");
  assert.equal(history.undo(A)?.applied, 1);
  assert.equal(history.undo(A), null);
  assert.deepEqual(store.get(keys.info("s")), { kind: "info", fields: { x: { t: "integer", v: 2 } } });
});

test("a batch undone from its own view comes back as a whole, from another glyph only that glyph's part does", () => {
  const { store, history } = setup();
  const before = [store.get(A), store.get(B)];
  const batch = () => history.transact(label("batch"), (tx) => {
    tx.set(A, moved(tx.get<GlyphRecord>(A)!, 1));
    tx.set(B, moved(tx.get<GlyphRecord>(B)!, 1));
  }, A);
  batch();
  history.undo(A);
  assert.deepEqual([store.get(A), store.get(B)], before);
  batch();
  const changed = store.get(A);
  history.undo(B);
  assert.equal(store.get(A), changed);
  assert.equal(store.get(B), before[1]);
});

test("a step that creates or removes glyphs is never taken apart from inside another glyph", () => {
  const { store, history } = setup();
  const alpha = keys.glyph("s0", "public.default", "alpha");
  const a = store.get<GlyphRecord>(A)!;
  const b = store.get<GlyphRecord>(B)!;
  history.transact({ key: "rename" }, (tx) => {
    tx.delete(A);
    tx.set(alpha, { ...a, name: "alpha" });
    tx.set(B, { ...b, components: [{ base: "alpha", transform: [1, 0, 0, 1, 0, 0] }] });
  }, alpha);
  assert.equal(history.canUndo(B), false);
  assert.equal(history.canUndo(alpha), true);
  history.undo(alpha);
  assert.equal(store.get(A), a);
  assert.equal(store.get(B), b);
  assert.equal(store.get(alpha), undefined);
  history.redo(alpha);
  assert.equal(store.get(A), undefined);
  history.undo();
  assert.equal(store.get(A), a);
});
