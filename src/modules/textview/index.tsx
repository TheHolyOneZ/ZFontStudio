import type { ModuleManifest, StudioApi } from "../../core/api.ts";
import { PairList } from "./PairList.tsx";
import { Samples } from "./Samples.tsx";
import { setText, TEXT_VIEW, TextView } from "./TextView.tsx";
import "./textview.css";

const hasProject = (api: StudioApi) => api.document.has(api.keys.project());

const manifest: ModuleManifest = {
  id: "textview",
  name: "module.textview",
  modes: ["designer", "beginner"],
  contributes: {
    views: [{ id: TEXT_VIEW, title: "view.text", component: TextView, order: 3, when: hasProject }],
    panels: [
      { id: "textview.samples", title: "panel.samples", slot: "left", component: Samples, views: [TEXT_VIEW], when: hasProject, order: 0 },
      {
        id: "textview.pairs",
        title: "panel.kerning",
        slot: "left",
        component: PairList,
        fill: true,
        views: [TEXT_VIEW],
        order: 1,
        when: (api) => hasProject(api) && api.settings.get<string>("textview.mode") === "kerning",
      },
    ],
    commands: [
      { id: "textview.show", title: "command.showText", enabled: hasProject, run: (api) => api.view.set(TEXT_VIEW) },
      {
        id: "textview.spacing",
        title: "command.showSpacing",
        enabled: hasProject,
        run: (api) => {
          api.settings.set("textview.mode", "spacing");
          api.view.set(TEXT_VIEW);
        },
      },
      {
        id: "textview.kerning",
        title: "command.showKerning",
        enabled: hasProject,
        run: (api) => {
          api.settings.set("textview.mode", "kerning");
          api.view.set(TEXT_VIEW);
        },
      },
      {
        id: "textview.pair",
        title: "command.showPair",
        palette: false,
        enabled: hasProject,
        run: (api, args) => {
          const pair = args as { left?: unknown; right?: unknown } | undefined;
          if (typeof pair?.left !== "string" || typeof pair.right !== "string") return;
          api.settings.set("textview.mode", "kerning");
          api.view.set(TEXT_VIEW);
          setText(api, `/${pair.left}/${pair.right}`, 0, true);
        },
      },
    ],
    shortcuts: [
      { id: "textview.show.keys", command: "textview.show", keys: "Mod+3" },
      { id: "textview.show.ctrl-t", command: "textview.show", keys: "Ctrl+T" },
    ],
    settings: [
      { id: "textview.size", title: "setting.textSize", type: "number", default: 96, min: 16, max: 400 },
      { id: "textview.mode", title: "setting.textMode", type: "enum", default: "text", options: ["text", "spacing", "kerning", "waterfall", "compare"], internal: true },
      { id: "textview.leading", title: "textview.leading", type: "number", default: 120, min: 60, max: 300, internal: true },
      { id: "textview.tracking", title: "textview.tracking", type: "number", default: 0, min: -200, max: 1000, internal: true },
      { id: "textview.all-masters", title: "textview.allMasters", type: "boolean", default: false, internal: true },
      { id: "textview.samples", title: "panel.samples", type: "string", default: "[]", internal: true },
      { id: "textview.samples-local", title: "panel.samples", type: "string", default: "{}", internal: true },
      { id: "textview.samples-scope", title: "panel.samples", type: "enum", default: "global", options: ["global", "local"], internal: true },
      { id: "textview.sections", title: "panel.samples", type: "string", default: "{\"spacing\":true,\"proof\":true,\"yours\":true}", internal: true },
    ],
  },
};

export default manifest;
