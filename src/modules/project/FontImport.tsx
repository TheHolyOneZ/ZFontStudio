import { useSyncExternalStore } from "react";
import type { FontSummary, SlotProps, StudioApi } from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { Select } from "../../ui/Select.tsx";
import { folderOf } from "./recent.ts";

function baseName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

function useFonts(api: StudioApi) {
  useSyncExternalStore(api.fonts.subscribe, api.fonts.version, api.fonts.version);
}

const EXCERPT = 360;

export function licenceLines(t: StudioApi["t"], summary: FontSummary): string[] {
  const l = summary.licence;
  const lines: string[] = [];
  if (l.restricted) lines.push(t("fonts.restricted"));
  if (l.bitmapOnly) lines.push(t("fonts.bitmapOnly"));
  if (!l.open) lines.push(t("fonts.notOpen"));
  if (l.ofl && l.reservedNames.length > 0) lines.push(t("fonts.reserved", { names: l.reservedNames.join(", ") }));
  if (summary.variable) lines.push(t("fonts.variable"));
  return lines;
}

export function FontLicenceNotice({ api }: SlotProps) {
  useFonts(api);
  const summary = api.fonts.pending();
  if (!summary) return null;
  const { t } = api;
  const l = summary.licence;
  const text = l.licence ?? l.copyright ?? "";
  const warn = l.restricted || !l.open;
  return (
    <div className={`notice${warn ? " notice-warning" : ""}`} role="alertdialog" aria-labelledby="fonts-licence-title">
      <div className="notice-text">
        <p id="fonts-licence-title" className="notice-title">
          {t("fonts.checkTitle", { name: `${summary.family} ${summary.style}` })}
        </p>
        {summary.faces.length > 1 && (
          <label className="fi-face">
            <span>{t("fonts.face")}</span>
            <Select className="zs-field-input" value={String(summary.index)} disabled={api.fonts.busy()} options={summary.faces.map((name, i) => ({ value: String(i), label: name }))} onChange={(v) => void api.fonts.pickFace(Number(v))} />
          </label>
        )}
        <ul className="notice-list">
          {licenceLines(t, summary).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        {text && <p className="notice-quote">{text.length > EXCERPT ? `${text.slice(0, EXCERPT).trimEnd()}…` : text}</p>}
        {l.licenceUrl && <p className="notice-quote">{l.licenceUrl}</p>}
      </div>
      <div className="notice-actions">
        <Button tone="primary" onClick={() => void api.fonts.confirm()}>
          {t("fonts.convert")}
        </Button>
        <Button onClick={() => api.fonts.cancel()}>{t("fonts.cancel")}</Button>
      </div>
    </div>
  );
}

export function FontReportNotice({ api }: SlotProps) {
  useFonts(api);
  const { t } = api;
  const failure = api.fonts.failure();
  const report = api.fonts.report();
  if (api.fonts.busy())
    return (
      <div className="notice" role="status">
        <p className="notice-text">{t("fonts.converting")}</p>
      </div>
    );
  if (failure)
    return (
      <div className="notice notice-warning" role="alert">
        <p className="notice-text">{t("fonts.failed", { name: baseName(failure.path), message: failure.message })}</p>
        <div className="notice-actions">
          <Button onClick={() => api.fonts.dismiss()}>{t("notice.dismiss")}</Button>
        </div>
      </div>
    );
  if (!report) return null;
  return (
    <div className="notice" role="status">
      <div className="notice-text">
        <p>{t("fonts.converted", { name: baseName(report.ufo), folder: folderOf(report.ufo), count: report.glyphs })}</p>
        <ul className="notice-list">
          <li>{t("fonts.kerning", { count: report.kerning })}</li>
          {report.features && <li>{t("fonts.noFeatures")}</li>}
          {report.variable && <li>{t("fonts.defaultOnly")}</li>}
          {report.pointAnchored > 0 && <li>{t("fonts.pointAnchored", { count: report.pointAnchored })}</li>}
        </ul>
      </div>
      <div className="notice-actions">
        <Button onClick={() => api.fonts.dismiss()}>{t("notice.dismiss")}</Button>
      </div>
    </div>
  );
}
