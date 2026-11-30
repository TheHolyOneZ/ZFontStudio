import { test } from "node:test";
import assert from "node:assert/strict";
import { createBridge, samePeer, type BridgeBackend, type BridgeMessage } from "../src/core/bridge.ts";
import { openTarget } from "../src/core/files.ts";
import { familyName, sameFile } from "../src/modules/bridge/logic.ts";

function fake(overrides: Partial<BridgeBackend> = {}) {
  const sent: BridgeMessage[] = [];
  let open: ((paths: string[]) => void) | null = null;
  const backend: BridgeBackend = {
    start: async () => true,
    stop: async () => undefined,
    manager: async () => ({ app: "zfontmanager", version: "0.20.0", capabilities: ["test-install", "end-test"] }),
    send: async (m) => {
      sent.push(m);
      return { type: "ack" };
    },
    testFolder: async () => "/tmp/t",
    takePending: async () => ["/a.ufo"],
    onOpen: async (l) => {
      open = l;
      return () => undefined;
    },
    onChanged: async () => () => undefined,
    ...overrides,
  };
  return { backend, sent, fire: (paths: string[]) => open?.(paths) };
}

test("the bridge only offers what a running manager says it handles", async () => {
  const { backend, sent } = fake();
  const bridge = createBridge(backend);
  assert.equal(bridge.supports("test-install"), false);
  assert.equal(await bridge.send({ type: "end-test", family: "A" }), null);
  await bridge.start();
  assert.equal(bridge.supports("test-install"), false);
  await bridge.refresh();
  assert.equal(bridge.supports("test-install"), true);
  assert.equal(bridge.supports("reveal-in-library"), false);
  assert.deepEqual(await bridge.send({ type: "end-test", family: "A" }), { type: "ack" });
  assert.deepEqual(sent, [{ type: "end-test", family: "A" }]);
  await bridge.stop();
  assert.equal(bridge.manager(), null);
  assert.equal(bridge.running(), false);
});

test("a manager that stops answering is forgotten, and listeners hear about it once", async () => {
  const { backend } = fake({
    send: async () => {
      throw new Error("gone");
    },
  });
  const bridge = createBridge(backend);
  await bridge.start();
  await bridge.refresh();
  let heard = 0;
  bridge.subscribe(() => (heard += 1));
  assert.equal(await bridge.send({ type: "reveal-in-library", family: "A" }), null);
  assert.equal(bridge.manager(), null);
  await bridge.send({ type: "reveal-in-library", family: "A" });
  assert.equal(heard, 1);
});

test("open requests reach every listener, and peers compare by content", async () => {
  const { backend, fire } = fake();
  const bridge = createBridge(backend);
  const got: string[][] = [];
  bridge.onOpen((p) => got.push(p));
  await Promise.resolve();
  fire(["/x.otf"]);
  assert.deepEqual(got, [["/x.otf"]]);
  assert.deepEqual(await bridge.takePending(), ["/a.ufo"]);
  assert.equal(samePeer({ app: "a", version: "1", capabilities: ["x"] }, { app: "a", version: "1", capabilities: ["x"] }), true);
  assert.equal(samePeer({ app: "a", version: "1", capabilities: ["x"] }, null), false);
  assert.equal(createBridge().available(), false);
});

test("paths from the manager open as projects or fonts, and families have a fallback", () => {
  assert.equal(openTarget("/f/My.ufo/"), "project");
  assert.equal(openTarget("C:\\Fonts\\A.designspace"), "project");
  assert.equal(openTarget("/f/A.OTF"), "font");
  assert.equal(openTarget("/f/A.woff2"), "font");
  assert.equal(openTarget("/f/A.glyphs"), null);
  assert.equal(openTarget("/f/.otf"), null);
  assert.equal(sameFile("/f/A.ufo/", "/f/A.ufo"), true);
  assert.equal(sameFile("C:\\F\\a.ufo", "c:/f/A.UFO", true), true);
  assert.equal(sameFile("/f/a.ufo", "/f/A.ufo"), false);
  assert.equal(familyName({ t: "string", v: " Grotesk " }, "x"), "Grotesk");
  assert.equal(familyName({ t: "integer", v: 3 }, "Project"), "Project");
  assert.equal(familyName(undefined, " "), "Untitled");
});

test("a manager that is slow to answer is asked once, not once per poll", async () => {
  let asked = 0;
  let answer: (peer: { app: string; version: string; capabilities: string[] }) => void = () => undefined;
  const { backend } = fake({
    manager: () => {
      asked += 1;
      return new Promise((resolve) => {
        answer = resolve;
      });
    },
  });
  const bridge = createBridge(backend);
  await bridge.start();
  const first = bridge.refresh();
  const second = bridge.refresh();
  assert.equal(asked, 1);
  answer({ app: "zfontmanager", version: "0.20.0", capabilities: ["test-install"] });
  assert.equal((await first)?.app, "zfontmanager");
  assert.equal(await second, await first);
  const late = bridge.refresh();
  assert.equal(asked, 2);
  await bridge.stop();
  answer({ app: "zfontmanager", version: "0.20.0", capabilities: ["test-install"] });
  assert.equal(await late, null);
  assert.equal(bridge.manager(), null);
});
