import { test } from "node:test";
import assert from "node:assert/strict";
import { freeCodepoints, iconCss, iconFeature, iconHtml, iconName, ligatureChars, readIcons, writeIcons } from "../src/core/icons.ts";
import { validGlyphName } from "../src/core/audit.ts";

test("file names become clean, unique glyph names that work as ligatures", () => {
  const taken = new Set(["home"]);
  assert.equal(iconName("Arrow Left", taken), "arrow_left");
  assert.equal(iconName("arrow-left", new Set(["arrow_left"])), "arrow_left_2");
  assert.equal(iconName("home", taken), "home_2");
  assert.equal(iconName("24px", taken), "icon_24px");
  assert.equal(iconName("Café", taken), "cafe");
  assert.equal(iconName("***", taken), "icon");
  for (const n of ["arrow_left", "icon_24px", "cafe", "icon"]) assert.ok(validGlyphName(n), n);
});

test("private use code points skip the ones already taken", () => {
  assert.deepEqual(freeCodepoints(new Set([0xe000, 0xe002]), 3), [0xe001, 0xe003, 0xe004]);
  assert.equal(freeCodepoints(new Set(), 7000).length, 0xf8ff - 0xe000 + 1);
});

test("the ligature feature types each name out, longest first, and skips what cannot be typed", () => {
  const icons = new Map([
    ["home", "home"],
    ["home_2", "home_2"],
    ["x", "x"],
    ["gone", "gone"],
    ["euro", "eur€"],
  ]);
  const glyph = (cp: number) => (cp === 0x5f ? "underscore" : cp === 0x32 ? "two" : /[a-z]/.test(String.fromCodePoint(cp)) ? String.fromCodePoint(cp) : undefined);
  const fea = iconFeature(icons, glyph, (n) => n !== "gone");
  assert.equal(fea, "feature liga {\n  lookup icon_names {\n    sub h o m e underscore two by home_2;\n    sub h o m e by home;\n  } icon_names;\n} liga;");
  assert.equal(iconFeature(new Map(), glyph, () => true), "");
  assert.deepEqual(ligatureChars(["ab", "b_"]), [0x5f, 0x61, 0x62]);
});

test("the icon list round-trips through the font lib and an empty list removes the key", () => {
  const lib = writeIcons({ other: { t: "string", v: "kept" } }, new Map([["home", "home"]]));
  assert.deepEqual([...readIcons(lib)], [["home", "home"]]);
  assert.equal(lib.other.t, "string");
  assert.equal("com.zfontstudio.icons" in writeIcons(lib, new Map()), false);
});

test("CSS and the cheat sheet reference the font and escape names", () => {
  const css = iconCss('My "Icons"', "My Icons.woff2", [{ name: "home", code: 0xe000 }]);
  assert.match(css, /font-family: "My \\"Icons\\"";/);
  assert.match(css, /src: url\("My%20Icons\.woff2"\) format\("woff2"\);/);
  assert.match(css, /\.icon-home::before \{\n  content: "\\e000";\n\}/);
  const page = iconHtml("icons.css", [{ name: "home", code: 0xe000 }], { title: "Icons <test>", intro: "Use them.", name: "Name", code: "Code", className: "Class" }, "en");
  assert.match(page, /<title>Icons &lt;test&gt;<\/title>/);
  assert.match(page, /<code>U\+E000<\/code>/);
  assert.ok(!page.includes("<!--"));
});
