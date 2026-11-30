import type { ModuleManifest } from "../../core/api.ts";
import { Intro } from "./Intro.tsx";

const manifest: ModuleManifest = {
  id: "intro",
  name: "module.intro",
  modes: ["designer", "beginner"],
  contributes: {
    overlays: [{ id: "intro.overlay", component: Intro }],
    settings: [{ id: "intro.enabled", title: "setting.intro", type: "boolean", default: true }],
  },
};

export default manifest;
