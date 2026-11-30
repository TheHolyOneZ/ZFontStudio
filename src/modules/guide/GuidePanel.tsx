import { Check } from "lucide-react";
import { useSyncExternalStore } from "react";
import type { SlotProps } from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { useRevision, useSetting } from "../../ui/hooks.ts";
import { PATH_IDS, PATHS } from "./paths.ts";
import { choosePath, currentPath, guideState, isManualDone, PATH_SETTING, toggleManual, wasExported } from "./state.ts";

export function GuidePanel({ api }: SlotProps) {
  useRevision(api);
  useSetting<string>(api, PATH_SETTING);
  const state = guideState(api);
  useSyncExternalStore(state.signal.subscribe, state.signal.version);
  const path = currentPath(api);
  if (!path) {
    return (
      <div className="gd-panel">
        <p className="gd-hint">{api.t("guide.pickPath")}</p>
        <ul className="gd-choices">
          {PATH_IDS.map((id) => (
            <li key={id}>
              <button type="button" className="gd-choice" onClick={() => choosePath(api, id)}>
                {api.t(`guide.path.${id}`)}
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  const ctx = { exported: wasExported(api) };
  const steps = PATHS[path];
  const done = steps.map((s) => (s.done ? s.done(api, ctx) : isManualDone(api, s.id)));
  const current = done.findIndex((d) => !d);
  const count = done.filter(Boolean).length;
  return (
    <div className="gd-panel">
      <div className="gd-panel-head">
        <strong>{api.t(`guide.path.${path}`)}</strong>
        <span className="gd-progress">{api.t("guide.progress", { done: count, total: steps.length })}</span>
      </div>
      <ol className="gd-steps">
        {steps.map((s, i) => {
          const isCurrent = i === current;
          return (
            <li key={s.id} className="gd-step" data-done={done[i] || undefined} data-current={isCurrent || undefined}>
              <span className="gd-mark" aria-hidden="true">
                {done[i] ? <Check size={12} /> : i + 1}
              </span>
              <div className="gd-step-text">
                <span className="gd-step-title">{api.t(s.title)}</span>
                {isCurrent && <p className="gd-step-body">{api.t(s.body)}</p>}
                {isCurrent && (
                  <div className="gd-step-actions">
                    {s.action && (
                      <Button tone="primary" disabled={!api.commands.isEnabled(s.action.command)} onClick={() => void api.commands.execute(s.action!.command, s.action!.args)}>
                        {api.t(s.action.label)}
                      </Button>
                    )}
                    {!s.done && <Button onClick={() => toggleManual(api, s.id)}>{api.t("guide.markDone")}</Button>}
                  </div>
                )}
                {!isCurrent && done[i] && !s.done && (
                  <button type="button" className="gd-link gd-undo" onClick={() => toggleManual(api, s.id)}>
                    {api.t("guide.markUndone")}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {current === -1 && <p className="gd-finished">{api.t("guide.finished")}</p>}
      <button type="button" className="gd-link" onClick={() => choosePath(api, null)}>
        {api.t("guide.otherPath")}
      </button>
    </div>
  );
}
