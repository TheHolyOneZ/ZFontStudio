import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { documentDir, homeDir } from "@tauri-apps/api/path";
import { ask, open, save } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { BackupBackend, BackupSet, BridgeBackend, BridgeMessage, BridgePeer, BinaryFile, ExportBackend, ExportRequest, ExportSummary, FeaCheck, FeatureBackend, FileBackend, FontImportBackend, LinkBackend, MasterBackend, NewFontBackend, OutlineBackend, RawPoint, FontSummary, ImportReport, ProjectBackend, RecoveryBackend, RecoveryPayload, SaveRequest, SaveSummary, TextFile } from "../core/api.ts";
import type { ProjectSnapshot } from "../core/document/snapshot.ts";
import type { SettingsBackend } from "../core/settings.ts";
import { t } from "./i18n.ts";

export const ipc = {
  getPrefs: () => invoke<Record<string, unknown> | null>("get_prefs"),
  setPrefs: (prefs: Record<string, unknown>) => invoke<void>("set_prefs", { prefs }),
  openProject: (path: string) => invoke<ProjectSnapshot>("open_project", { path }),
  saveProject: (request: SaveRequest) => invoke<SaveSummary>("save_project", { request }),
  exportFonts: (request: ExportRequest) => invoke<ExportSummary>("export_fonts", { request }),
  startupPath: () => invoke<string | null>("startup_path"),
};

export function confirmDiscard(unsaved: number): Promise<boolean> {
  return ask(t("unsaved.body", { count: unsaved }), {
    title: t("unsaved.title"),
    kind: "warning",
    okLabel: t("unsaved.discard"),
    cancelLabel: t("unsaved.keep"),
  });
}

function parentFolder(path: string): string | undefined {
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return cut > 0 ? path.slice(0, cut) : undefined;
}

let lastFolder: string | undefined;

async function startFolder(): Promise<string | undefined> {
  if (lastFolder) return lastFolder;
  for (const dir of [documentDir, homeDir]) {
    try {
      return await dir();
    } catch {
      continue;
    }
  }
  return undefined;
}

function remember(picked: string | string[] | null, folder: boolean): void {
  const first = Array.isArray(picked) ? picked[0] : picked;
  if (!first) return;
  lastFolder = folder ? first : (parentFolder(first) ?? lastFolder);
}

function joinPath(folder: string | undefined, name: string): string {
  if (!folder) return name;
  const sep = folder.includes("\\") && !folder.includes("/") ? "\\" : "/";
  return folder.endsWith(sep) ? `${folder}${name}` : `${folder}${sep}${name}`;
}

export const tauriProjectBackend: ProjectBackend = {
  async pick(kind) {
    const defaultPath = await startFolder();
    const picked = await open(
      kind === "folder"
        ? { multiple: false, directory: true, defaultPath }
        : { multiple: false, directory: false, defaultPath, filters: [{ name: "Designspace, UFO", extensions: ["designspace", "plist", "glif", "fea"] }] },
    );
    remember(picked, kind === "folder");
    return typeof picked === "string" ? picked : null;
  },
  load: (path) => ipc.openProject(path),
  save: (request) => ipc.saveProject(request),
  confirmDiscard,
};

export const tauriExportBackend: ExportBackend = {
  async pickFolder(project) {
    const picked = await open({ multiple: false, directory: true, title: t("export.pickFolder"), defaultPath: parentFolder(project) ?? (await startFolder()) });
    return typeof picked === "string" ? picked : null;
  },
  run: (request) => ipc.exportFonts(request),
};

export const tauriLinkBackend: LinkBackend = {
  open: (url) => openUrl(url),
};

