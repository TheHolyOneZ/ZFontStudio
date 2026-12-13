import type { ModuleManifest, StudioApi } from "../../core/api.ts";
import { FilterPanel } from "./FilterPanel.tsx";
import { LanguagePanel } from "./LanguagePanel.tsx";
import { FontGrid } from "./FontGrid.tsx";
import { editSmartFilter, SmartFilterDialog } from "./SmartFilters.tsx";
import { FONT_VIEW, stateFor } from "./session.ts";
import "./fontview.css";

const hasProject = (api: StudioApi) => api.document.has(api.keys.project());

const manifest: ModuleManifest = {
  id: "fontview",
  name: "module.fontview",
  modes: ["designer", "beginner"],
  contributes: {
    views: [{ id: FONT_VIEW, title: "view.font", component: FontGrid, order: 1, when: hasProject }],
    panels: [
      { id: "fontview.filters", title: "panel.filters", slot: "left", component: FilterPanel, views: [FONT_VIEW], when: hasProject },
      { id: "fontview.languages", title: "panel.languages", slot: "left", component: LanguagePanel, views: [FONT_VIEW], when: hasProject, order: 2 },
    ],
    commands: [
      {
        id: "fontview.new-smart-filter",
        title: "command.newSmartFilter",
        enabled: hasProject,
        run: (api) => {
          api.view.set(FONT_VIEW);
          editSmartFilter(api, null);
        },
      },
      { id: "fontview.show", title: "command.showFont", enabled: hasProject, run: (api) => api.view.set(FONT_VIEW) },
      {
        id: "fontview.filter-interpolation",
        title: "command.showNotInterpolating",
        enabled: (api) => hasProject(api) && typeof api.interpolation.space() !== "string",
        run: (api) => {
          const s = stateFor(api);
          s.filter = "interpolation";
          s.notify();
          api.view.set(FONT_VIEW);
        },
      },
    ],
    overlays: [{ id: "fontview.smart-filter", component: SmartFilterDialog }],
    shortcuts: [
      { id: "fontview.show.keys", command: "fontview.show", keys: "Mod+1" },
      { id: "fontview.show.ctrl-f", command: "fontview.show", keys: "Ctrl+F" },
    ],
    settings: [
      { id: "fontview.cell-size", title: "setting.cellSize", type: "number", default: 72, min: 40, max: 200 },
      { id: "fontview.list", title: "fontview.asList", type: "boolean", default: false, internal: true },
    ],
  },
};

export default manifest;
