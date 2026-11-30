import { useMemo, useState, useSyncExternalStore } from "react";
import { createSignal, glyphChar, isComposed, type ModuleManifest, type SlotProps, type StudioApi } from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { Dialog } from "../../ui/Dialog.tsx";
import { charsOf } from "./build.ts";
import { applyPlan, mastersOf, planComposites, type CompositePlan, type PlanItem } from "./plan.ts";
import "./composites.css";

interface State {
  open: boolean;
  result: { built: number; skipped: readonly PlanItem[] } | null;
  readonly signal: ReturnType<typeof createSignal>;
}

const states = new WeakMap<StudioApi, State>();

function stateFor(api: StudioApi): State {
  let s = states.get(api);
  if (!s) {
    s = { open: false, result: null, signal: createSignal() };
    states.set(api, s);
  }
  return s;
}

function useCompositeState(api: StudioApi) {
  const s = stateFor(api);
  useSyncExternalStore(s.signal.subscribe, s.signal.version);
  return s;
}

const hasProject = (api: StudioApi) => api.document.has(api.keys.project());

function hex(cp: number) {
  return `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`;
}

export function describeItem(t: StudioApi["t"], item: PlanItem): string {
  switch (item.status) {
    case "add":
      return t("composites.willAdd");
    case "update":
      return t("composites.willUpdate");
    case "drawn":
      return t("composites.drawn");
    case "exists":
      return t("composites.exists");
    default:
      if (item.problem?.kind === "noBase") return t("composites.noBase", { char: `${glyphChar(item.problem.char)} ${hex(item.problem.char)}` });
      if (item.problem?.kind === "noMark") return t("composites.noMark", { char: `${glyphChar(item.problem.char)} ${hex(item.problem.char)}` });
      return t("composites.notComposite");
  }
}

function run(api: StudioApi, plan: CompositePlan) {
  const built = plan.items.filter((i) => i.status === "add" || i.status === "update");
  if (built.length > 0) api.transact({ key: "edit.buildComposites", vars: { count: built.length } }, (tx) => applyPlan(api, plan, tx));
  const s = stateFor(api);
  s.result = { built: built.length, skipped: plan.items.filter((i) => i.status === "drawn" || i.status === "problem" || i.status === "exists") };
  s.signal.notify();
}

function selectedChars(api: StudioApi): number[] {
  const masters = mastersOf(api);
  if (masters.length === 0) return [];
  const names = api.glyphSelection.get().length > 0 ? api.glyphSelection.get() : api.glyph.get() ? [api.glyph.get()!.glyph] : [];
  return names.flatMap((n) => masters[0].master.lookup(n)?.unicodes.slice(0, 1) ?? []);
}

function AddDialog({ api }: SlotProps) {
  const [text, setText] = useState("");
  const plan = useMemo(() => planComposites(api, charsOf(text), "add"), [api, text]);
  const ready = plan.items.filter((i) => i.status === "add" || i.status === "update").length;
  const close = () => {
    const s = stateFor(api);
    s.open = false;
    s.signal.notify();
  };
  const build = () => {
    if (ready === 0) return;
    run(api, plan);
    close();
  };
  return (
    <Dialog
      title={api.t("composites.title")}
      onClose={close}
      onSubmit={build}
      footer={
        <>
          <Button type="button" onClick={close}>
            {api.t("composites.cancel")}
          </Button>
          <Button type="submit" tone="primary" disabled={ready === 0}>
            {api.t("composites.build", { count: ready })}
          </Button>
        </>
      }
    >
        <p className="cmp-body">{api.t("composites.body")}</p>
        <input
          data-autofocus=""
          className="zs-field-input cmp-input"
          value={text}
          placeholder="ÄÖÜäöüßÇçÑñ"
          aria-label={api.t("composites.chars")}
          spellCheck={false}
          onChange={(e) => setText(e.target.value)}
        />
        {plan.items.length > 0 && (
          <ul className="cmp-list">
            {plan.items.map((item) => (
              <li key={item.char} className="cmp-item" data-status={item.status}>
                <span className="cmp-char">{glyphChar(item.char)}</span>
                <span className="cmp-name">{item.name || hex(item.char)}</span>
                <span className="cmp-status">{describeItem(api.t, item)}</span>
              </li>
            ))}
          </ul>
        )}
    </Dialog>
  );
}

function Overlay({ api }: SlotProps) {
  const s = useCompositeState(api);
  return s.open ? <AddDialog api={api} /> : null;
}

function ResultNotice({ api }: SlotProps) {
  const s = useCompositeState(api);
  if (!s.result) return null;
  const { built, skipped } = s.result;
  const dismiss = () => {
    s.result = null;
    s.signal.notify();
  };
  return (
    <div className={`notice${skipped.length > 0 ? " notice-warning" : ""}`} role="status">
      <div className="notice-text">
        <p>{api.t("composites.built", { count: built })}</p>
        {skipped.length > 0 && (
          <ul className="notice-list">
            {skipped.map((i) => (
              <li key={i.char}>
                {i.name || hex(i.char)}: {describeItem(api.t, i)}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="notice-actions">
        <Button onClick={dismiss}>{api.t("notice.dismiss")}</Button>
      </div>
    </div>
  );
}

const manifest: ModuleManifest = {
  id: "composites",
  name: "module.composites",
  modes: ["designer", "beginner"],
  activate(api) {
    api.events.on("project:opened", () => {
      const s = stateFor(api);
      s.open = false;
      s.result = null;
      s.signal.notify();
    });
  },
  contributes: {
    commands: [
      {
        id: "composites.add",
        title: "command.addComposites",
        enabled: hasProject,
        run: (api) => {
          const s = stateFor(api);
          s.open = true;
          s.signal.notify();
        },
      },
      {
        id: "composites.fill",
        title: "command.rebuildComposites",
        enabled: hasProject,
        palette: false,
        run: (api, args) => {
          const chars = args && typeof args === "object" && Array.isArray((args as { chars?: unknown }).chars) ? (args as { chars: unknown[] }).chars.filter((c): c is number => typeof c === "number" && isComposed(c)) : [];
          const plan = planComposites(api, chars, "rebuild");
          const ready = plan.items.filter((i) => i.status === "update").length;
          if (ready > 0) api.transact({ key: "edit.buildComposites", vars: { count: ready } }, (tx) => applyPlan(api, plan, tx));
        },
      },
      {
        id: "composites.rebuild",
        title: "command.rebuildComposites",
        enabled: (api) => hasProject(api) && selectedChars(api).length > 0,
        run: (api) => run(api, planComposites(api, selectedChars(api), "rebuild")),
      },
    ],
    notices: [{ id: "composites.result", component: ResultNotice, order: 3 }],
    overlays: [{ id: "composites.dialog", component: Overlay }],
  },
};

export default manifest;
