import { useMemo, useSyncExternalStore } from "react";
import { isNote, SCRIPTS, type SlotProps } from "../../core/api.ts";
import { cssColor, parseMarkColor } from "../../ui/glyphPath.ts";
import { distinctLabels, hexColor, markColorId, nearestMarkColor } from "../../ui/markColors.ts";
import { useObservable, useRevision, useStructure, useUnsaved } from "../../ui/hooks.ts";
import { CATEGORY_FILTERS, colorsIn, passes, type Filter, type FilterContext } from "./filters.ts";
import { displayName } from "./names.ts";
import { currentMaster, stateFor } from "./session.ts";
import { smartFilters } from "./smart.ts";
import { editSmartFilter, SmartFilterActions } from "./SmartFilters.tsx";
import { Plus } from "lucide-react";

export function FilterPanel({ api }: SlotProps) {
  const state = stateFor(api);
  useSyncExternalStore(state.subscribe, state.version);
  const structure = useStructure(api);
  const revision = useRevision(api);
  useUnsaved(api);
  useObservable(api.master);
  const master = currentMaster(api);
  const source = master?.source ?? null;
  const layer = master?.layer ?? null;
  const rows = useMemo(() => (source && layer ? api.glyphs.ordered(source, layer) : []), [api, source, layer, structure]);
  const lookup = useMemo(() => (source && layer ? api.glyphs.lookup(source, layer) : () => undefined), [api, source, layer]);
  const unicodes = useMemo(() => new Map(rows.map((r) => [r.name, r.unicode] as const)), [rows]);
  const colors = useMemo(() => colorsIn(rows, lookup), [rows, lookup, revision]);
  if (!source || !layer) return null;

  const unsavedKeys = new Set(api.project.unsaved.keys());
  const saved = smartFilters(api);
  const ctx: FilterContext = {
    glyph: lookup,
    unicodeOf: (n) => unicodes.get(n) ?? null,
    unsaved: (n) => unsavedKeys.has(api.keys.glyph(source, layer, n)),
    interpolates: (n) => api.interpolation.problems(n).every(isNote),
    smart: (name) => saved.find((f) => f.name === name),
  };
  const count = (f: Filter) => rows.filter((r) => passes(f, r, ctx)).length;
  const colorEntries = colors.map((c) => {
    const rgba = parseMarkColor(c);
    const named = markColorId(c) ?? (rgba ? nearestMarkColor(rgba) : null);
    return { id: `color:${c}` as Filter, label: named ? api.t(`color.${named}`) : api.t("filter.color"), detail: rgba ? hexColor(rgba) : c, swatch: rgba ? cssColor(rgba, 1) : undefined };
  });
  const colorLabels = distinctLabels(colorEntries);
  const entries: { id: Filter; label: string; swatch?: string }[] = [
    { id: "all", label: api.t("filter.all") },
    ...CATEGORY_FILTERS.map((c) => ({ id: c as Filter, label: api.t(`filter.${c}`) })),
    { id: "unencoded", label: api.t("filter.unencoded") },
    { id: "unsaved", label: api.t("filter.unsaved") },
    { id: "interpolation", label: api.t("filter.interpolation") },
    ...colorEntries.map((e, i) => ({ id: e.id, label: colorLabels[i], swatch: e.swatch })),
  ];
  const scripts = SCRIPTS.map((s) => ({ id: `script:${s}` as Filter, label: displayName(api, "script", s) })).filter((e) => count(e.id) > 0);
  if (scripts.length > 1) entries.splice(1 + CATEGORY_FILTERS.length, 0, ...scripts);
  if (state.filter.startsWith("lang:")) entries.push({ id: state.filter, label: displayName(api, "language", state.filter.slice(5)) });
  const shown = entries.map((e) => ({ ...e, n: count(e.id) })).filter((e) => e.n > 0 || e.id === "all" || e.id === state.filter);

  const pick = (id: Filter) => {
    state.filter = id;
    state.notify();
  };
  const query = state.query.trim();
  return (
    <nav className="fv-filters" aria-label={api.t("panel.filters")}>
      {shown.map((e) => (
        <button
          key={e.id}
          type="button"
          className="fv-filter"
          aria-pressed={state.filter === e.id}
          onClick={() => pick(e.id)}
        >
          {e.swatch && <span className="fv-swatch" style={{ background: e.swatch }} aria-hidden="true" />}
          <span className="fv-filter-label">{e.label}</span>
          <span className="fv-filter-count">{e.n}</span>
        </button>
      ))}
      <div className="fv-saved">
        <h3 className="fv-saved-title">{api.t("smart.title")}</h3>
        {saved.map((f) => {
          const id = `smart:${f.name}` as Filter;
          return (
            <div key={f.name} className="fv-saved-row">
              <button type="button" className="fv-filter" aria-pressed={state.filter === id} onClick={() => pick(id)}>
                <span className="fv-filter-label">{f.name}</span>
                <span className="fv-filter-count">{count(id)}</span>
              </button>
              <SmartFilterActions api={api} filter={f} />
            </div>
          );
        })}
        {query && (
          <button type="button" className="fv-saved-add" onClick={() => editSmartFilter(api, null, { field: "name", op: "contains", value: query })}>
            {api.t("smart.saveSearch", { query })}
          </button>
        )}
        <button type="button" className="fv-saved-add" onClick={() => editSmartFilter(api, null)}>
          <Plus size={12} /> {api.t("smart.new")}
        </button>
      </div>
    </nav>
  );
}
