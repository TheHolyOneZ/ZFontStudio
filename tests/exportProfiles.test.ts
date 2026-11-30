import { test } from "node:test";
import assert from "node:assert/strict";
import type { PlistDict } from "../src/core/document/model.ts";
import { cleanJobs, jobFolder, jobRequest, PROFILES_KEY, readProfiles, uniqueName, writeProfiles, type ExportProfile } from "../src/core/exportProfiles.ts";

test("profiles round-trip through the font lib and keep other keys", () => {
  const profiles: ExportProfile[] = [
    { name: "Web", jobs: ["woff2", "variableWoff2"], hint: false, folder: "/srv/site/fonts" },
    { name: "Desktop", jobs: ["otf", "ttf"], hint: true, folder: null },
  ];
  const lib = writeProfiles({ "public.glyphOrder": { t: "array", v: [] } }, profiles);
  assert.ok(lib["public.glyphOrder"]);
  const back = readProfiles(lib);
  assert.deepEqual(back, [profiles[0], { ...profiles[1], jobs: ["ttf", "otf"] }]);
  assert.equal(writeProfiles(lib, [])[PROFILES_KEY], undefined);
});

test("broken or duplicate profile entries are skipped instead of breaking the list", () => {
  const lib: PlistDict = {
    [PROFILES_KEY]: {
      t: "array",
      v: [
        { t: "string", v: "nope" },
        { t: "dict", v: { name: { t: "string", v: " " } } },
        { t: "dict", v: { name: { t: "string", v: "A" }, jobs: { t: "array", v: [{ t: "string", v: "ttf" }, { t: "string", v: "svg" }] } } },
        { t: "dict", v: { name: { t: "string", v: "A" } } },
      ],
    },
  };
  assert.deepEqual(readProfiles(lib), [{ name: "A", jobs: ["ttf"], hint: true, folder: null }]);
});

test("jobs map to export kinds and names stay unique", () => {
  assert.deepEqual(jobRequest("woff2"), { kind: "staticTtf", web: true });
  assert.deepEqual(jobRequest("variableWoff2"), { kind: "variable", web: true });
  assert.deepEqual(jobRequest("instancesOtf"), { kind: "instancesOtf", web: false });
  assert.equal(jobFolder(["ttf", "instancesTtf"], "instancesTtf", "/out"), "/out/instances");
  assert.equal(jobFolder(["ttf", "instancesTtf"], "ttf", "/out"), "/out");
  assert.equal(jobFolder(["otf", "instancesTtf"], "instancesTtf", "/out"), "/out");
  assert.equal(jobFolder(["otf", "instancesOtf"], "instancesOtf", "C:\\fonts"), "C:\\fonts\\instances");
  assert.deepEqual(cleanJobs(["otf", "bogus", "ttf"]), ["ttf", "otf"]);
  assert.equal(uniqueName("Web", ["Web", "Web 2"]), "Web 3");
  assert.equal(uniqueName("  ", []), "Profile");
});
