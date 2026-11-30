import type { ModuleManifest } from "../../core/api.ts";
import { startTour, Tour } from "./Tour.tsx";

const manifest: ModuleManifest = {
  id: "tour",
  name: "module.tour",
  modes: ["designer", "beginner"],
  contributes: {
    commands: [{ id: "tour.start", title: "command.tour", enabled: (api) => !!api.project.current(), run: (api) => startTour(api) }],
    settings: [
      { id: "tour.seen-designer", title: "setting.tourSeen", type: "boolean", default: false, internal: true },
      { id: "tour.seen-beginner", title: "setting.tourSeen", type: "boolean", default: false, internal: true },
    ],
    overlays: [{ id: "tour.overlay", component: Tour }],
  },
};

export default manifest;
