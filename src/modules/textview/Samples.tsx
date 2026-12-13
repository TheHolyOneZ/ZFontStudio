import { useMemo, useSyncExternalStore } from "react";
import { ChevronDown, ChevronRight, X } from "lucide-react";
import type { SlotProps } from "../../core/api.ts";
import { useObservable, useRevision, useSetting } from "../../ui/hooks.ts";
import { parseLocal, parseSaved, proofTexts, spacingTexts, withSaved } from "./samples.ts";
import { setText, textState } from "./TextView.tsx";

type SectionKey = "spacing" | "proof" | "yours";

function parseSections(raw: string): Record<SectionKey, boolean> {
  const out: Record<SectionKey, boolean> = { spacing: true, proof: true, yours: true };
  try {
    const value: unknown = JSON.parse(raw);
    if (value !== null && typeof value === "object") {
      for (const k of Object.keys(out) as SectionKey[]) {
        const v = (value as Record<string, unknown>)[k];
        if (typeof v === "boolean") out[k] = v;
      }
    }
  } catch {
    // A damaged store just means every section shows.
  }
  return out;
}

export function Samples({ api }: SlotProps) {
  const state = textState(api);
  useSyncExternalStore(state.signal.subscribe, state.signal.version);
  const revision = useRevision(api);
  useObservable(api.master);
  const current = useObservable(api.glyph);
  const raw = useSetting<string>(api, "textview.samples");
  const globalSaved = useMemo(() => parseSaved(raw), [raw]);
  const rawLocal = useSetting<string>(api, "textview.samples-local");
  const localMap = useMemo(() => parseLocal(rawLocal), [rawLocal]);
  const scope = useSetting<string>(api, "textview.samples-scope") === "local" ? "local" : "global";
  const rawSections = useSetting<string>(api, "textview.sections");
  const sections = useMemo(() => parseSections(rawSections), [rawSections]);
  const project = api.project.current();
  const chosen = api.master.get();
  const source = project ? (chosen && project.sources.includes(chosen) ? chosen : project.sources[0]) : null;
  const layer = source ? api.glyphs.defaultLayer(source) : null;
  const chars = useMemo(() => {
    const set = new Set<number>();
    if (source && layer) for (const r of api.glyphs.ordered(source, layer)) if (r.unicode !== null) set.add(r.unicode);
    return set;
  }, [api, source, layer, revision]);
  const proofs = useMemo(() => proofTexts(chars), [chars]);
  const path = project?.path ?? "";
  const local = useMemo(() => (path ? localMap[path] ?? [] : []), [localMap, path]);
  const saved = scope === "local" ? local : globalSaved;
  if (!source || !layer) return null;
  const record = current ? api.glyphs.lookup(source, layer)(current.glyph) : undefined;
  const spacing = record ? spacingTexts({ name: record.name, unicode: record.unicodes[0] ?? null }, (c) => chars.has(c.codePointAt(0)!)) : [];
  const text = state.text ?? "";
  const use = (t: string) => setText(api, t, 0, true);
  const store = (list: readonly string[]) => {
    if (scope === "global") api.settings.set("textview.samples", JSON.stringify(list));
    else if (path) api.settings.set("textview.samples-local", JSON.stringify({ ...localMap, [path]: list }));
  };
  const toggleSection = (k: SectionKey) => api.settings.set("textview.sections", JSON.stringify({ ...sections, [k]: !sections[k] }));
  const head = (k: SectionKey, label: string) => (
    <button type="button" className="tv-samples-toggle" aria-expanded={sections[k]} onClick={() => toggleSection(k)}>
      {sections[k] ? <ChevronDown size={11} aria-hidden="true" /> : <ChevronRight size={11} aria-hidden="true" />}
      <span>{label}</span>
    </button>
  );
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
          {head("spacing", api.t("samples.spacing", { name: record.name }))}
          {sections.spacing && <ul className="tv-samples-list">{spacing.map((t, i) => row(t, `s${i}`))}</ul>}
        </section>
      )}
      <section className="tv-samples-group" aria-label={api.t("samples.proof")}>
        {head("proof", api.t("samples.proof"))}
        {sections.proof && <ul className="tv-samples-list">{proofs.map((t, i) => row(t, `p${i}`))}</ul>}
      </section>
      <section className="tv-samples-group" aria-label={api.t("samples.yours")}>
        <div className="tv-samples-head">
          {head("yours", api.t("samples.yours"))}
          <div className="tv-scope" role="group" aria-label={api.t("samples.yours")}>
            <button type="button" className={`tv-scope-btn${scope === "global" ? " is-on" : ""}`} aria-pressed={scope === "global"} onClick={() => api.settings.set("textview.samples-scope", "global")}>
              {api.t("samples.global")}
            </button>
            <button type="button" className={`tv-scope-btn${scope === "local" ? " is-on" : ""}`} aria-pressed={scope === "local"} onClick={() => api.settings.set("textview.samples-scope", "local")}>
              {api.t("samples.local")}
            </button>
          </div>
        </div>
        {sections.yours && (
          <>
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
          </>
        )}
      </section>
    </div>
  );
}
