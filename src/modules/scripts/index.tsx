import type { ModuleManifest } from "../../core/api.ts";
import { CURRENT, LIBRARY } from "./library.ts";
import { ScriptPanel, scriptsAvailable } from "./ScriptPanel.tsx";

const OPEN = "scripts.open";

const manifest: ModuleManifest = {
  id: "scripts",
  name: "module.scripts",
  modes: ["designer"],
  contributes: {
    panels: [{ id: "scripts.panel", title: "panel.scripts", slot: "bottom", component: ScriptPanel, fill: true, when: (api) => scriptsAvailable(api) && api.settings.get<boolean>(OPEN) }],
    commands: [
      {
        id: "scripts.toggle",
        title: "command.toggleScripts",
        enabled: scriptsAvailable,
        run: (api) => {
          api.settings.set(OPEN, !api.settings.get<boolean>(OPEN));
        },
      },
    ],
    settings: [
      { id: OPEN, title: "setting.scriptsOpen", type: "boolean", default: false, internal: true },
      { id: LIBRARY, title: "setting.scriptsLibrary", type: "string", default: "", internal: true },
      { id: CURRENT, title: "setting.scriptsCurrent", type: "string", default: "", internal: true },
    ],
  },
};

export default manifest;
