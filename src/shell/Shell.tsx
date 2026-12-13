import { useEffect, useSyncExternalStore } from "react";
import { leaveToField, type Studio } from "../core/api.ts";
import { useSetting, useStructure } from "../ui/hooks.ts";
import { useT } from "../lib/i18n.ts";
import type { Mode } from "../core/manifest.ts";
import { Titlebar } from "./Titlebar.tsx";
import { ToolRail } from "./ToolRail.tsx";
import { PanelArea } from "./PanelArea.tsx";
import { StatusBar } from "./StatusBar.tsx";
import { ResizeGrips } from "./ResizeGrips.tsx";
import "./shell.css";

function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

export function Shell({ studio }: { studio: Studio }) {
  const { api, registry } = studio;
  useSyncExternalStore(registry.subscribe, registry.version, registry.version);
  useStructure(api);
  useT();
  const mode = useSetting<Mode>(api, "core.mode");
  useSyncExternalStore(api.view.subscribe, api.view.get);
  const tool = useSyncExternalStore(api.tool.subscribe, api.tool.get);
  useSyncExternalStore(api.document.subscribe, () => api.panels().map((p) => p.id).join("\u0000"));
  useSyncExternalStore(api.glyph.subscribe, () => api.panels().map((p) => p.id).join("\u0000"));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
      const field = typing(e.target) ? (e.target as HTMLElement) : null;
      if (field && leaveToField(e, api.platform)) return;
      let committed = false;
      const commitField = () => {
        committed = true;
        field?.blur();
      };
      if (studio.dispatchKey(e, field ? commitField : undefined)) e.preventDefault();
      if (committed && field?.isConnected && (document.activeElement === null || document.activeElement === document.body)) field.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [studio]);

  const views = api.views();
  const view = api.activeView() ?? undefined;
  const tools = registry.list("tools", mode);
  const panels = api.panels();
  const left = panels.filter((p) => p.slot === "left");
  const right = panels.filter((p) => p.slot === "right");
  const bottom = panels.filter((p) => p.slot === "bottom");
  const status = registry.list("status", mode);
  const notices = registry.list("notices", mode);
  const overlays = registry.list("overlays", mode);

  return (
    <div className="shell" data-platform={api.platform}>
      <Titlebar studio={studio} views={views} activeView={view?.id} onView={(id) => api.view.set(id)} />
      {registry.list("tabbar", mode).map((c) => (
        <c.component key={c.id} api={api} />
      ))}
      <div className="shell-body">
        {tools.length > 0 && view?.sharedPanels !== false && <ToolRail studio={studio} tools={tools} active={tool ?? tools[0].id} onTool={(id) => api.tool.set(id)} labelled={mode === "beginner"} />}
        {left.length > 0 && <PanelArea studio={studio} slot="left" panels={left} />}
        <div className="shell-center">
          {notices.map((n) => (
            <n.component key={n.id} api={api} />
          ))}
          <main className="view-host">{view && <view.component api={api} />}</main>
          {bottom.length > 0 && <PanelArea studio={studio} slot="bottom" panels={bottom} />}
        </div>
        {right.length > 0 && <PanelArea studio={studio} slot="right" panels={right} />}
      </div>
      <StatusBar studio={studio} items={status} />
      {overlays.map((o) => (
        <o.component key={o.id} api={api} />
      ))}
      {api.platform !== "mac" && <ResizeGrips />}
    </div>
  );
}
