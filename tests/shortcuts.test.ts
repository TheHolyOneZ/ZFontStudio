import { test } from "node:test";
import assert from "node:assert/strict";
import { chordFromEvent, chordId, formatChord, parseChord } from "../src/core/shortcuts.ts";
import { detectPlatform } from "../src/core/platform.ts";

const ev = (key: string, mods: Partial<{ ctrl: boolean; alt: boolean; shift: boolean; meta: boolean }> = {}, code?: string) => ({
  key,
  code,
  ctrlKey: !!mods.ctrl,
  altKey: !!mods.alt,
  shiftKey: !!mods.shift,
  metaKey: !!mods.meta,
});

test("Mod means Command on a Mac and Ctrl elsewhere", () => {
  assert.equal(chordId(parseChord("Mod+Shift+Z", "mac")), "shift+meta+z");
  assert.equal(chordId(parseChord("Mod+Shift+Z", "windows")), "ctrl+shift+z");
  assert.equal(chordId(parseChord("Mod+Shift+Z", "linux")), "ctrl+shift+z");
});

test("events map to the same chord as the spec", () => {
  assert.equal(chordId(chordFromEvent(ev("Z", { meta: true, shift: true }), "mac")!), chordId(parseChord("Mod+Shift+Z", "mac")));
  assert.equal(chordId(chordFromEvent(ev("z", { ctrl: true }), "linux")!), chordId(parseChord("Mod+Z", "linux")));
  assert.equal(chordId(chordFromEvent(ev("Ω", { alt: true, meta: true }, "KeyZ"), "mac")!), chordId(parseChord("Mod+Alt+Z", "mac")));
  assert.equal(chordId(chordFromEvent(ev("!", { shift: true }, "Digit1"), "linux")!), chordId(parseChord("Shift+1", "linux")));
  assert.equal(chordFromEvent(ev("Shift", { shift: true }), "linux"), null);
});

test("named keys and plus parse", () => {
  assert.equal(parseChord("Esc", "linux").key, "escape");
  assert.equal(parseChord("Mod++", "linux").key, "+");
  assert.throws(() => parseChord("Ctrl+A+B", "linux"));
  assert.throws(() => parseChord("Ctrl+", "linux"));
});

test("chords are shown the way each platform writes them", () => {
  assert.equal(formatChord(parseChord("Mod+Shift+O", "mac"), "mac"), "⇧⌘O");
  assert.equal(formatChord(parseChord("Mod+Shift+O", "windows"), "windows"), "Ctrl+Shift+O");
  assert.equal(formatChord(parseChord("Alt+Left", "linux"), "linux"), "Alt+Left");
  assert.equal(formatChord(parseChord("Mod+Alt+T", "mac"), "mac"), "⌥⌘T");
});

test("the platform is detected from the navigator", () => {
  assert.equal(detectPlatform({ platform: "MacIntel" }), "mac");
  assert.equal(detectPlatform({ userAgentData: { platform: "Windows" } }), "windows");
  assert.equal(detectPlatform({ platform: "Linux x86_64", userAgent: "Mozilla/5.0 (X11; Linux x86_64)" }), "linux");
  assert.equal(detectPlatform(undefined), "linux");
});

test("while typing, text fields keep editing keys and app shortcuts still work", async () => {
  const { leaveToField } = await import("../src/core/shortcuts.ts");
  const key = (k: string, mods: Partial<Record<"ctrlKey" | "metaKey" | "altKey" | "shiftKey", boolean>> = {}) => ({ key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });
  assert.equal(leaveToField(key("s"), "linux"), true);
  assert.equal(leaveToField(key("Escape"), "linux"), true);
  assert.equal(leaveToField(key("s", { ctrlKey: true }), "linux"), false);
  assert.equal(leaveToField(key("4", { ctrlKey: true }), "windows"), false);
  assert.equal(leaveToField(key("z", { ctrlKey: true }), "linux"), true);
  assert.equal(leaveToField(key("Z", { ctrlKey: true, shiftKey: true }), "linux"), true);
  assert.equal(leaveToField(key("v", { metaKey: true }), "mac"), true);
  assert.equal(leaveToField(key("ArrowLeft", { ctrlKey: true }), "linux"), true);
  assert.equal(leaveToField(key("{", { ctrlKey: true, altKey: true }), "windows"), true);
  assert.equal(leaveToField(key("s", { metaKey: true }), "mac"), false);
  assert.equal(leaveToField(key("e", { ctrlKey: true }), "mac"), true);
});
