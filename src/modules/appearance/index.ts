import type { ModuleManifest } from "../../core/api.ts";

const ORDER = ["dark", "light", "system"] as const;

const manifest: ModuleManifest = {
  id: "appearance",
  name: "module.appearance",
  modes: ["designer", "beginner"],
  contributes: {
    commands: [
      {
        id: "appearance.cycle-theme",
        title: "command.cycleTheme",
        run(api) {
          const current = api.settings.get<string>("core.theme");
          const next = ORDER[(ORDER.indexOf(current as (typeof ORDER)[number]) + 1) % ORDER.length];
          api.settings.set("core.theme", next);
        },
      },
    ],
    shortcuts: [{ id: "appearance.cycle-theme.keys", command: "appearance.cycle-theme", keys: "Mod+Alt+T" }],
  },
};

export default manifest;
