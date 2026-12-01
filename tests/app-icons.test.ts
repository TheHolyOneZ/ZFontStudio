import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root));
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const RGBA = 6;

function pngHeader(bytes: Buffer) {
  if (!bytes.subarray(0, 8).equals(PNG)) return null;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), depth: bytes[24], colour: bytes[25] };
}

function icnsEntries(bytes: Buffer) {
  const out: { type: string; data: Buffer }[] = [];
  for (let pos = 8; pos < bytes.length; ) {
    const length = bytes.readUInt32BE(pos + 4);
    out.push({ type: bytes.toString("latin1", pos, pos + 4), data: bytes.subarray(pos + 8, pos + length) });
    pos += length;
  }
  return out;
}

const config = JSON.parse(read("src-tauri/tauri.conf.json").toString()) as { bundle: { icon: string[] } };
const bundled = config.bundle.icon.map((icon) => `src-tauri/${icon}`);

test("the window icon Tauri embeds on macOS and Linux holds four bytes per pixel", () => {
  const first = bundled.find((icon) => icon.endsWith(".png"));
  assert.ok(first, "the bundle needs a PNG icon");
  const header = pngHeader(read(first));
  assert.ok(header);
  assert.deepEqual([header.depth, header.colour], [8, RGBA], `${first} must be 8-bit RGBA`);
});

test("every app icon PNG is 8-bit RGBA", () => {
  const pngs = [
    ...readdirSync(new URL("src-tauri/icons/", root)).filter((f) => f.endsWith(".png")).map((f) => `src-tauri/icons/${f}`),
    ...readdirSync(new URL("src-tauri/icons/source/", root)).filter((f) => f.endsWith(".png")).map((f) => `src-tauri/icons/source/${f}`),
    ...readdirSync(new URL("public/", root)).filter((f) => f.endsWith(".png")).map((f) => `public/${f}`),
  ];
  assert.ok(pngs.length > 10);
  for (const path of pngs) {
    const header = pngHeader(read(path));
    assert.ok(header, `${path} is not a PNG`);
    assert.deepEqual([header.depth, header.colour], [8, RGBA], `${path} must be 8-bit RGBA`);
  }
});

test("the PNG sizes inside the macOS icon are 8-bit too", () => {
  const entries = icnsEntries(read("src-tauri/icons/icon.icns"));
  const pngs = entries.filter((e) => pngHeader(e.data));
  assert.ok(pngs.length >= 8);
  for (const entry of pngs) {
    const header = pngHeader(entry.data)!;
    assert.equal(header.depth, 8, `icns entry ${entry.type} must be 8-bit`);
  }
});
