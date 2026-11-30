import type { ModuleManifest, StudioApi } from "../../core/api.ts";

const scope = (api: StudioApi) => api.undoScope();

const manifest: ModuleManifest = {
  id: "history",
  name: "module.history",
  modes: ["designer", "beginner"],
  contributes: {
    commands: [
      {
        id: "history.undo",
        title: "command.undo",
        enabled: (api) => api.history.canUndo(scope(api)),
        run: (api) => void api.history.undo(scope(api)),
      },
      {
        id: "history.redo",
        title: "command.redo",
        enabled: (api) => api.history.canRedo(scope(api)),
        run: (api) => void api.history.redo(scope(api)),
      },
    ],
    shortcuts: [
      { id: "history.undo.keys", command: "history.undo", keys: "Mod+Z" },
      { id: "history.redo.keys", command: "history.redo", keys: "Mod+Shift+Z" },
      { id: "history.redo.windows-keys", command: "history.redo", keys: "Ctrl+Y", platforms: ["windows"] },
    ],
  },
};

export default manifest;
