import { useSyncExternalStore } from "react";
import type { SlotProps } from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { svgState } from "./place.ts";

export function SvgNotice({ api }: SlotProps) {
  const state = svgState(api);
  useSyncExternalStore(state.signal.subscribe, state.signal.version);
  const outcome = state.outcome;
  if (!outcome) return null;
  const dismiss = () => {
    state.outcome = null;
    state.signal.notify();
  };
  const notes: string[] = [];
  let main: string;
  let warn = false;
  if (outcome.kind === "failed") {
    main = outcome.message;
    warn = true;
  } else {
    const { result } = outcome;
    main = result.contours.length > 0 ? api.t("svg.added", { count: result.contours.length, glyph: outcome.glyph }) : api.t("svg.nothing");
    warn = result.contours.length === 0;
    if (result.strokes > 0) notes.push(api.t("svg.strokes", { count: result.strokes }));
    if (result.skipped > 0) notes.push(api.t("svg.text", { count: result.skipped }));
  }
  return (
    <div className={`notice${warn ? " notice-warning" : ""}`} role="status">
      <div className="notice-text">
        <p>{main}</p>
        {notes.length > 0 && (
          <ul className="notice-list">
            {notes.map((n) => (
              <li key={n}>{n}</li>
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
