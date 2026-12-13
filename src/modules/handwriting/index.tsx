import { handwritingFeatures, specFromPlist, TEMPLATE_KEY, type GlyphRecord, type LibRecord, type ModuleManifest, type StudioApi } from "../../core/api.ts";
import { ReadNotice } from "./ReadNotice.tsx";
import { importScans, openDialog, sourceId } from "./state.ts";
import { TemplateDialog } from "./TemplateDialog.tsx";
import "./handwriting.css";

const ready = (api: StudioApi) => !!sourceId(api) && api.files.available();

const manifest: ModuleManifest = {
  id: "handwriting",
  name: "module.handwriting",
  modes: ["designer", "beginner"],
  contributes: {
    commands: [
      { id: "handwriting.template", title: "command.handwritingTemplate", enabled: ready, run: (api) => openDialog(api) },
      { id: "handwriting.import", title: "command.handwritingImport", enabled: ready, run: (api) => importScans(api) },
    ],
    overlays: [{ id: "handwriting.dialog", component: TemplateDialog }],
    notices: [{ id: "handwriting.result", component: ReadNotice, order: 3 }],
    featureWriters: [
      {
        id: "handwriting.features",
        write: (api, source, _code, defined) => {
          const layer = api.glyphs.defaultLayer(source);
          const extras = specFromPlist(api.document.get<LibRecord>(api.keys.lib(source))?.value[TEMPLATE_KEY])?.extras ?? [];
          if (!layer || extras.length === 0) return "";
          const drawn = (name: string) => (api.document.get<GlyphRecord>(api.keys.glyph(source, layer, name))?.contours.length ?? 0) > 0;
          const names = new Set<string>();
          for (const e of extras) {
            if (!drawn(e.name)) continue;
            names.add(e.name);
            for (const part of e.name.replace(/\.alt\d$/, "").split("_")) names.add(part);
          }
          return handwritingFeatures(names, defined);
        },
      },
    ],
  },
};

export default manifest;
