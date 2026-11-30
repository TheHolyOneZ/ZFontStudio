import type { ModuleManifest, StudioApi } from "../../core/api.ts";
import { GuidePanel } from "./GuidePanel.tsx";
import { HelpPanel } from "./HelpPanel.tsx";
import { GuideStart } from "./GuideStart.tsx";
import { ModeChoice } from "./ModeChoice.tsx";
import { PATH_SETTING } from "./state.ts";

const hasProject = (api: StudioApi) => !!api.project.current();

const manifest: ModuleManifest = {
  id: "guide",
  name: "module.guide",
  modes: ["designer", "beginner"],
  contributes: {
    views: [{ id: "guide.start", title: "view.start", component: GuideStart, order: 0, when: (api) => !hasProject(api), sharedPanels: false, modes: ["beginner"] }],
    panels: [
      { id: "guide.panel", title: "panel.guide", slot: "right", component: GuidePanel, when: hasProject, order: -2, modes: ["beginner"] },
      { id: "guide.help", title: "panel.help", slot: "right", component: HelpPanel, views: ["glyphs.editor"], when: hasProject, order: -1, modes: ["beginner"] },
    ],
    commands: [
      {
        id: "mode.beginner",
        title: "command.modeBeginner",
        enabled: (api) => api.mode() !== "beginner",
        run: (api) => {
          api.settings.set("core.modeChosen", true);
          api.setMode("beginner");
        },
      },
      {
        id: "mode.designer",
        title: "command.modeDesigner",
        enabled: (api) => api.mode() !== "designer",
        run: (api) => {
          api.settings.set("core.modeChosen", true);
          api.setMode("designer");
        },
      },
    ],
    settings: [{ id: PATH_SETTING, title: "setting.guidePath", type: "string", default: "", internal: true }],
    overlays: [{ id: "guide.mode-choice", component: ModeChoice }],
  },
};

export default manifest;
