import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "src");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(name) ? [p] : [];
  });
}

function imports(file: string): string[] {
  const text = readFileSync(file, "utf8");
  return [...text.matchAll(/(?:import|export)\s[^"']*?from\s+["']([^"']+)["']|import\s+["']([^"']+)["']/g)].map((m) => m[1] ?? m[2]);
}

const rel = (p: string) => relative(src, p).split(sep).join("/");

test("modules only reach the core through core/api.ts and never import each other or Tauri", () => {
  const problems: string[] = [];
  for (const file of files(join(src, "modules"))) {
    const own = rel(file).split("/").slice(0, 2).join("/");
    for (const spec of imports(file)) {
      if (!spec.startsWith(".")) {
        if (spec.startsWith("@tauri-apps/")) problems.push(`${rel(file)} imports ${spec}`);
        continue;
      }
      const target = rel(resolve(dirname(file), spec));
      const ok = target.startsWith(`${own}/`) || target === "core/api.ts" || target.startsWith("ui/");
      if (!ok) problems.push(`${rel(file)} imports ${target}`);
    }
  }
  assert.deepEqual(problems, []);
});

test("the core has no React runtime, no DOM helpers and no Tauri", () => {
  const problems: string[] = [];
  for (const file of files(join(src, "core"))) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/^import\s+(type\s+)?[^"']*from\s+["']([^"']+)["']/gm)) {
      const spec = m[2];
      const typeOnly = Boolean(m[1]);
      if (!spec.startsWith(".") && !typeOnly) problems.push(`${rel(file)} imports ${spec}`);
      if (spec.startsWith(".") && !typeOnly && !rel(resolve(dirname(file), spec)).startsWith("core/")) problems.push(`${rel(file)} imports ${spec}`);
    }
  }
  assert.deepEqual(problems, []);
});

test("the shell never imports a module", () => {
  const problems = files(join(src, "shell")).flatMap((file) =>
    imports(file)
      .filter((spec) => spec.startsWith(".") && rel(resolve(dirname(file), spec)).startsWith("modules/"))
      .map((spec) => `${rel(file)} imports ${spec}`),
  );
  assert.deepEqual(problems, []);
});