export const tauriFileBackend: FileBackend = {
  async openText(title, extensions) {
    const picked = await open({ multiple: false, directory: false, title, defaultPath: await startFolder(), filters: [{ name: extensions.join(", ").toUpperCase(), extensions: [...extensions, ...extensions.map((e) => e.toUpperCase())] }] });
    remember(picked, false);
    if (typeof picked !== "string") return null;
    return { path: picked, text: await invoke<string>("read_text_file", { path: picked }) };
  },
  async openBinary(title, extensions) {
    const picked = await open({ multiple: false, directory: false, title, defaultPath: await startFolder(), filters: [{ name: extensions.join(", ").toUpperCase(), extensions: [...extensions, ...extensions.map((e) => e.toUpperCase())] }] });
    remember(picked, false);
    if (typeof picked !== "string") return null;
    const data = await invoke<ArrayBuffer>("read_binary_file", { path: picked });
    return { path: picked, bytes: new Uint8Array(data) };
  },
  async openBinaries(title, extensions) {
    const picked = await open({ multiple: true, directory: false, title, defaultPath: await startFolder(), filters: [{ name: extensions.join(", ").toUpperCase(), extensions: [...extensions, ...extensions.map((e) => e.toUpperCase())] }] });
    remember(picked, false);
    if (!picked) return null;
    const paths = Array.isArray(picked) ? picked : [picked];
    const out: BinaryFile[] = [];
    for (const path of paths) out.push({ path, bytes: new Uint8Array(await invoke<ArrayBuffer>("read_binary_file", { path })) });
    return out;
  },
  async openFolderTexts(title, extensions) {
    const folder = await open({ multiple: false, directory: true, title, defaultPath: await startFolder() });
    remember(folder, true);
    if (typeof folder !== "string") return null;
    const files = await invoke<TextFile[]>("read_folder_texts", { folder, extensions });
    return { folder, files };
  },
  async saveBinary(target, bytes) {
    const path = await save({ title: target.title, defaultPath: joinPath(await startFolder(), target.name), filters: [{ name: target.extensions.join(", ").toUpperCase(), extensions: [...target.extensions] }] });
    if (!path) return null;
    remember(path, false);
    await invoke("write_binary_file", bytes, { headers: { path: encodeURIComponent(path) } });
    return path;
  },
  writeText: (path, text) => invoke<void>("write_text_file", { path, text }),
  async pickFolder(title) {
    const picked = await open({ multiple: false, directory: true, title, defaultPath: await startFolder() });
    remember(picked, true);
    return typeof picked === "string" ? picked : null;
  },
};

export const tauriFontImportBackend: FontImportBackend = {
  async pick() {
    const picked = await open({ multiple: false, directory: false, title: t("fonts.pick"), defaultPath: await startFolder(), filters: [{ name: "TrueType, OpenType, TTC, WOFF", extensions: ["ttf", "otf", "ttc", "otc", "woff", "woff2", "TTF", "OTF", "TTC", "OTC", "WOFF", "WOFF2"] }] });
    remember(picked, false);
    return typeof picked === "string" ? picked : null;
  },
  inspect: (path, index) => invoke<FontSummary>("inspect_font", { path, index }),
  convert: (path, index) => invoke<ImportReport>("import_font", { path, index }),
};

export const tauriNewFontBackend: NewFontBackend = {
  async pickFolder(title) {
    const picked = await open({ multiple: false, directory: true, title, defaultPath: await startFolder() });
    remember(picked, true);
    return typeof picked === "string" ? picked : null;
  },
  create: (folder, plan) => invoke<string>("create_font", { folder, request: plan }),
};

export const tauriMasterBackend: MasterBackend = {
  freePath: (beside, family, style, taken) => invoke<string>("free_source_path", { beside, family, style, taken }),
  createDesignspace: (request) => invoke<string>("create_designspace", { request }),
};

export const tauriOutlineBackend: OutlineBackend = {
  expandStrokes: (fills, strokes) => invoke<RawPoint[][]>("expand_strokes", { fills: fills.map((c) => c.points), strokes }),
  combine: (op, a, b) => invoke<RawPoint[][]>("combine_outlines", { op, a: a.map((c) => c.points), b: b.map((c) => c.points) }),
};

export const tauriBackupBackend: BackupBackend = {
  list: (project) => invoke<BackupSet[]>("list_backups", { project }),
  restore: (project, id) => invoke<number>("restore_backup", { project, id }),
};

export const tauriFeatureBackend: FeatureBackend = {
  check: (text, glyphs, ufo, axes) => invoke<FeaCheck>("check_features", { text, glyphs, ufo, axes }),
};

export const tauriRecoveryBackend: RecoveryBackend = {
  write: (project, payload) => invoke<void>("write_recovery", { project, payload }),
  read: (project) => invoke<RecoveryPayload | null>("read_recovery", { project }),
  clear: (project) => invoke<void>("clear_recovery", { project }),
};

export function tauriSettingsBackend(delayMs = 500): SettingsBackend {
  let timer: number | undefined;
  return {
    save(values) {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void ipc.setPrefs({ ...values }), delayMs);
    },
  };
}

export const tauriBridgeBackend: BridgeBackend = {
  start: () => invoke<boolean>("bridge_start"),
  stop: () => invoke<void>("bridge_stop"),
  manager: () => invoke<BridgePeer | null>("bridge_manager"),
  send: (message) => invoke<BridgeMessage>("bridge_send", { message }),
  testFolder: () => invoke<string>("bridge_test_folder"),
  takePending: () => invoke<string[]>("bridge_take_pending"),
  onOpen: (listener) => listen<string[]>("bridge-open", (e) => listener(e.payload)),
  onChanged: (listener) => listen<string>("bridge-changed", (e) => listener(e.payload)),
};
