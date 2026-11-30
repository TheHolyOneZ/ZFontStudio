import { test } from "node:test";
import assert from "node:assert/strict";
import { createStudio, type ExportRequest, type ExportSummary } from "../src/core/api.ts";
import type { ProjectSnapshot } from "../src/core/document/snapshot.ts";
import { keys, type GlyphRecord } from "../src/core/document/model.ts";
import { rank, score } from "../src/modules/palette/rank.ts";
import { glyph, moved } from "./fixtures.ts";

const t = (key: string) => key;
const { kind: _k, ...plainA } = glyph("A");

function snapshot(format: "ufo" | "designspace", count: number): ProjectSnapshot {
  return {
    name: "Fixture",
    path: format === "ufo" ? "/fonts/Light.ufo" : "/fonts/Fixture.designspace",
    format,
    warnings: [],
    sources: Array.from({ length: count }, (_, i) => ({
      id: `S${i}.ufo`,
      name: `S${i}`,
      path: `/fonts/S${i}.ufo`,
      location: { wght: i * 100 },
      info: {},
      lib: {},
      features: "",
      groups: {},
      kerning: [],
      layers: [{ name: "public.default", isDefault: true, lib: {}, glyphs: [plainA] }],
    })),
  };
}

const A = keys.glyph("S0.ufo", "public.default", "A");

function studioWith(snap: ProjectSnapshot, folder: string | null, run: (r: ExportRequest) => Promise<ExportSummary>) {
  const requests: ExportRequest[] = [];
  const studio = createStudio({
    platform: "linux",
    t,
    projectBackend: { pick: async () => null, load: async () => snap },
    exportBackend: {
      pickFolder: async () => folder,
      run: (r) => {
        requests.push(r);
        return run(r);
      },
    },
  });
  return { studio, requests };
}

test("exporting sends the unsaved changes with the chosen kind and folder, and keeps them unsaved", async () => {
  const { studio, requests } = studioWith(snapshot("designspace", 2), "/out", async (r) => ({
    folder: r.folder,
    fonts: [{ path: "/out/Fixture-S0.ttf", bytes: 2048 }],
  }));
  await studio.api.project.openPath("/fonts/Fixture.designspace");
  studio.api.transact({ key: "move" }, (tx) => tx.set(A, moved(tx.get<GlyphRecord>(A)!, 12)));
  assert.equal(studio.api.exports.canVariable(), true);
  assert.equal(await studio.api.exports.run("staticTtf"), true);
  assert.equal(requests[0].kind, "staticTtf");
  assert.equal(requests[0].folder, "/out");
  assert.equal(requests[0].project, "/fonts/Fixture.designspace");
  assert.equal(requests[0].sources[0].glyphs[0].glyph!.contours[0].points[0].x, 12);
  assert.deepEqual(studio.api.exports.result()?.fonts.map((f) => f.path), ["/out/Fixture-S0.ttf"]);
  assert.equal(studio.api.project.unsaved.count(), 1);
  studio.api.exports.dismiss();
  assert.equal(studio.api.exports.result(), null);
});

test("cancelling the folder picker exports nothing", async () => {
  const { studio, requests } = studioWith(snapshot("ufo", 1), null, async () => ({ folder: "", fonts: [] }));
  await studio.api.project.openPath("/fonts/Light.ufo");
  assert.equal(await studio.api.exports.run("staticTtf"), false);
  assert.equal(requests.length, 0);
  assert.equal(studio.api.exports.failure(), null);
});

test("a failed export is reported with its reason and a single UFO cannot go variable", async () => {
  const { studio } = studioWith(snapshot("ufo", 1), "/out", async () => {
    throw { kind: "compile", input: "/fonts/Light.ufo", message: "bad feature code" };
  });
  await studio.api.project.openPath("/fonts/Light.ufo");
  assert.equal(studio.api.exports.canVariable(), false);
  const seen: string[] = [];
  studio.api.events.on("export:failed", (f) => seen.push(f.kind));
  assert.equal(await studio.api.exports.run("staticTtf"), false);
  assert.deepEqual(studio.api.exports.failure(), { kind: "compile", input: "/fonts/Light.ufo", message: "bad feature code" });
  assert.deepEqual(seen, ["compile"]);
  assert.equal(studio.api.exports.running(), null);
});

test("only one export runs at a time", async () => {
  let release: () => void = () => {};
  const { studio, requests } = studioWith(
    snapshot("ufo", 1),
    "/out",
    (r) => new Promise((resolve) => (release = () => resolve({ folder: r.folder, fonts: [] }))),
  );
  await studio.api.project.openPath("/fonts/Light.ufo");
  const first = studio.api.exports.run("staticTtf");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(studio.api.exports.running(), "staticTtf");
  assert.equal(await studio.api.exports.run("staticTtf"), false);
  release();
  assert.equal(await first, true);
  assert.equal(requests.length, 1);
});

test("commands can keep themselves out of the palette", () => {
  const studio = createStudio({ platform: "linux", t });
  studio.install([
    {
      id: "demo",
      name: "module.project",
      modes: ["designer"],
      contributes: {
        commands: [
          { id: "demo.shown", title: "command.save", run: () => {} },
          { id: "demo.hidden", title: "command.fit", run: () => {}, palette: false },
        ],
      },
    },
  ]);
  assert.deepEqual(studio.api.commands.list().map((c) => c.id), ["demo.shown"]);
});

test("the palette ranks prefixes first, then word starts, then scattered letters", () => {
  const items = [
    { id: "a", label: "Zoom out" },
    { id: "b", label: "Export static fonts…" },
    { id: "c", label: "Show or hide the fill" },
    { id: "d", label: "Export variable font…" },
  ];
  assert.deepEqual(rank(items, "export").map((i) => i.id), ["b", "d"]);
  assert.deepEqual(rank(items, "fill").map((i) => i.id), ["c"]);
  assert.deepEqual(rank(items, "evf").map((i) => i.id), ["d"]);
  assert.equal(rank(items, "").length, 4);
  assert.ok(score("Zoom out", "zoom") > score("Zoom out", "out"));
  assert.equal(score("Zoom out", "qq"), 0);
});
