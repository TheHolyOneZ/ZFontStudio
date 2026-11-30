import { isNote, type ModuleManifest, type SlotProps } from "../../core/api.ts";
import { useRevision } from "../../ui/hooks.ts";
import "./interpolation.css";

function InterpolationStatus({ api }: SlotProps) {
  useRevision(api);
  const space = api.interpolation.space();
  if (space === "single") return null;
  if (typeof space === "string") return <span className="status-warn">{api.t(space === "noDefault" ? "status.noDefault" : "status.duplicateMasters")}</span>;
  const sid = space.sources[space.defaultIndex];
  const layer = space.layers[space.defaultIndex];
  const failing = api.glyphs.ordered(sid, layer).filter((r) => !api.interpolation.problems(r.name).every(isNote)).length;
  if (failing === 0) return <span>{api.t("status.interpolates", { count: space.sources.length })}</span>;
  return (
    <button type="button" className="interp-status" onClick={() => void api.commands.execute("fontview.filter-interpolation")}>
      {api.t("status.notInterpolating", { count: failing })}
    </button>
  );
}

const manifest: ModuleManifest = {
  id: "interpolation",
  name: "module.interpolation",
  modes: ["designer"],
  contributes: {
    status: [{ id: "interpolation.status", align: "start", component: InterpolationStatus, order: 2 }],
  },
};

export default manifest;
