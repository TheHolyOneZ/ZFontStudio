import { useRef } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Minus, Square, X } from "lucide-react";
import type { Studio } from "../core/api.ts";
import type { ViewContribution } from "../core/manifest.ts";
import { useSetting, useStructure, useUnsaved } from "../ui/hooks.ts";
import { useIndicator } from "../ui/motion.ts";
import type { Mode } from "../core/manifest.ts";

interface TitlebarProps {
  studio: Studio;
  views: readonly ViewContribution[];
  activeView: string | undefined;
  onView: (id: string) => void;
}

function MacLights({ studio }: { studio: Studio }) {
  const { t } = studio.api;
  const win = getCurrentWindow();
  return (
    <div className="mac-lights">
      <button className="mac-light mac-light-close" aria-label={t("titlebar.close")} onClick={() => void win.close()} />
      <button className="mac-light mac-light-min" aria-label={t("titlebar.minimize")} onClick={() => void win.minimize()} />
      <button className="mac-light mac-light-max" aria-label={t("titlebar.maximize")} onClick={() => void win.toggleMaximize()} />
    </div>
  );
}

function ModeSwitch({ studio }: { studio: Studio }) {
  const { api } = studio;
  const mode = useSetting<Mode>(api, "core.mode");
  const pick = (next: Mode) => {
    api.settings.set("core.modeChosen", true);
    api.setMode(next);
  };
  return (
    <div className="titlebar-mode" role="group" aria-label={api.t("mode.switch")}>
      <button className="titlebar-mode-option" aria-pressed={mode === "beginner"} onClick={() => pick("beginner")}>
        {api.t("mode.beginner")}
      </button>
      <button className="titlebar-mode-option" aria-pressed={mode === "designer"} onClick={() => pick("designer")}>
        {api.t("mode.designer")}
      </button>
    </div>
  );
}

export function Titlebar({ studio, views, activeView, onView }: TitlebarProps) {
  const { api } = studio;
  const { t } = api;
  useStructure(api);
  const unsaved = useUnsaved(api);
  const project = api.project.current();
  const mac = api.platform === "mac";
  const win = getCurrentWindow();
  const tabs = useRef<HTMLElement>(null);
  useIndicator(tabs, '.titlebar-view[aria-pressed="true"]', `${activeView}|${views.length}`);
  return (
    <header className="titlebar" data-tauri-drag-region>
      {mac && <MacLights studio={studio} />}
      <div className="titlebar-brand" data-tauri-drag-region>
        <img className="titlebar-mark" src="/icon.png" alt="" draggable={false} data-tauri-drag-region />
        <span className="titlebar-app" data-tauri-drag-region>
          {t("app.name")}
        </span>
        {project && (
          <span className="titlebar-project" data-tauri-drag-region>
            {project.name}
            {unsaved > 0 && <span className="titlebar-unsaved" role="img" aria-label={t("status.unsaved", { count: unsaved })} title={t("status.unsaved", { count: unsaved })} />}
          </span>
        )}
      </div>
      {views.length > 1 && (
        <nav ref={tabs} className="titlebar-views" aria-label={t("shell.views")}>
          <span className="zs-indicator" aria-hidden="true" />
          {views.map((v) => (
            <button key={v.id} className="titlebar-view" aria-pressed={v.id === activeView} onClick={() => onView(v.id)}>
              {t(v.title)}
            </button>
          ))}
        </nav>
      )}
      <div className="titlebar-fill" data-tauri-drag-region />
      {studio.registry.list("titlebar", api.mode()).map((c) => (
        <c.component key={c.id} api={api} />
      ))}
      <ModeSwitch studio={studio} />
      {!mac && (
        <div className="titlebar-controls">
          <button aria-label={t("titlebar.minimize")} onClick={() => void win.minimize()}>
            <Minus size={13} strokeWidth={1.5} />
          </button>
          <button aria-label={t("titlebar.maximize")} onClick={() => void win.toggleMaximize()}>
            <Square size={10} strokeWidth={1.5} />
          </button>
          <button className="titlebar-close" aria-label={t("titlebar.close")} onClick={() => void win.close()}>
            <X size={13} strokeWidth={1.5} />
          </button>
        </div>
      )}
    </header>
  );
}
