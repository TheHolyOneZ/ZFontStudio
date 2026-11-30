import type { ModuleManifest, StudioApi } from "../../core/api.ts";
import { duplicate, remove, targets } from "./actions.ts";
import { GlyphsetDialogs, GlyphsetNotice } from "./Dialogs.tsx";
import { report, show } from "./state.ts";
import "./glyphset.css";

const hasProject = (api: StudioApi) => api.document.has(api.keys.project());
const hasTarget = (api: StudioApi) => hasProject(api) && targets(api).length > 0;

const manifest: ModuleManifest = {
  id: "glyphset",
  name: "module.glyphset",
  modes: ["designer", "beginner"],
  activate(api) {
    api.events.on("project:opened", () => {
      show(api, null);
      report(api, null);
    });
  },
  contributes: {
    commands: [
      {
        id: "glyphset.add",
        title: "command.addGlyphs",
        enabled: hasProject,
        run: (api, args) => show(api, { kind: "add", text: args && typeof args === "object" && "text" in args ? String((args as { text: unknown }).text) : "" }),
      },
      {
        id: "glyphset.rename",
        title: "command.renameGlyph",
        enabled: (api) => hasTarget(api) && targets(api).length === 1,
        run: (api) => show(api, { kind: "rename", glyph: targets(api)[0] }),
      },
      { id: "glyphset.duplicate", title: "command.duplicateGlyph", enabled: hasTarget, run: duplicate },
      { id: "glyphset.delete", title: "command.deleteGlyphs", enabled: hasTarget, run: remove },
    ],
    shortcuts: [{ id: "glyphset.add.keys", command: "glyphset.add", keys: "Mod+Shift+G" }],
    overlays: [{ id: "glyphset.dialogs", component: GlyphsetDialogs }],
    notices: [{ id: "glyphset.result", component: GlyphsetNotice, order: 4 }],
  },
};

export default manifest;
