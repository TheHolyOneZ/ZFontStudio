import { useSyncExternalStore, type ReactNode } from "react";
import type { FitMode, SlotProps } from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { NumberField } from "../../ui/Field.tsx";
import { addOutlines, closeTrace, currentSession, traceState, updateSettings } from "./state.ts";
import "./trace.css";
import { Select } from "../../ui/Select.tsx";

const GLYPH_VIEW = "glyphs.editor";
const FITS: readonly FitMode[] = ["image", "cap", "xheight"];

function Slider({ label, value, min, max, step, shown, onChange }: { label: string; value: number; min: number; max: number; step: number; shown: ReactNode; onChange: (v: number) => void }) {
  return (
    <label className="tr-slider">
      <span className="tr-label">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="tr-value">{shown}</span>
    </label>
  );
}

export function TraceBar({ api }: SlotProps) {
  const state = traceState(api);
  useSyncExternalStore(state.signal.subscribe, state.signal.version);
  useSyncExternalStore(api.glyph.subscribe, api.glyph.get);
  useSyncExternalStore(api.view.subscribe, api.view.get);
  if (api.view.get() !== GLYPH_VIEW) return null;
  const session = currentSession(api);
  if (!session) {
    if (!state.failure) return null;
    return (
      <div className="notice notice-warning" role="alert">
        <div className="notice-text">
          <p>{state.failure}</p>
        </div>
        <div className="notice-actions">
          <Button
            onClick={() => {
              state.failure = null;
              state.signal.notify();
            }}
          >
            {api.t("notice.dismiss")}
          </Button>
        </div>
      </div>
    );
  }
  const s = session.settings;
  const set = (patch: Parameters<typeof updateSettings>[2]) => updateSettings(api, session, patch);
  const points = session.preview.reduce((n, c) => n + c.points.filter((p) => p.type !== "offcurve").length, 0);
  let status: string;
  if (session.failure) status = session.failure;
  else if (session.busy && !session.result) status = api.t("trace.working");
  else if (session.added !== null) status = api.t("trace.added", { count: session.added });
  else if (session.preview.length === 0) status = api.t("trace.empty");
  else status = api.t("trace.summary", { count: session.preview.length, points });
  return (
    <section className="notice tr-bar" aria-label={api.t("trace.title")}>
      <div className="tr-controls">
        <Slider label={api.t("trace.threshold")} value={s.threshold} min={1} max={255} step={1} shown={s.threshold} onChange={(v) => set({ threshold: v })} />
        <Slider label={api.t("trace.smoothing")} value={s.smoothing} min={0} max={1} step={0.05} shown={`${Math.round(s.smoothing * 100)} %`} onChange={(v) => set({ smoothing: v })} />
        <Slider label={api.t("trace.specks")} value={s.speckle} min={0} max={400} step={1} shown={`${s.speckle} px`} onChange={(v) => set({ speckle: v })} />
        <label className="tr-select">
          <span className="tr-label">{api.t("trace.fit")}</span>
          <Select className="tr-field" value={s.fit} options={FITS.map((f) => ({ value: f, label: api.t(`trace.fit.${f}`) }))} onChange={(v) => set({ fit: v as FitMode, dx: 0, dy: 0 })} />
        </label>
        <div className="tr-numbers">
          <NumberField label={api.t("trace.size")} value={s.size} onCommit={(v) => set({ size: Math.max(1, v) })} />
          <NumberField label="X" value={s.dx} onCommit={(v) => set({ dx: v })} />
          <NumberField label="Y" value={s.dy} onCommit={(v) => set({ dy: v })} />
        </div>
        <label className="tr-check">
          <input type="checkbox" checked={s.invert} onChange={(e) => set({ invert: e.target.checked })} />
          {api.t("trace.invert")}
        </label>
        <label className="tr-check">
          <input type="checkbox" checked={s.showImage} onChange={(e) => set({ showImage: e.target.checked })} />
          {api.t("trace.showImage")}
        </label>
      </div>
      <div className="tr-footer">
        <p className={`tr-status${session.failure ? " tr-status-warn" : ""}`} aria-live="polite">
          {status}
        </p>
        <div className="notice-actions">
          <Button tone="primary" disabled={session.preview.length === 0 || session.added !== null} onClick={() => addOutlines(api, session)}>
            {api.t("trace.add")}
          </Button>
          <Button onClick={() => closeTrace(api, session.key)}>{api.t("trace.close")}</Button>
        </div>
      </div>
    </section>
  );
}
