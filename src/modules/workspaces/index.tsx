import { useEffect, useRef, useState } from "react";
import { PanelsTopLeft, Trash2 } from "lucide-react";
import type { ModuleManifest, SlotProps, StudioApi, TKey } from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { useSetting, useStructure } from "../../ui/hooks.ts";
import { parseWorkspaces, withWorkspace, type Workspace } from "./store.ts";
import "./workspaces.css";

interface Preset {
  readonly id: string;
  readonly title: TKey;
  readonly view: string;
  readonly collapsed: string;
  readonly text?: string;
}

const PRESETS: readonly Preset[] = [
  { id: "drawing", title: "workspaces.drawing", view: "glyphs.editor", collapsed: "" },
  { id: "spacing", title: "workspaces.spacing", view: "textview.text", collapsed: "", text: "spacing" },
  { id: "kerning", title: "workspaces.kerning", view: "textview.text", collapsed: "glyphinfo.panel", text: "kerning" },
];

const read = (api: StudioApi) => parseWorkspaces(api.settings.get<string>("core.workspaces"));

function applyPreset(api: StudioApi, p: Preset) {
  api.settings.set("shell.collapsed", p.collapsed);
  if (p.text) api.settings.set("textview.mode", p.text);
  api.view.set(p.view);
}

function apply(api: StudioApi, w: Workspace) {
  api.settings.set("shell.collapsed", w.collapsed);
  api.settings.set("shell.order", w.order);
  api.settings.set("shell.panel-left", w.left);
  api.settings.set("shell.panel-right", w.right);
  api.settings.set("shell.panel-bottom", w.bottom);
  if (w.view && api.views().some((v) => v.id === w.view)) api.view.set(w.view);
}

function save(api: StudioApi, name: string) {
  const w: Workspace = {
    name,
    view: api.view.get(),
    collapsed: api.settings.get<string>("shell.collapsed"),
    order: api.settings.get<string>("shell.order"),
    left: api.settings.get<number>("shell.panel-left"),
    right: api.settings.get<number>("shell.panel-right"),
    bottom: api.settings.get<number>("shell.panel-bottom"),
  };
  api.settings.set("core.workspaces", JSON.stringify(withWorkspace(read(api), w)));
}

function Menu({ api, onClose }: { api: StudioApi; onClose: () => void }) {
  const raw = useSetting<string>(api, "core.workspaces");
  const [name, setName] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const saved = parseWorkspaces(raw);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("button")?.focus();
    const outside = (e: PointerEvent) => {
      const host = ref.current?.parentElement;
      if (host && e.target instanceof Node && !host.contains(e.target)) onClose();
    };
    window.addEventListener("pointerdown", outside, true);
    return () => window.removeEventListener("pointerdown", outside, true);
  }, [onClose]);
  const commit = () => {
    if (!name.trim()) return;
    save(api, name.trim());
    setName("");
  };
  return (
    <div
      ref={ref}
      className="ws"
      role="group"
      aria-label={api.t("workspaces.title")}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
    >
      {PRESETS.map((p) => (
        <button
          key={p.id}
          type="button"
          className="ws-item"
          onClick={() => {
            applyPreset(api, p);
            onClose();
          }}
        >
          {api.t(p.title)}
        </button>
      ))}
      {saved.length > 0 && <hr className="ws-line" />}
      {saved.map((w) => (
        <div key={w.name} className="ws-row">
          <button
            type="button"
            className="ws-item"
            onClick={() => {
              apply(api, w);
              onClose();
            }}
          >
            {w.name}
          </button>
          <button type="button" className="ws-delete" aria-label={api.t("workspaces.delete", { name: w.name })} title={api.t("workspaces.delete", { name: w.name })} onClick={() => api.settings.set("core.workspaces", JSON.stringify(saved.filter((x) => x.name !== w.name)))}>
            <Trash2 size={12} />
          </button>
        </div>
      ))}
      <hr className="ws-line" />
      <form
        className="ws-save"
        onSubmit={(e) => {
          e.preventDefault();
          commit();
        }}
      >
        <input className="zs-field-input" value={name} placeholder={api.t("workspaces.name")} aria-label={api.t("workspaces.name")} onChange={(e) => setName(e.target.value)} />
        <Button type="submit" disabled={!name.trim()}>
          {api.t("workspaces.save")}
        </Button>
      </form>
    </div>
  );
}

function WorkspaceButton({ api }: SlotProps) {
  useStructure(api);
  const [open, setOpen] = useState(false);
  if (!api.project.current()) return null;
  const title = api.t("workspaces.title");
  return (
    <span className="ws-host">
      <button type="button" className="ws-open" aria-label={title} title={title} aria-expanded={open} onClick={() => setOpen(!open)}>
        <PanelsTopLeft size={14} strokeWidth={1.6} />
      </button>
      {open && <Menu api={api} onClose={() => setOpen(false)} />}
    </span>
  );
}

const hasProject = (api: StudioApi) => !!api.project.current();

const manifest: ModuleManifest = {
  id: "workspaces",
  name: "module.workspaces",
  modes: ["designer"],
  contributes: {
    commands: PRESETS.map((p) => ({ id: `workspaces.${p.id}`, title: `command.workspace.${p.id}` as TKey, enabled: hasProject, run: (api: StudioApi) => applyPreset(api, p) })),
    titlebar: [{ id: "workspaces.button", component: WorkspaceButton, order: -1 }],
  },
};

export default manifest;
