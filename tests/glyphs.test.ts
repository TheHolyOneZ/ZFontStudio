import { test } from "node:test";
import assert from "node:assert/strict";
import { createStudio, matchesGlyph as matches } from "../src/core/api.ts";
import type { ProjectSnapshot } from "../src/core/document/snapshot.ts";
import { sessionFor } from "../src/modules/glyphs/session.ts";
import { glyph } from "./fixtures.ts";

const t = (key: string) => key;
const plain = (name: string, unicodes: number[] = []) => {
  const { kind: _k, ...g } = glyph(name);
  return { ...g, unicodes };
};

const snapshot: ProjectSnapshot = {
  name: "Order",
  path: "/fonts/Order.ufo",
  format: "ufo",
  warnings: [],
  sources: [
    {
      id: "Order.ufo",
      name: "Order",
      path: "/fonts/Order.ufo",
      location: {},
      info: { unitsPerEm: { t: "integer", v: 2048 }, ascender: { t: "integer", v: 1638 }, xHeight: { t: "real", v: 1062.5 } },
      lib: {
        "public.glyphOrder": {
          t: "array",
          v: [
            { t: "string", v: "space" },
            { t: "string", v: "B" },
            { t: "string", v: "missing" },
            { t: "string", v: "A" },
          ],
        },
      },
      features: "",
      groups: {},
      kerning: [],
      layers: [
        { name: "public.background", isDefault: false, lib: {}, glyphs: [] },
        {
          name: "public.default",
          isDefault: true,
          lib: {},
          glyphs: [plain("A", [0x41]), plain("B", [0x42]), plain("space", [0x20]), plain("zeta", [0x3b6]), plain("acute.cap")],
        },
      ],
    },
  ],
};

async function opened() {
  const studio = createStudio({ platform: "linux", t, projectBackend: { pick: async () => null, load: async () => snapshot } });
  await studio.api.project.openPath("/fonts/Order.ufo");
  return studio.api;
}

test("the glyph list follows public.glyphOrder and puts the rest after it by name", async () => {
  const api = await opened();
  const layer = api.glyphs.defaultLayer("Order.ufo");
  assert.equal(layer, "public.default");
  assert.deepEqual(
    api.glyphs.ordered("Order.ufo", layer!).map((r) => r.name),
    ["space", "B", "A", "acute.cap", "zeta"],
  );
});

test("search finds glyphs by name, by the character itself and by code point", () => {
  const zeta = { name: "zeta", unicode: 0x3b6 };
  assert.ok(matches(zeta, ""));
  assert.ok(matches(zeta, "ZET"));
  assert.ok(matches(zeta, "ζ"));
  assert.ok(matches(zeta, "03B6"));
  assert.ok(matches(zeta, "U+03b6"));
  assert.ok(matches(zeta, "uni03B6"));
  assert.equal(matches(zeta, "0x41"), false);
  assert.equal(matches({ name: "acute.cap", unicode: null }, "00B4"), false);
});

test("metrics come from fontinfo and fall back to proportions of the em", async () => {
  const api = await opened();
  assert.deepEqual(api.glyphs.metrics("Order.ufo"), { unitsPerEm: 2048, ascender: 1638, descender: -512, xHeight: 1062.5, capHeight: null });
});

test("each studio gets its own editor session", async () => {
  const a = await opened();
  const b = await opened();
  assert.equal(sessionFor(a), sessionFor(a));
  assert.notEqual(sessionFor(a), sessionFor(b));
  const s = sessionFor(a);
  let heard = 0;
  const off = s.subscribe(() => heard++);
  s.notify();
  off();
  s.notify();
  assert.equal(heard, 1);
});
