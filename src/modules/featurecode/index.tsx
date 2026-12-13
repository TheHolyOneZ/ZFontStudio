import type { ModuleManifest, StudioApi } from "../../core/api.ts";
import { FeatureEditor } from "./FeatureEditor.tsx";
import "./featurecode.css";

export const FEATURES_VIEW = "featurecode.view";

const hasProject = (api: StudioApi) => api.document.has(api.keys.project());

const manifest: ModuleManifest = {
  id: "featurecode",
  name: "module.featurecode",
  modes: ["designer"],
  contributes: {
    views: [{ id: FEATURES_VIEW, title: "view.features", component: FeatureEditor, order: 5, when: hasProject, sharedPanels: false }],
    commands: [{ id: "featurecode.show", title: "command.showFeatures", enabled: hasProject, run: (api) => api.view.set(FEATURES_VIEW) }],
    shortcuts: [{ id: "featurecode.show.keys", command: "featurecode.show", keys: "Mod+4" }],
  },
};

export default manifest;
