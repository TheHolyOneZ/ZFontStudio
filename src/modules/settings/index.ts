import type { ModuleManifest } from "../../core/api.ts";
import { SettingsButton, SettingsDialog } from "./Settings.tsx";
import { openSettings } from "./state.ts";
import "./settings.css";

const manifest: ModuleManifest = {
  id: "settings",
  name: "module.settings",
  modes: ["designer", "beginner"],
  contributes: {
    overlays: [{ id: "settings.dialog", component: SettingsDialog }],
    titlebar: [{ id: "settings.button", component: SettingsButton }],
    commands: [
      { id: "settings.open", title: "command.openSettings", run: (api) => openSettings(api) },
      { id: "settings.about", title: "command.about", run: (api) => openSettings(api, true, "about") },
    ],
    shortcuts: [{ id: "settings.open.keys", command: "settings.open", keys: "Mod+," }],
  },
};

export default manifest;
