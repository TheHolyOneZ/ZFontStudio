import { canRemoveAxis, removeAxis, type DesignspaceRecord, type ModuleManifest, type StudioApi } from "../../core/api.ts";
import { MastersDialogs } from "./Dialogs.tsx";
import { show } from "./state.ts";
import "./masters.css";

const designspace = (api: StudioApi) => api.document.get<DesignspaceRecord>(api.keys.designspace());

function named(args: unknown, key: string): string | null {
  const value = args && typeof args === "object" ? (args as Record<string, unknown>)[key] : undefined;
  return typeof value === "string" ? value : null;
}

const manifest: ModuleManifest = {
  id: "masters",
  name: "module.masters",
  modes: ["designer"],
  activate(api) {
    api.events.on("project:opened", () => show(api, null));
  },
  contributes: {
    commands: [
      { id: "masters.add", title: "command.addMaster", enabled: (api) => api.masters.available(), run: (api) => show(api, "master") },
      { id: "masters.add-axis", title: "command.addAxis", enabled: (api) => designspace(api) !== undefined, run: (api) => show(api, "axis") },
      {
        id: "masters.remove",
        title: "command.removeMaster",
        palette: false,
        run: (api, args) => {
          const source = named(args, "source");
          if (source) api.masters.remove(source);
        },
      },
      {
        id: "masters.remove-axis",
        title: "command.removeAxis",
        palette: false,
        run: (api, args) => {
          const axis = named(args, "axis");
          const ds = designspace(api);
          if (!axis || !ds || !canRemoveAxis(ds, axis)) return;
          api.transact({ key: "edit.removeAxis", vars: { axis } }, (tx) => tx.set(api.keys.designspace(), removeAxis(ds, axis)));
        },
      },
    ],
    overlays: [{ id: "masters.dialogs", component: MastersDialogs }],
  },
};

export default manifest;
