import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cssVarsFor, deriveTokens, parseAppearance, presetById, PRESETS, TOKEN_KEYS, tokensFor, DEFAULT_APPEARANCE } from "../src/lib/themeTokens.ts";
import { normalizeHex } from "../src/lib/color.ts";

test("every preset gives a valid colour for every token", () => {
  for (const p of PRESETS) {
    const tokens = deriveTokens(p);
    for (const key of TOKEN_KEYS) assert.ok(normalizeHex(tokens[key]), `${p.id}.${key} = ${tokens[key]}`);
  }
  assert.equal(new Set(PRESETS.map((p) => p.id)).size, PRESETS.length);
});

test("the stylesheet defaults are exactly the painted Ink theme", () => {
  const css = readFileSync(new URL("../src/design/tokens.css", import.meta.url), "utf8");
  const root = css.slice(css.indexOf(":root {"), css.indexOf("}"));
  const vars = cssVarsFor(deriveTokens(presetById("ink", "dark")), "dark");
  for (const [name, value] of Object.entries(vars)) {
    if (name === "color-scheme") continue;
    assert.ok(root.includes(`${name}: ${value};`), `${name} should be ${value} in tokens.css`);
  }
});

test("a custom accent moves the accent family along", () => {
  const app = { ...DEFAULT_APPEARANCE, custom: { ink: { accent: "#5fd0b5" } } };
  const tokens = tokensFor(app, "dark");
  assert.equal(tokens.accent, "#5fd0b5");
  assert.equal(tokens.focus, "#5fd0b5");
  assert.equal(tokens.selection, "#5fd0b5");
});

test("broken saved appearances fall back to defaults", () => {
  assert.deepEqual(parseAppearance(null), DEFAULT_APPEARANCE);
  const parsed = parseAppearance({ darkPreset: "nope", radius: 42, custom: { ink: { accent: "zz" }, ghost: { accent: "#fff" } } });
  assert.equal(parsed.darkPreset, "ink");
  assert.equal(parsed.radius, 2);
  assert.deepEqual(parsed.custom, {});
});
