import { useMemo, useSyncExternalStore } from "react";
import { X } from "lucide-react";
import type { SlotProps } from "../../core/api.ts";
import { useObservable, useRevision, useSetting } from "../../ui/hooks.ts";
import { parseSaved, PROOF_TEXTS, spacingTexts, withSaved } from "./samples.ts";
import { setText, textState } from "./TextView.tsx";

export function Samples({ api }: SlotProps) {
  const state = textState(api);
  useSyncExternalStore(state.signal.subscribe, state.signal.version);
  const revision = useRevision(api);
  useObservable(api.master);
  const current = useObservable(api.glyph);
  const raw = useSetting<string>(api, "textview.samples");
  const saved = useMemo(() => parseSaved(raw), [raw]);
  const project = api.project.current();
  const chosen = api.master.get();
  const source = project ? (chosen && project.sources.includes(chosen) ? chosen : project.sources[0]) : null;
  const layer = source ? api.glyphs.defaultLayer(source) : null;
  const chars = useMemo(() => {
    const set = new Set<number>();
    if (source && layer) for (const r of api.glyphs.ordered(source, layer)) if (r.unicode !== null) set.add(r.unicode);
    return set;
  }, [api, source, layer, revision]);
  if (!source || !layer) return null;
  const record = current ? api.glyphs.lookup(source, layer)(current.glyph) : undefined;
  const spacing = record ? spacingTexts({ name: record.name, unicode: record.unicodes[0] ?? null }, (c) => chars.has(c.codePointAt(0)!)) : [];
  const text = state.text ?? "";
  const use = (t: string) => setText(api, t, 0, true);
  const store = (list: readonly string[]) => api.settings.set("textview.samples", JSON.stringify(list));
  const row = (t: string, key: string) => (
    <li key={key}>
      <button type="button" className={`tv-sample${t === text ? " is-current" : ""}`} title={t} onClick={() => use(t)}>
        {t}
      </button>
    </li>
  );
  return (
    <div className="tv-samples">
      {record && spacing.length > 0 && (
        <section className="tv-samples-group" aria-label={api.t("samples.spacing", { name: record.name })}>
          <h3 className="tv-samples-title">{api.t("samples.spacing", { name: record.name })}</h3>
          <ul className="tv-samples-list">{spacing.map((t, i) => row(t, `s${i}`))}</ul>
        </section>
      )}
      <section className="tv-samples-group" aria-label={api.t("samples.proof")}>
        <h3 className="tv-samples-title">{api.t("samples.proof")}</h3>
        <ul className="tv-samples-list">{PROOF_TEXTS.map((t, i) => row(t, `p${i}`))}</ul>
      </section>
      <section className="tv-samples-group" aria-label={api.t("samples.yours")}>
        <h3 className="tv-samples-title">{api.t("samples.yours")}</h3>
        {saved.length === 0 && <p className="tv-samples-empty">{api.t("samples.none")}</p>}
        <ul className="tv-samples-list">
          {saved.map((t) => (
            <li key={t} className="tv-sample-saved">
              <button type="button" className={`tv-sample${t === text ? " is-current" : ""}`} title={t} onClick={() => use(t)}>
                {t}
              </button>
              <button type="button" className="tv-sample-remove" aria-label={api.t("samples.remove", { text: t })} onClick={() => store(saved.filter((s) => s !== t))}>
                <X size={12} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="tv-samples-save" disabled={!text.trim() || saved.includes(text.trim())} onClick={() => store(withSaved(saved, text))}>
          {api.t("samples.save")}
        </button>
      </section>
    </div>
  );
}
