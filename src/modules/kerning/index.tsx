import type { ModuleManifest, StudioApi } from "../../core/api.ts";
import { KerningPanel, startAudit, startSuggest } from "./KerningPanel.tsx";
import "./kerning.css";

const TEXT_VIEW = "textview.text";
const hasProject = (api: StudioApi) => api.document.has(api.keys.project());

const manifest: ModuleManifest = {
  id: "kerning",
  name: "module.kerning",
  modes: ["designer"],
  contributes: {
    panels: [
      {
        id: "kerning.audit",
        title: "kerning.panel",
        slot: "right",
        fill: true,
        component: KerningPanel,
        views: [TEXT_VIEW],
        when: (api) => hasProject(api) && api.settings.get<string>("textview.mode") === "kerning",
      },
    ],
    commands: [
      {
        id: "kerning.check",
        title: "command.checkKerning",
        enabled: hasProject,
        run: async (api) => {
          await api.commands.execute("textview.kerning");
          startAudit(api);
        },
      },
      {
        id: "kerning.suggest",
        title: "command.suggestKerning",
        enabled: hasProject,
        run: async (api) => {
          await api.commands.execute("textview.kerning");
          startSuggest(api);
        },
      },
    ],
  },
};

export default manifest;
