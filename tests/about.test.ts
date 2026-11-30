import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ABOUT_LINKS, shownUrl } from "../src/modules/settings/about.ts";

const capability = JSON.parse(readFileSync(new URL("../src-tauri/capabilities/default.json", import.meta.url), "utf8")) as {
  permissions: (string | { identifier: string; allow?: { url: string }[] })[];
};

test("the about page links to the website, the source, the developer and more projects", () => {
  assert.deepEqual(
    ABOUT_LINKS.map((l) => l.url),
    ["https://zsync.eu/zfontstudio/", "https://github.com/TheHolyOneZ/ZFontStudio", "https://github.com/TheHolyOneZ", "https://zsync.eu/"],
  );
});

test("every about link may be opened by the app and nothing else may", () => {
  const opener = capability.permissions.find((p) => typeof p !== "string" && p.identifier === "opener:allow-open-url");
  assert.ok(opener && typeof opener !== "string");
  assert.deepEqual(new Set(opener.allow?.map((a) => a.url)), new Set(ABOUT_LINKS.map((l) => l.url)));
  assert.ok(!capability.permissions.includes("opener:default"));
});

test("links are shown without the scheme and the trailing slash", () => {
  assert.equal(shownUrl("https://zsync.eu/zfontstudio/"), "zsync.eu/zfontstudio");
  assert.equal(shownUrl("https://github.com/TheHolyOneZ"), "github.com/TheHolyOneZ");
});
