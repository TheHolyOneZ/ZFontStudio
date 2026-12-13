import { useEffect, useMemo, useState } from "react";
import type {
  LayerRecord,
  ModuleManifest,
  ProjectFailure,
  ProjectRecord,
  ProjectWarning,
  RecoveryPayload,
  SaveFailure,
  SlotProps,
  SourceRecord,
  StudioApi,
} from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { useStructure, useUnsaved } from "../../ui/hooks.ts";
import { FontLicenceNotice, FontReportNotice } from "./FontImport.tsx";
import { NewFontDialog, openNewFont } from "./NewFont.tsx";
import { addRecent, parseRecent } from "./recent.ts";
import { StartView } from "./StartView.tsx";
import DocTabs from "./TabBar.tsx";
import "./project.css";

function cycleTab(api: StudioApi, step: number) {
  const tabs = api.project.tabs();
  if (tabs.length < 2) return;
  const active = api.project.activeTab();
  const i = tabs.findIndex((tab) => tab.id === active);
  const next = tabs[(i + step + tabs.length) % tabs.length];
  api.project.activateTab(next.id);
}

function baseName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

function glyphCount(api: StudioApi, project: ProjectRecord): number {
  let total = 0;
  for (const sid of project.sources) {
    const source = api.document.get<SourceRecord>(api.keys.source(sid));
    const layer =
      source?.layers.find(
        (l) => api.document.get<LayerRecord>(api.keys.layer(sid, l))?.isDefault,
      ) ?? source?.layers[0];
    if (layer) total += api.document.list(api.keys.glyphsOf(sid, layer)).length;
  }
  return total;
}

export function describeWarning(t: StudioApi["t"], w: ProjectWarning): string {
  if (w.kind === "missingLayer")
    return t("warning.missingLayer", {
      ufo: w.ufo,
      layer: w.layer,
      folder: w.folder,
    });
  return t("warning.sourceFailed", { source: w.source, message: w.message });
}

export function describeFailure(t: StudioApi["t"], f: ProjectFailure): string {
  const name = baseName(f.path);
  switch (f.kind) {
    case "notAProject":
      return t("error.notAProject", { name });
    case "noSources":
      return t("error.noSources", { name });
    case "interrupted":
      return t("error.interrupted", { name, message: f.message });
    default:
      return t("error.unreadable", { name, message: f.message });
  }
}

export function describeSaveFailure(t: StudioApi["t"], f: SaveFailure): string {
  switch (f.kind) {
    case "notUfo3":
      return t("save.notUfo3", { name: baseName(f.path), version: f.version });
    case "missingLayer":
      return t("save.missingLayer", { name: baseName(f.path), layer: f.layer });
    case "io":
    case "malformed":
      return t("save.failed", { name: baseName(f.path), message: f.message });
    case "fileName":
      return t("save.fileName", { glyph: f.glyph });
    case "unsupported":
      return t("save.unsupported", { count: f.keys.length });
    default:
      return t("save.other", { message: f.message });
  }
}

function useProjectEvents(api: StudioApi) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const bump = () => setTick((n) => n + 1);
    const offs = [
      api.events.on("project:failed", bump),
      api.events.on("project:opened", bump),
      api.events.on("project:saved", bump),
      api.events.on("project:saveFailed", bump),
      api.events.on("project:recovery", bump),
    ];
    return () => offs.forEach((off) => off());
  }, [api]);
}

function Start({ api }: SlotProps) {
  useProjectEvents(api);
  return (
    <StartView
      api={api}
      describe={(a) => {
        const f = a.project.failure();
        return f ? describeFailure(a.t, f) : null;
      }}
    />
  );
}

function formatTime(at: number): string {
  try {
    return new Intl.DateTimeFormat(document.documentElement.lang || undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(at));
  } catch {
    return new Date(at).toISOString();
  }
}

function RecoveryNotice({ api }: SlotProps) {
  useProjectEvents(api);
  const recovery: RecoveryPayload | null = api.project.recovery();
  if (!recovery) return null;
  const { t } = api;
  return (
    <div className="notice" role="status">
      <p className="notice-text">
        {t("recovery.found", {
          count: recovery.records.length,
          time: formatTime(recovery.savedAt),
        })}
      </p>
      <div className="notice-actions">
        <Button tone="primary" onClick={() => api.project.restoreRecovery()}>
          {t("recovery.restore")}
        </Button>
        <Button onClick={() => void api.project.discardRecovery()}>
          {t("recovery.discard")}
        </Button>
      </div>
    </div>
  );
}

function WarningsNotice({ api }: SlotProps) {
  useStructure(api);
  const project = api.project.current();
  const [hiddenFor, setHiddenFor] = useState<ProjectRecord | null>(null);
  if (!project || project.warnings.length === 0 || hiddenFor === project)
    return null;
  const { t } = api;
  return (
    <div className="notice notice-warning" role="status">
      <div className="notice-text">
        <p>{t("warning.summary", { count: project.warnings.length })}</p>
        <ul className="notice-list">
          {project.warnings.map((w, i) => (
            <li key={i}>{describeWarning(t, w)}</li>
          ))}
        </ul>
      </div>
      <div className="notice-actions">
        <Button onClick={() => setHiddenFor(project)}>
          {t("notice.dismiss")}
        </Button>
      </div>
    </div>
  );
}

