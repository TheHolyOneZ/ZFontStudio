import { test } from "node:test";
import assert from "node:assert/strict";
import { createStore } from "../src/core/document/store.ts";
import { createHistory } from "../src/core/document/history.ts";
import { keys, type GroupRecord } from "../src/core/document/model.ts";
import { groupNames, groupOf, setGroup, validGroupName } from "../src/core/kernGroups.ts";
import { kern } from "./fixtures.ts";

const group = (name: string, ...members: string[]): [string, GroupRecord] => [keys.group("s", name), { kind: "group", name, members }];

test("a glyph belongs to one group per side, and moving it keeps pairs that still use the old group", () => {
  const store = createStore();
  store.replaceAll([group("public.kern1.O", "O", "Q"), group("public.kern1.H", "H"), group("public.kern2.O", "O"), group("sets", "O"), [keys.kern("s", "public.kern1.H", "V"), kern("public.kern1.H", "V", -5)]]);
  const history = createHistory(store);
  const members = (name: string) => store.get<GroupRecord>(keys.group("s", name))?.members;
  assert.deepEqual([groupOf(store, "s", "O", "first"), groupOf(store, "s", "O", "second"), groupOf(store, "s", "H", "second")], ["O", "O", null]);
  assert.deepEqual(groupNames(store, "s", "first"), ["H", "O"]);
  history.transact({ key: "g" }, (tx) => setGroup(store, tx, "s", ["Q", "H"], "first", "round"));
  assert.deepEqual([members("public.kern1.O"), members("public.kern1.round"), members("public.kern1.H")], [["O"], ["Q", "H"], []]);
  history.transact({ key: "g" }, (tx) => setGroup(store, tx, "s", ["O"], "first", null));
  assert.equal(members("public.kern1.O"), undefined);
  assert.deepEqual(members("public.kern2.O"), ["O"]);
  assert.deepEqual(members("sets"), ["O"]);
  assert.equal(history.transact({ key: "g" }, (tx) => setGroup(store, tx, "s", ["Q"], "first", "round")), null);
});

test("group names that would break other tools are refused", () => {
  assert.deepEqual(["O", "@O_left", "a b", "", 'x"', "Ö.alt"].map(validGroupName), [true, true, false, false, false, true]);
});
