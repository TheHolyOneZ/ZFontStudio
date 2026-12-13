import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { interpolate, matchLocale, translate, LOCALES } from "../src/lib/locale.ts";

test("browser tags map onto the shipped locales", () => {
  assert.equal(matchLocale("de-AT"), "de");
  assert.equal(matchLocale("zh-Hant-HK"), "zh-TW");
  assert.equal(matchLocale("zh"), "zh-CN");
  assert.equal(matchLocale("pt-PT"), "pt-BR");
  assert.equal(matchLocale("EN-us"), "en");
  assert.equal(matchLocale("xx"), null);
});

test("plural forms follow each language's rules and fall back to English", () => {
  const en = { "n_one": "{count} glyph", "n_other": "{count} glyphs", only: "English only" };
  const ru = { "n_one": "{count} глиф", "n_few": "{count} глифа", "n_many": "{count} глифов", "n_other": "{count} глифа" };
  const rules = new Intl.PluralRules("ru");
  assert.equal(translate(ru, en, rules, "n", { count: 1 }), "1 глиф");
  assert.equal(translate(ru, en, rules, "n", { count: 3 }), "3 глифа");
  assert.equal(translate(ru, en, rules, "n", { count: 11 }), "11 глифов");
  assert.equal(translate(ru, en, rules, "only"), "English only");
  assert.equal(translate(ru, en, rules, "missing"), "missing");
});

test("placeholders are filled and unknown ones are left alone", () => {
  assert.equal(interpolate("Open {path}: {why}", { path: "a.ufo" }), "Open a.ufo: {why}");
});

test("every shipped locale file is listed and names itself", () => {
  const dir = new URL("../src/locales/", import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => f.replace(".json", "")).sort();
  assert.deepEqual(files, LOCALES.map((l) => l.code).sort());
  for (const l of LOCALES) {
    const data = JSON.parse(readFileSync(new URL(`${l.code}.json`, dir), "utf8")) as Record<string, string>;
    assert.equal(data["lang.name"], l.name);
  }
});