function ProjectStatus({ api }: SlotProps) {
  useProjectEvents(api);
  const structure = useStructure(api);
  const unsaved = useUnsaved(api);
  const { t } = api;
  const project = api.project.current();
  const glyphs = useMemo(
    () => (project ? glyphCount(api, project) : 0),
    [api, project, structure],
  );
  const saveFailure = api.project.saveFailure();
  if (!project) return <span>{t("status.noProject")}</span>;
  return (
    <>
      <span className="status-strong">{project.name}</span>
      <span>{t("status.sources", { count: project.sources.length })}</span>
      <span>{t("status.glyphs", { count: glyphs })}</span>
      {saveFailure ? (
        <span className="status-warn" role="alert">
          {describeSaveFailure(t, saveFailure)}
        </span>
      ) : api.project.saving() ? (
        <span>{t("status.saving")}</span>
      ) : unsaved > 0 ? (
        <span>{t("status.unsaved", { count: unsaved })}</span>
      ) : null}
    </>
  );
}

const hasProject = (api: StudioApi) => api.document.has(api.keys.project());

const manifest: ModuleManifest = {
  id: "project",
  name: "module.project",
  modes: ["designer", "beginner"],
  activate: (api) => {
    api.events.on("project:opened", (project) => {
      if (!project?.path) return;
      const list = parseRecent(api.settings.get<string>("project.recent"));
      api.settings.set("project.recent", JSON.stringify(addRecent(list, { path: project.path, name: project.name, at: Date.now() })));
    });
  },
  contributes: {
    settings: [{ id: "project.recent", title: "start.recent", type: "string", default: "[]", internal: true }],
    views: [
      {
        id: "project.start",
        title: "view.start",
        component: Start,
        order: 0,
        when: (api) => !hasProject(api),
        sharedPanels: false,
        modes: ["designer"],
      },
    ],
    commands: [
      {
        id: "project.new",
        title: "command.newFont",
        enabled: (api) => api.project.canCreate(),
        run: (api, args) => openNewFont(api, args),
      },
      {
        id: "project.open-file",
        title: "command.openFile",
        run: (api) => void api.project.open("file"),
      },
      {
        id: "project.open-folder",
        title: "command.openFolder",
        run: (api) => void api.project.open("folder"),
      },
      {
        id: "project.open-font",
        title: "command.openFont",
        enabled: (api) => api.fonts.available() && !api.fonts.busy(),
        run: (api) => void api.fonts.start(),
      },
      {
        id: "project.save",
        title: "command.save",
        enabled: (api) =>
          hasProject(api) &&
          api.project.unsaved.count() > 0 &&
          !api.project.saving(),
        run: (api) => void api.project.save(),
      },
      {
        id: "project.close-tab",
        title: "command.closeTab",
        enabled: (api) => api.project.tabs().length > 0,
        run: (api) => {
          const id = api.project.activeTab();
          if (id) void api.project.closeTab(id);
        },
      },
      {
        id: "project.next-tab",
        title: "command.nextTab",
        enabled: (api) => api.project.tabs().length > 1,
        run: (api) => cycleTab(api, 1),
      },
      {
        id: "project.prev-tab",
        title: "command.prevTab",
        enabled: (api) => api.project.tabs().length > 1,
        run: (api) => cycleTab(api, -1),
      },
    ],
    tabbar: [{ id: "project.doc-tabs", component: DocTabs }],
    shortcuts: [
      { id: "project.new.keys", command: "project.new", keys: "Mod+N" },
      {
        id: "project.open-file.keys",
        command: "project.open-file",
        keys: "Mod+O",
      },
      {
        id: "project.open-folder.keys",
        command: "project.open-folder",
        keys: "Mod+Shift+O",
      },
      { id: "project.save.keys", command: "project.save", keys: "Mod+S" },
      { id: "project.close-tab.keys", command: "project.close-tab", keys: "Mod+W" },
      { id: "project.next-tab.keys", command: "project.next-tab", keys: "Ctrl+Tab" },
      { id: "project.prev-tab.keys", command: "project.prev-tab", keys: "Ctrl+Shift+Tab" },
    ],
    status: [
      { id: "project.summary", align: "start", component: ProjectStatus },
    ],
    overlays: [{ id: "project.new-font", component: NewFontDialog }],
    notices: [
      { id: "project.recovery", component: RecoveryNotice, order: 0 },
      { id: "project.warnings", component: WarningsNotice, order: 1 },
      { id: "project.font-licence", component: FontLicenceNotice, order: 0 },
      { id: "project.font-report", component: FontReportNotice, order: 1 },
    ],
  },
};

export default manifest;
