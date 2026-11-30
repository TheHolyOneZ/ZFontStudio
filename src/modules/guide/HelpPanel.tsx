import { useSyncExternalStore } from "react";
import type { SlotProps, TKey } from "../../core/api.ts";

const PEN = "glyphs.pen";

const SELECT_TIPS: readonly TKey[] = ["help.select.click", "help.select.drag", "help.select.box", "help.select.double", "help.select.line", "help.select.insert", "help.select.arrows"];
const PEN_TIPS: readonly TKey[] = ["help.pen.click", "help.pen.drag", "help.pen.close", "help.pen.stop", "help.pen.continue"];
const VIEW_TIPS: readonly TKey[] = ["help.view.pan", "help.view.zoom", "help.view.undo"];

export function HelpPanel({ api }: SlotProps) {
  const tool = useSyncExternalStore(api.tool.subscribe, api.tool.get);
  const pen = tool === PEN;
  const mod = api.platform === "mac" ? "⌘" : "Ctrl";
  const own = api.activeTool()?.help;
  const title = own?.title ?? (pen ? "help.pen.title" : "help.select.title");
  const lead = own?.lead ?? (pen ? "help.pen.lead" : "help.select.lead");
  const tips = own?.tips ?? (pen ? PEN_TIPS : SELECT_TIPS);
  return (
    <div className="gd-help">
      <h3 className="gd-help-title">{api.t(title)}</h3>
      <p className="gd-help-lead">{api.t(lead)}</p>
      <ul className="gd-help-list">
        {tips.map((k) => (
          <li key={k}>{api.t(k, { mod })}</li>
        ))}
      </ul>
      <h3 className="gd-help-title">{api.t("help.view.title")}</h3>
      <ul className="gd-help-list">
        {VIEW_TIPS.map((k) => (
          <li key={k}>{api.t(k, { mod })}</li>
        ))}
      </ul>
      <button type="button" className="gd-link" onClick={() => api.setMode("designer")}>
        {api.t("guide.fullEditor")}
      </button>
    </div>
  );
}
