import { useSyncExternalStore } from "react";
import type { ExportFailure, ExportKind, ModuleManifest, SlotProps, StudioApi } from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { AuditNotice, HINT_SETTING, requestExport, ReservedNotice } from "./Reserved.tsx";
import { hintingText, hintWarns } from "./hinting.ts";
import { ProfileNotice, ProfilesDialog, openProfiles } from "./Profiles.tsx";
import "./export.css";

function baseName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

export function describeExportFailure(t: StudioApi["t"], f: ExportFailure): string {
  switch (f.kind) {
    case "notAProject":
      return t("error.notAProject", { name: baseName(f.path) });
    case "scattered":
      return t("export.scattered", { name: baseName(f.path) });
    case "notVariable":
      return t("export.notVariable", { name: baseName(f.path) });
    case "noMasters":
      return t("export.noMasters", { name: baseName(f.path) });
    case "noInstances":
      return t("export.noInstances", { name: baseName(f.path) });
    case "designspace":
      return t("error.unreadable", { name: baseName(f.path), message: f.message });
    case "notUfo3":
      return t("export.notUfo3", { name: baseName(f.path), version: f.version });
    case "missingLayer":
      return t("save.missingLayer", { name: baseName(f.path), layer: f.layer });
    case "io":
    case "malformed":
      return t("export.failed", { name: baseName(f.path), message: f.message });
    case "fileName":
      return t("save.fileName", { glyph: f.glyph });
    case "compile":
      return t("export.compile", { name: baseName(f.input), message: f.message });
    case "overlap":
      return t("export.overlap", { glyph: f.glyph, message: f.message });
    case "unsupported":
      return t("export.unsupported", { count: f.keys.length });
    default:
      return t("save.other", { message: f.message });
  }
}

function useExports(api: StudioApi) {
  useSyncExternalStore(api.exports.subscribe, api.exports.version);
}

function ExportNotice({ api }: SlotProps) {
  useExports(api);
  const { t } = api;
  const result = api.exports.result();
  const failure = api.exports.failure();
  if (failure) {
    return (
      <div className="notice notice-warning" role="alert">
        <p className="notice-text">{describeExportFailure(t, failure)}</p>
        <div className="notice-actions">
          <Button onClick={() => api.exports.dismiss()}>{t("notice.dismiss")}</Button>
        </div>
      </div>
    );
  }
  if (!result) return null;
  return (
    <div className="notice" role="status">
      <div className="notice-text">
        <p>{t("export.done", { count: result.fonts.length, folder: result.folder })}</p>
        <ul className="notice-list export-files">
          {result.fonts.map((f) => (
            <li key={f.path}>
              <span>{baseName(f.path)}</span>
              <span className="export-size">{t("export.size", { value: (f.bytes / 1024).toFixed(1) })}</span>
            </li>
          ))}
        </ul>
        {result.hinting && result.hinting.kind !== "off" && <p className={hintWarns(result.hinting) ? "export-hint export-hint-warn" : "export-hint"}>{hintingText(api, result.hinting)}</p>}
      </div>
      <div className="notice-actions">
        <Button onClick={() => api.exports.dismiss()}>{t("notice.dismiss")}</Button>
      </div>
    </div>
  );
}

const RUNNING: Record<ExportKind, Parameters<StudioApi["t"]>[0]> = {
  staticTtf: "export.runningTtf",
  staticOtf: "export.runningOtf",
  variable: "export.runningVariable",
  instancesTtf: "export.runningInstances",
  instancesOtf: "export.runningInstances",
};

function ExportStatus({ api }: SlotProps) {
  useExports(api);
  const kind = api.exports.running();
  if (!kind) return null;
  return <span>{api.t(RUNNING[kind])}</span>;
}

const ready = (api: StudioApi) => !!api.project.current() && api.exports.running() === null;

const manifest: ModuleManifest = {
  id: "export",
  name: "module.export",
  modes: ["designer", "beginner"],
  contributes: {
    settings: [{ id: HINT_SETTING, title: "setting.exportHint", type: "boolean", default: true }],
    commands: [
      {
        id: "export.toggle-hint",
        title: "command.toggleHint",
        run: (api) => {
          api.settings.set(HINT_SETTING, !api.settings.get<boolean>(HINT_SETTING));
        },
      },
      { id: "export.static-ttf", title: "command.exportStaticTtf", enabled: ready, run: (api) => requestExport(api, "staticTtf") },
      { id: "export.static-otf", title: "command.exportStaticOtf", enabled: ready, run: (api) => requestExport(api, "staticOtf") },
      { id: "export.static-woff2", title: "command.exportStaticWoff2", enabled: ready, run: (api) => requestExport(api, "staticTtf", { web: true }) },
      {
        id: "export.variable",
        title: "command.exportVariable",
        enabled: (api) => ready(api) && api.exports.canVariable(),
        run: (api) => requestExport(api, "variable"),
      },
      {
        id: "export.variable-woff2",
        title: "command.exportVariableWoff2",
        enabled: (api) => ready(api) && api.exports.canVariable(),
        run: (api) => requestExport(api, "variable", { web: true }),
      },
      {
        id: "export.instances-ttf",
        title: "command.exportInstancesTtf",
        enabled: (api) => ready(api) && api.exports.canInstances(),
        run: (api) => requestExport(api, "instancesTtf"),
      },
      { id: "export.profiles", title: "command.exportProfiles", enabled: (api) => !!api.project.current(), run: (api) => openProfiles(api), modes: ["designer"] },
      {
        id: "export.instances-otf",
        title: "command.exportInstancesOtf",
        enabled: (api) => ready(api) && api.exports.canInstances(),
        run: (api) => requestExport(api, "instancesOtf"),
      },
    ],
    shortcuts: [
      { id: "export.static-ttf.keys", command: "export.static-ttf", keys: "Mod+E" },
      { id: "export.variable.keys", command: "export.variable", keys: "Mod+Shift+E" },
      { id: "export.profiles.keys", command: "export.profiles", keys: "Mod+Alt+E", modes: ["designer"] },
    ],
    status: [{ id: "export.status", align: "start", component: ExportStatus }],
    notices: [
      { id: "export.audit", component: AuditNotice, order: 0 },
      { id: "export.reserved", component: ReservedNotice, order: 0 },
      { id: "export.result", component: ExportNotice, order: 2 },
      { id: "export.profile-result", component: ProfileNotice, order: 2 },
    ],
    overlays: [{ id: "export.profiles", component: ProfilesDialog, modes: ["designer"] }],
  },
};

export default manifest;
