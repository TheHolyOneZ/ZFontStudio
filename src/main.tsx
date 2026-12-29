import "@fontsource-variable/inter";
import "./design/tokens.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { createStudio } from "./core/api.ts";
import { openTarget } from "./core/files.ts";
import { detectPlatform } from "./core/platform.ts";
import type { ModuleManifest } from "./core/manifest.ts";
import { isLocalePref, setLocalePref, t } from "./lib/i18n.ts";
import { confirmDiscard, ipc, tauriBackupBackend, tauriBridgeBackend, tauriExportBackend, tauriFeatureBackend, tauriFileBackend, tauriFontImportBackend, tauriLinkBackend, tauriMasterBackend, tauriNewFontBackend, tauriOutlineBackend, tauriProjectBackend, tauriRecoveryBackend, tauriSettingsBackend } from "./lib/ipc.ts";
import { onSystemThemeChange, paintTheme, resolveTheme, type ThemePref } from "./lib/theme.ts";
import { appearanceFrom } from "./lib/themeTokens.ts";
import { Shell } from "./shell/Shell.tsx";
import { APP_VERSION } from "./lib/version.ts";

const found = import.meta.glob<ModuleManifest>("./modules/*/index.{ts,tsx}", { eager: true, import: "default" });

let shown = false;

async function boot() {
  const studio = createStudio({
    version: APP_VERSION,
    platform: detectPlatform(navigator),
    t,
    settingsBackend: tauriSettingsBackend(),
    projectBackend: tauriProjectBackend,
    recoveryBackend: tauriRecoveryBackend,
    exportBackend: tauriExportBackend,
    featureBackend: tauriFeatureBackend,
    fontImportBackend: tauriFontImportBackend,
    fileBackend: tauriFileBackend,
    linkBackend: tauriLinkBackend,
    newFontBackend: tauriNewFontBackend,
    masterBackend: tauriMasterBackend,
    outlineBackend: tauriOutlineBackend,
    backupBackend: tauriBackupBackend,
    bridgeBackend: tauriBridgeBackend,
  });
  studio.install(Object.values(found));

  const prefs = await ipc.getPrefs().catch(() => null);
  if (prefs) studio.settings.hydrate(prefs);

  let painted = "";
  const applyLook = (animate: boolean) => {
    const pref = studio.settings.get<ThemePref>("core.theme");
    const radius = studio.settings.get<number>("core.radius");
    const base = resolveTheme(pref);
    const look = studio.settings.get<string>("core.appearance");
    const stamp = `${base}:${radius}:${look}`;
    if (stamp === painted) return;
    painted = stamp;
    paintTheme({ ...appearanceFrom(look), radius }, base, animate);
    const canvas = getComputedStyle(document.documentElement).getPropertyValue("--canvas").trim();
    if (/^#[0-9a-f]{6}$/i.test(canvas)) void getCurrentWindow().setBackgroundColor(canvas).catch(() => {});
  };
  const applyFont = () => {
    const font = studio.settings.get<string>("core.uiFont").trim();
    const root = document.documentElement;
    if (!font) root.style.removeProperty("--font-lead");
    else root.style.setProperty("--font-lead", font === "system" ? "system-ui" : `"${font.replace(/["\\]/g, "")}"`);
  };
  const applyLocale = () => {
    const locale = studio.settings.get<string>("core.locale");
    setLocalePref(isLocalePref(locale) ? locale : "system");
  };
  applyLook(false);
  applyLocale();
  applyFont();
  studio.settings.subscribe(() => {
    applyLook(true);
    applyLocale();
    applyFont();
  });
  onSystemThemeChange(() => applyLook(true));

  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <Shell studio={studio} />
    </StrictMode>,
  );
  const win = getCurrentWindow();
  await win.onCloseRequested(async (event) => {
    const unsaved = studio.api.project.tabs().filter((tab) => tab.dirty > 0);
    if (unsaved.length === 0) return;
    event.preventDefault();
    if (!(await confirmDiscard(unsaved.reduce((sum, tab) => sum + tab.dirty, 0)))) return;
    await Promise.all(unsaved.map((tab) => tauriRecoveryBackend.clear(tab.path).catch(() => {})));
    await win.destroy();
  });
  await win.show();
  shown = true;
  const startup = await ipc.startupPath().catch(() => null);
  if (startup && openTarget(startup) === "font") await studio.api.fonts.start(startup);
  else if (startup) await studio.api.project.openPath(startup);
}

function showBootFailure(error: unknown) {
  let win: ReturnType<typeof getCurrentWindow> | null = null;
  try {
    win = getCurrentWindow();
  } catch {
    win = null;
  }
  const root = document.getElementById("root");
  if (root) {
    const box = document.createElement("div");
    box.className = "boot-failed";
    box.setAttribute("role", "alert");
    const title = document.createElement("p");
    title.textContent = t("shell.bootFailed");
    const details = document.createElement("pre");
    details.textContent = error instanceof Error ? (error.stack ?? error.message) : String(error);
    box.append(title, details);
    if (win) {
      const target = win;
      const close = document.createElement("button");
      close.type = "button";
      close.className = "zs-button";
      close.textContent = t("titlebar.close");
      close.addEventListener("click", () => void target.destroy());
      box.append(close);
    }
    root.replaceChildren(box);
  }
  void win?.show().catch(() => {});
}

void boot().catch((error: unknown) => {
  console.error(error);
  if (!shown) showBootFailure(error);
});
