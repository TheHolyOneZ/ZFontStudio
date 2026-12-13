import { createStudio } from "../src/core/api.ts";
import { t } from "../src/lib/i18n.ts";
import type { ModuleManifest } from "../src/core/manifest.ts";

const found = import.meta.glob<ModuleManifest>("../src/modules/*/index.{ts,tsx}", { eager: true, import: "default" });

export function check(): string {
  const studio = createStudio({ version: "bootcheck", platform: "win32", t });
  studio.install(Object.values(found));
  return `install-ok: ${Object.keys(found).length} modules, ${studio.settings.snapshot ? "settings-defined" : ""}`;
}
