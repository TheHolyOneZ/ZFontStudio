import { useMemo, useState, useSyncExternalStore } from "react";
import { Plus } from "lucide-react";
import { coverageOf, type GlyphRecord, type SlotProps } from "../../core/api.ts";
import { useObservable, useSetting, useStructure } from "../../ui/hooks.ts";
import type { Filter } from "./filters.ts";
import { displayName } from "./names.ts";
import { currentMaster, stateFor } from "./session.ts";

const COMMON = ["en", "es", "fr", "de", "pt", "it", "pl", "nl", "tr", "cs", "hu", "ro", "sv", "vi", "ru", "uk", "el"];

export function LanguagePanel({ api }: SlotProps) {
  const state = stateFor(api);
  useSyncExternalStore(state.subscribe, state.version);
  const structure = useStructure(api);
  useObservable(api.master);
  const locale = useSetting<string>(api, "core.locale");
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const master = currentMaster(api);
  const source = master?.source ?? null;
  const layer = master?.layer ?? null;
  const report = useMemo(() => {
    const encoded = new Set<number>();
    if (source && layer) for (const row of api.glyphs.ordered(source, layer)) for (const u of api.document.get<GlyphRecord>(api.keys.glyph(source, layer, row.name))?.unicodes ?? []) encoded.add(u);
    return coverageOf(encoded)
      .map((c) => ({ ...c, name: displayName(api, "language", c.code) }))
      .sort((a, b) => a.missing.length - b.missing.length || a.name.localeCompare(b.name));
  }, [api, source, layer, structure, locale]);
  const q = query.trim().toLocaleLowerCase();
  const complete = report.filter((r) => r.missing.length === 0).length;
  const listed = q ? report.filter((r) => r.name.toLocaleLowerCase().includes(q) || r.code === q) : all ? report : report.filter((r) => COMMON.includes(r.code) || state.filter === `lang:${r.code}`);
  const pick = (id: Filter) => {
    state.filter = state.filter === id ? "all" : id;
    state.notify();
  };
  return (
    <div className="lg">
      <p className="lg-sum">{api.t("languages.complete", { count: complete, total: report.length })}</p>
      <input className="zs-field-input lg-search" type="search" value={query} placeholder={api.t("languages.search")} aria-label={api.t("languages.search")} onChange={(e) => setQuery(e.target.value)} />
      <ul className="lg-list">
        {listed.map((r) => {
          const id = `lang:${r.code}` as Filter;
          const addLabel = api.t("languages.add", { count: r.missing.length, name: r.name });
          return (
            <li key={r.code} className="lg-row" data-complete={r.missing.length === 0 || undefined}>
              <button type="button" className="fv-filter" aria-pressed={state.filter === id} onClick={() => pick(id)}>
                <span className="fv-filter-label">{r.name}</span>
                <span className="fv-filter-count">{r.missing.length === 0 ? api.t("languages.full") : `${r.total - r.missing.length}/${r.total}`}</span>
              </button>
              {r.missing.length > 0 && (
                <button type="button" className="lg-add" aria-label={addLabel} title={addLabel} onClick={() => void api.commands.execute("glyphset.add", { text: r.missing.map((c) => String.fromCodePoint(c)).join(" ") })}>
                  <Plus size={12} />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {listed.length === 0 && <p className="lg-sum">{api.t("languages.none")}</p>}
      {!q && (
        <button type="button" className="fv-saved-add" onClick={() => setAll(!all)}>
          {all ? api.t("languages.common") : api.t("languages.all", { count: report.length })}
        </button>
      )}
    </div>
  );
}
