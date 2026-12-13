import { useEffect, useRef, useState, type ComponentType, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { FilePlus2, FileType2, Folder, FolderOpen, Plus, X, type LucideProps } from "lucide-react";
import type { SlotProps, StudioApi, TKey } from "../../core/api.ts";
import { Kbd } from "../../ui/Button.tsx";
import { useUnsaved } from "../../ui/hooks.ts";
import { folderOf, parseRecent } from "./recent.ts";
import "./project.css";

interface MenuEntry {
  readonly id: string;
  readonly icon: ComponentType<LucideProps>;
  readonly label: TKey;
  readonly keys: string | null;
  readonly run: () => void;
}

function OpenMenu({ api, anchor, onClose }: { api: StudioApi; anchor: HTMLElement; onClose: () => void }) {
  const { t } = api;
  const pop = useRef<HTMLDivElement>(null);
  const [, setBump] = useState(0);
  const rect = anchor.getBoundingClientRect();
  const entries: MenuEntry[] = [];
  if (api.project.canCreate())
    entries.push({
      id: "project.new",
      icon: FilePlus2,
      label: "command.newFont",
      keys: api.commands.shortcutLabel("project.new"),
      run: () => void api.commands.execute("project.new"),
    });
  entries.push(
    { id: "project.open-file", icon: FolderOpen, label: "command.openFile", keys: api.commands.shortcutLabel("project.open-file"), run: () => void api.commands.execute("project.open-file") },
    { id: "project.open-folder", icon: Folder, label: "command.openFolder", keys: api.commands.shortcutLabel("project.open-folder"), run: () => void api.commands.execute("project.open-folder") },
  );
  if (api.fonts.available())
    entries.push({ id: "project.open-font", icon: FileType2, label: "command.openFont", keys: null, run: () => void api.commands.execute("project.open-font") });
  const recent = parseRecent(api.settings.get<string>("project.recent") ?? "");

  useEffect(() => {
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node;
      if (pop.current && !pop.current.contains(target) && !anchor.contains(target)) onClose();
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
        anchor.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey, true);
    pop.current?.querySelector("button")?.focus();
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [anchor, onClose]);

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const buttons = Array.from(pop.current?.querySelectorAll("button") ?? []);
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    let next = -1;
    if (e.key === "ArrowDown") next = (i + 1) % buttons.length;
    else if (e.key === "ArrowUp") next = (i - 1 + buttons.length) % buttons.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = buttons.length - 1;
    if (next >= 0) {
      e.preventDefault();
      buttons[next].focus();
    }
  };

  const choose = (fn: () => void) => {
    onClose();
    fn();
  };

  const forget = (path: string) => {
    api.settings.set("project.recent", JSON.stringify(recent.filter((r) => r.path !== path)));
    setBump((n) => n + 1);
  };

  return createPortal(
    <div
      ref={pop}
      className="doc-tab-menu"
      role="menu"
      aria-label={t("tab.new")}
      style={{ top: rect.bottom + 4, left: Math.max(8, Math.min(rect.left, window.innerWidth - 288)) }}
      onKeyDown={onKeyDown}
    >
      {entries.map((e) => (
        <button key={e.id} type="button" role="menuitem" className="doc-tab-menu-item" onClick={() => choose(e.run)}>
          <e.icon size={15} strokeWidth={1.5} aria-hidden="true" />
          <span className="doc-tab-menu-label">{t(e.label)}</span>
          {e.keys && <Kbd>{e.keys}</Kbd>}
        </button>
      ))}
      {recent.length > 0 && (
        <>
          <div className="doc-tab-menu-sep" role="separator" />
          <div className="doc-tab-menu-heading">{t("start.recent")}</div>
          {recent.map((r) => (
            <div key={r.path} className="doc-tab-menu-recent-row">
              <button type="button" role="menuitem" className="doc-tab-menu-item doc-tab-menu-recent" title={r.path} onClick={() => choose(() => void api.project.openPath(r.path))}>
                <FolderOpen size={15} strokeWidth={1.5} aria-hidden="true" />
                <span className="doc-tab-menu-recent-text">
                  <span className="doc-tab-menu-label">{r.name}</span>
                  <span className="doc-tab-menu-recent-path">{folderOf(r.path)}</span>
                </span>
              </button>
              <button
                type="button"
                className="doc-tab-menu-forget"
                aria-label={t("start.forget", { name: r.name })}
                title={t("start.forget", { name: r.name })}
                onClick={() => forget(r.path)}
              >
                <X size={13} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>
          ))}
        </>
      )}
    </div>,
    document.body,
  );
}

function DocTabs({ api }: SlotProps) {
  const [, setTick] = useState(0);
  const [menu, setMenu] = useState(false);
  const newRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const bump = () => setTick((n) => n + 1);
    const offs = [
      api.events.on("project:tabsChanged", bump),
      api.events.on("project:opened", bump),
    ];
    return () => offs.forEach((off) => off());
  }, [api]);
  const unsaved = useUnsaved(api);
  const tabs = api.project.tabs();
  const empty = tabs.length === 0;
  const { t } = api;
  const active = api.project.activeTab();
  // The nav is always rendered so the shell's grid rows keep their
  // assignment; when there are no tabs it collapses to zero height.
  return (
    <nav
      className="doc-tabs"
      data-empty={empty || undefined}
      role={empty ? undefined : "tablist"}
      aria-label={t("shell.tabs")}
      aria-hidden={empty || undefined}
    >
      {tabs.map((tab) => {
        const dirty = tab.id === active ? unsaved : tab.dirty;
        const isActive = tab.id === active;
        return (
          <div key={tab.id} className="doc-tab" data-active={isActive || undefined}>
            <button
              className="doc-tab-name"
              role="tab"
              aria-selected={isActive}
              title={tab.path}
              onClick={() => api.project.activateTab(tab.id)}
            >
              <span className="doc-tab-label">{tab.name}</span>
              {dirty > 0 && (
                <span
                  className="doc-tab-dirty"
                  role="img"
                  aria-label={t("status.unsaved", { count: dirty })}
                  title={t("status.unsaved", { count: dirty })}
                />
              )}
            </button>
            <button
              className="doc-tab-close"
              aria-label={t("tab.close")}
              title={t("tab.close")}
              onClick={() => void api.project.closeTab(tab.id)}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  void api.project.closeTab(tab.id);
                }
              }}
            >
              <X size={11} strokeWidth={1.75} />
            </button>
          </div>
        );
      })}
      {!empty && (
        <>
          <button
            ref={newRef}
            className="doc-tab-new"
            data-open={menu || undefined}
            aria-haspopup="menu"
            aria-expanded={menu}
            aria-label={t("tab.new")}
            title={t("tab.new")}
            onClick={() => setMenu((v) => !v)}
          >
            <Plus size={13} strokeWidth={1.75} />
          </button>
          {menu && newRef.current && <OpenMenu api={api} anchor={newRef.current} onClose={() => setMenu(false)} />}
        </>
      )}
    </nav>
  );
}

export default DocTabs;
