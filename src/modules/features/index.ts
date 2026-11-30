import type { ModuleManifest, StudioApi } from "../../core/api.ts";
import { autoFeatures } from "./auto.ts";

function write(api: StudioApi, source: string, code: string, defined: ReadonlySet<string>): string {
  const layer = api.glyphs.defaultLayer(source);
  if (!layer) return "";
  const lookup = api.glyphs.lookup(source, layer);
  const glyphs = api.glyphs.ordered(source, layer).map((r) => ({ name: r.name, unicodes: lookup(r.name)?.unicodes ?? [] }));
  return autoFeatures(glyphs, code, defined);
}

const manifest: ModuleManifest = {
  id: "features",
  name: "module.features",
  modes: ["designer", "beginner"],
  contributes: {
    featureWriters: [{ id: "features.suffixes", write }],
  },
};

export default manifest;
