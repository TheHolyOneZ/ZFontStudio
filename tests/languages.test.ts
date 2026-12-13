import { test } from "node:test";
import assert from "node:assert/strict";
import { coverageOf, languageChars, languageSets, scriptOf } from "../src/core/languages.ts";
import { charset } from "../src/core/charsets.ts";

const chars = (code: string) => String.fromCodePoint(...languageChars(code));

test("languages carry the letters their spelling needs, in both cases", () => {
  for (const c of "ÄÖÜäöüß") assert.ok(chars("de").includes(c), `de ${c}`);
  for (const c of "ĄĆĘŁŃÓŚŹŻąćęłńóśźż") assert.ok(chars("pl").includes(c), `pl ${c}`);
  for (const c of "ÇĞİÖŞÜçğıöşü") assert.ok(chars("tr").includes(c), `tr ${c}`);
  for (const c of "ΑαΩωΆά") assert.ok(chars("el").includes(c), `el ${c}`);
  for (const c of "АаЁёЯя") assert.ok(chars("ru").includes(c), `ru ${c}`);
<<<<<<< HEAD
  for (const c of "അഇഈഉഊഋഎഏഒഓഔകഖഗഘങചജഞടണതനഩപബമയരറലളഴവശഷസഹംഃാിീുൂൃൄെേൈൊോൌ്ൎ൏ൔൕൖൗ൦൫൬൭ൺൻർൽൾൿ") assert.ok(chars("ml").includes(c), `ml ${c}`);
=======
>>>>>>> ZFontStudio/working
  assert.ok(languageSets().length > 100);
  for (const l of languageSets()) assert.equal(new Set(l.chars).size, l.chars.length, l.code);
});

test("coverage says what is missing", () => {
  const western = new Set(charset("western"));
  const report = new Map(coverageOf(western).map((c) => [c.code, c]));
  assert.deepEqual(report.get("de")!.missing, []);
  assert.deepEqual(report.get("en")!.missing, []);
  assert.ok(report.get("pl")!.missing.includes("ł".codePointAt(0)!));
  assert.equal(report.get("ru")!.missing.length, report.get("ru")!.total);
  const none = coverageOf(new Set());
  assert.ok(none.every((c) => c.missing.length === c.total));
});

test("scripts are recognised by character", () => {
<<<<<<< HEAD
  assert.deepEqual([..."aΩЯ1 മは漢"].map((c) => scriptOf(c.codePointAt(0)!)), ["Latn", "Grek", "Cyrl", null, null, "Mlym", "Hira", "Hani"]);
=======
  assert.deepEqual([..."aΩЯ1 は漢"].map((c) => scriptOf(c.codePointAt(0)!)), ["Latn", "Grek", "Cyrl", null, null, "Hira", "Hani"]);
>>>>>>> ZFontStudio/working
});
