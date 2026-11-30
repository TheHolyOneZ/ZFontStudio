import { iconFeature, readIcons, type LibRecord, type ModuleManifest, type StudioApi } from "../../core/api.ts";
import { IconNotice } from "./IconNotice.tsx";
import { exportIcons, hasIcons, importIcons, masterId } from "./state.ts";

const ready = (api: StudioApi) => !!masterId(api) && api.files.available() && !api.exports.running();

function write(api: StudioApi, source: string): string {
  const lib = api.document.get<LibRecord>(api.keys.lib(source))?.value ?? {};
  const icons = readIcons(lib);
  if (icons.size === 0) return "";
  const layer = api.glyphs.defaultLayer(source);
  if (!layer) return "";
  const rows = api.glyphs.ordered(source, layer);
  const byUnicode = new Map<number, string>();
  for (const r of rows) if (r.unicode !== null && !byUnicode.has(r.unicode)) byUnicode.set(r.unicode, r.name);
  const names = new Set(rows.map((r) => r.name));
  return iconFeature(icons, (cp) => byUnicode.get(cp), (n) => names.has(n));
}

const manifest: ModuleManifest = {
  id: "icons",
  name: "module.icons",
  modes: ["designer", "beginner"],
  contributes: {
    commands: [
      { id: "icons.import", title: "command.iconsImport", enabled: ready, run: (api) => importIcons(api) },
      { id: "icons.export", title: "command.iconsExport", enabled: (api) => ready(api) && hasIcons(api), run: (api) => exportIcons(api) },
    ],
    featureWriters: [{ id: "icons.liga", write }],
    notices: [{ id: "icons.result", component: IconNotice, order: 3 }],
  },
};

export default manifest;
