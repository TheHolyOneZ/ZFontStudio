import { useSyncExternalStore } from "react";
import type { SlotProps, StudioApi } from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { dismissReport, handwritingState, importScans, type Failure } from "./state.ts";

function failureText(api: StudioApi, reason: Failure): string {
  switch (reason) {
    case "markers":
      return api.t("handwriting.fail.markers");
    case "code":
      return api.t("handwriting.fail.code");
    case "template":
      return api.t("handwriting.fail.template");
    case "image":
      return api.t("handwriting.fail.image");
    case "noTemplate":
      return api.t("handwriting.fail.noTemplate");
  }
}

export function ReadNotice({ api }: SlotProps) {
  const state = handwritingState(api);
  useSyncExternalStore(state.signal.subscribe, state.signal.version);
  if (state.busy) {
    return (
      <div className="notice" role="status">
        <div className="notice-text">
          <p>{api.t("handwriting.reading", { done: state.busy.done + 1, total: state.busy.total })}</p>
        </div>
      </div>
    );
  }
  if (state.saved) {
    return (
      <div className="notice" role="status">
        <div className="notice-text">
          <p>{api.t("handwriting.saved", { path: state.saved })}</p>
          <p className="notice-list">{api.t("handwriting.savedNext")}</p>
        </div>
        <div className="notice-actions">
          <Button onClick={() => dismissReport(api)}>{api.t("notice.dismiss")}</Button>
        </div>
      </div>
    );
  }
  const report = state.report;
  if (!report) return null;
  const warn = report.failures.length > 0 || report.traced === 0;
  return (
    <div className={`notice${warn ? " notice-warning" : ""}`} role="status">
      <div className="notice-text">
        {report.pages.length === 1 && <p>{api.t("handwriting.read", { count: report.traced, pages: String(report.pages[0]) })}</p>}
        {report.pages.length > 1 && <p>{api.t("handwriting.readPages", { count: report.traced, pages: report.pages.join(", ") })}</p>}
        {report.empty > 0 && <p className="notice-list">{api.t("handwriting.empty", { count: report.empty })}</p>}
        {report.missing > 0 && <p className="notice-list">{api.t("handwriting.missing", { count: report.missing })}</p>}
        {report.failures.map((f, i) => (
          <p key={i} className="notice-list">
            {f.file ? `${f.file}: ${failureText(api, f.reason)}` : failureText(api, f.reason)}
          </p>
        ))}
      </div>
      <div className="notice-actions">
        {report.failures.some((f) => f.reason === "noTemplate") ? (
          <Button onClick={() => void api.commands.execute("handwriting.template")}>{api.t("handwriting.makeTemplate")}</Button>
        ) : (
          <Button onClick={() => void importScans(api)}>{api.t("handwriting.more")}</Button>
        )}
        <Button onClick={() => dismissReport(api)}>{api.t("notice.dismiss")}</Button>
      </div>
    </div>
  );
}
