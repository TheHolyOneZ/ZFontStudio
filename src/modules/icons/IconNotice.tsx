import { useSyncExternalStore } from "react";
import type { SlotProps } from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { dismiss, iconsState } from "./state.ts";

export function IconNotice({ api }: SlotProps) {
  const state = iconsState(api);
  useSyncExternalStore(state.signal.subscribe, state.signal.version);
  if (state.busy) {
    return (
      <div className="notice" role="status">
        <div className="notice-text">
          <p>{api.t("icons.reading")}</p>
        </div>
      </div>
    );
  }
  const report = state.report;
  const sheet = state.sheet;
  if (!report && !sheet && !state.sheetFailed) return null;
  const warn = !!state.sheetFailed || (report !== null && (report.added === 0 || report.unreadable.length > 0 || report.empty.length > 0));
  return (
    <div className={`notice${warn ? " notice-warning" : ""}`} role="status">
      <div className="notice-text">
        {report && <p>{report.added > 0 ? api.t("icons.added", { count: report.added }) : api.t("icons.none")}</p>}
        {report && report.added > 0 && <p className="notice-list">{api.t("icons.addedHow")}</p>}
        {report && report.empty.length > 0 && <p className="notice-list">{api.t("icons.empty", { count: report.empty.length, files: report.empty.join(", ") })}</p>}
        {report && report.unreadable.length > 0 && <p className="notice-list">{api.t("icons.unreadable", { count: report.unreadable.length, files: report.unreadable.join(", ") })}</p>}
        {report && report.strokesKept > 0 && <p className="notice-list">{api.t("svg.strokes", { count: report.strokesKept })}</p>}
        {sheet && <p>{api.t("icons.sheetWritten", { css: sheet.css, html: sheet.html })}</p>}
        {state.sheetFailed && <p>{api.t("icons.sheetFailed", { message: state.sheetFailed })}</p>}
      </div>
      <div className="notice-actions">
        <Button onClick={() => dismiss(api)}>{api.t("notice.dismiss")}</Button>
      </div>
    </div>
  );
}
