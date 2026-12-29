import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Copy, CopyPlus, LayoutGrid, List, Pencil, Plus, Trash2 } from "lucide-react";
import { bestMatch, isNote, matchesGlyph, type GlyphRecord, type ProjectRecord, type SlotProps, type SourceRecord } from "../../core/api.ts";
import { useObservable, useRecord, useRevision, useSetting, useStructure, useUnsaved } from "../../ui/hooks.ts";
import { gridMove, passes, rangeSelect, rowCategory, rowScript, type FilterContext } from "./filters.ts";
import { GlyphCell } from "./GlyphCell.tsx";
import { GlyphRowLine, ListHead } from "./GlyphRow.tsx";
import { displayName } from "./names.ts";
import { currentMaster, stateFor } from "./session.ts";
import { smartFilters } from "./smart.ts";
import { Select } from "../../ui/Select.tsx";

const LABEL = 20;
const GAP = 1;
const LIST_ROW = 34;

export function FontGrid({ api }: SlotProps) {
  const state = stateFor(api);
  useSyncExternalStore(state.subscribe, state.version);
  const structure = useStructure(api);
  const revision = useRevision(api);
  useUnsaved(api);
  useObservable(api.master);
  const project = useRecord<ProjectRecord>(api, api.keys.project());
  const focus = useObservable(api.glyph);
  const selection = useObservable(api.glyphSelection);
  const cellSize = useSetting<number>(api, "fontview.cell-size");
  const look = `${useSetting<string>(api, "core.theme")}${useSetting<string>(api, "core.appearance")}`;
  const [width, setWidth] = useState(800);
  const [height, setHeight] = useState(600);
  const [scroll, setScroll] = useState(0);
  const asList = useSetting<boolean>(api, "fontview.list");
  const gridRef = useRef<HTMLDivElement>(null);
  const master = currentMaster(api);
  const source = master?.source ?? null;
  const layer = master?.layer ?? null;

  const rows = useMemo(() => (source && layer ? api.glyphs.ordered(source, layer) : []), [api, source, layer, structure]);
  const unsavedKeys = new Set(api.project.unsaved.keys());
  const lookup = useMemo(() => (source && layer ? api.glyphs.lookup(source, layer) : () => undefined), [api, source, layer]);
  const unicodes = useMemo(() => new Map(rows.map((r) => [r.name, r.unicode] as const)), [rows]);
  const saved = smartFilters(api);
  const ctx: FilterContext = {
    glyph: lookup,
    unicodeOf: (n) => unicodes.get(n) ?? null,
    unsaved: (n) => !!source && !!layer && unsavedKeys.has(api.keys.glyph(source, layer, n)),
    interpolates: (n) => api.interpolation.problems(n).every(isNote),
    smart: (name) => saved.find((f) => f.name === name),
  };
  const visible = rows.filter((r) => matchesGlyph(r, state.query) && passes(state.filter, r, ctx));
  const names = visible.map((r) => r.name);
  const selected = new Set(selection);
  const focusName = focus && focus.source === source ? focus.glyph : null;
  const focusIndex = focusName ? names.indexOf(focusName) : -1;

  const columns = asList ? 1 : Math.max(1, Math.floor((width + GAP) / (cellSize + GAP)));
  const cell = Math.floor((width - GAP * (columns - 1)) / columns);
  const rowHeight = asList ? LIST_ROW : cell + LABEL + GAP;
  const totalRows = Math.ceil(visible.length / columns);
  const firstRow = Math.max(0, Math.floor(scroll / rowHeight) - 2);
  const lastRow = Math.min(totalRows, Math.ceil((scroll + height) / rowHeight) + 2);
  const metrics = source ? api.glyphs.metrics(source) : null;

  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const active = document.activeElement;
    if (!active || active === document.body) el.focus({ preventScroll: true });
    const ro = new ResizeObserver(() => {
      setWidth(el.clientWidth);
      setHeight(el.clientHeight);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = gridRef.current;
    if (!el || focusIndex < 0) return;
    const top = Math.floor(focusIndex / columns) * rowHeight;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + rowHeight > el.scrollTop + el.clientHeight) el.scrollTop = top + rowHeight - el.clientHeight;
  }, [focusIndex, columns, rowHeight]);

  if (!project || !source || !layer || !metrics) return null;

  const focusGlyph = (name: string) => api.glyph.set({ source, layer, glyph: name });
  const open = (name: string) => {
    api.glyphSelection.set([name]);
    state.anchor = name;
    focusGlyph(name);
    void api.commands.execute("glyphs.edit");
  };
  const mod = (e: { ctrlKey: boolean; metaKey: boolean }) => (api.platform === "mac" ? e.metaKey : e.ctrlKey);

  const pick = (name: string, e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => {
    if (e.shiftKey) {
      api.glyphSelection.set(rangeSelect(names, state.anchor, name));
    } else if (mod(e)) {
      state.anchor = name;
      api.glyphSelection.set(selected.has(name) ? selection.filter((n) => n !== name) : [...selection, name]);
    } else {
      state.anchor = name;
      api.glyphSelection.set([name]);
    }
    focusGlyph(name);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && focusName) {
      e.preventDefault();
      open(focusName);
      return;
    }
    if ((e.key === "Delete" || e.key === "Backspace") && !e.ctrlKey && !e.metaKey && !e.altKey && selection.length > 0) {
      e.preventDefault();
      void api.commands.execute("glyphset.delete");
      return;
    }
    if (e.key === "Escape" && selection.length > 0) {
      e.preventDefault();
      api.glyphSelection.set([]);
      return;
    }
    if (mod(e) && e.key.toLowerCase() === "a" && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      api.glyphSelection.set(names);
      return;
    }
    const chars = [...e.key];
    if (chars.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const code = e.key.codePointAt(0)!;
      const hit = visible.find((r) => r.unicode === code);
      if (hit) {
        e.preventDefault();
        state.anchor = hit.name;
        api.glyphSelection.set([hit.name]);
        focusGlyph(hit.name);
      }
      return;
    }
    const next = gridMove(focusIndex, names.length, columns, e.key, Math.max(1, Math.floor(height / rowHeight)));
    if (next === null) return;
    e.preventDefault();
    const name = names[next];
    if (e.shiftKey) {
      if (!state.anchor) state.anchor = focusName ?? name;
      api.glyphSelection.set(rangeSelect(names, state.anchor, name));
    } else {
      state.anchor = name;
      api.glyphSelection.set([name]);
    }
    focusGlyph(name);
  };

  const sources = project.sources;
  const sourceName = (sid: string) => api.document.get<SourceRecord>(api.keys.source(sid))?.name ?? sid;
  const cells = [];
  for (let r = firstRow; r < lastRow; r++) {
    for (let c = 0; c < columns; c++) {
      const index = r * columns + c;
      if (index >= visible.length) break;
      const name = names[index];
      if (asList) {
        const record = lookup(name);
        const script = rowScript(visible[index], ctx.unicodeOf);
        cells.push(
          <GlyphRowLine
            key={name}
            glyph={record}
            name={name}
            lookup={lookup}
            metrics={metrics}
            top={r * rowHeight}
            height={LIST_ROW}
            index={index}
            selected={selected.has(name)}
            focused={name === focusName}
            unsaved={!!source && !!layer && unsavedKeys.has(api.keys.glyph(source, layer, name))}
            look={look}
            revision={revision}
            category={api.t(`filter.${rowCategory(visible[index], ctx.unicodeOf)}`)}
            script={script ? displayName(api, "script", script) : ""}
            layers={api.color.layers(source, name)}
          />,
        );
        continue;
      }
      cells.push(
        <GlyphCell
          key={name}
          glyph={lookup(name) as GlyphRecord | undefined}
          name={name}
          lookup={lookup}
          metrics={metrics}
          size={cell}
          label={LABEL}
          left={c * (cell + GAP)}
          top={r * rowHeight}
          index={index}
          selected={selected.has(name)}
          focused={name === focusName}
          unsaved={!!source && !!layer && unsavedKeys.has(api.keys.glyph(source, layer, name))}
          look={look}
          revision={revision}
          layers={api.color.layers(source, name)}
        />,
      );
    }
  }

  return (
    <div className="fv">
      <div className="fv-bar">
        {sources.length > 1 && (
          <Select className="fv-field" aria-label={api.t("glyphs.source")} value={source} options={sources.map((sid) => ({ value: sid, label: sourceName(sid) }))} onChange={(v) => api.master.set(v)} />
        )}
        {api.mode() === "designer" && api.masters.available() && (
          <button type="button" className="fv-tool" aria-label={api.t("command.addMaster")} title={api.t("command.addMaster")} onClick={() => void api.commands.execute("masters.add")}>
            <CopyPlus size={14} />
          </button>
        )}
        <input
          className="fv-field fv-search"
          type="search"
          value={state.query}
          placeholder={api.t("glyphs.search")}
          aria-label={api.t("glyphs.search")}
          onChange={(e) => {
            state.query = e.target.value;
            state.notify();
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || !state.query.trim()) return;
            const hit = bestMatch(visible, state.query);
            if (!hit) return;
            e.preventDefault();
            open(hit.name);
          }}
        />
        <span className="fv-count">
          {visible.length === rows.length ? api.t("fontview.count", { count: rows.length }) : api.t("fontview.countOf", { count: visible.length, total: rows.length })}
        </span>
        <div className="fv-tools">
          {(
            [
              ["glyphset.add", "command.addGlyphs", Plus],
              ["glyphset.rename", "command.renameGlyph", Pencil],
              ["glyphset.duplicate", "command.duplicateGlyph", Copy],
              ["glyphset.delete", "command.deleteGlyphs", Trash2],
            ] as const
          ).map(([id, label, Icon]) => (
            <button key={id} type="button" className="fv-tool" aria-label={api.t(label)} title={api.t(label)} disabled={!api.commands.isEnabled(id)} onClick={() => void api.commands.execute(id)}>
              <Icon size={14} />
            </button>
          ))}
        </div>
        <div className="fv-tools fv-layout" role="radiogroup" aria-label={api.t("fontview.layout")}>
          {([false, true] as const).map((list) => (
            <button
              key={String(list)}
              type="button"
              role="radio"
              className="fv-tool"
              aria-checked={asList === list}
              aria-label={api.t(list ? "fontview.asList" : "fontview.asGrid")}
              title={api.t(list ? "fontview.asList" : "fontview.asGrid")}
              onClick={() => api.settings.set("fontview.list", list)}
            >
              {list ? <List size={14} /> : <LayoutGrid size={14} />}
            </button>
          ))}
        </div>
        <label className="fv-size" data-off={asList || undefined}>
          <span className="fv-size-label">{api.t("fontview.cellSize")}</span>
          <input
            type="range"
            min={40}
            max={200}
            step={4}
            disabled={asList}
            value={cellSize}
            onChange={(e) => api.settings.set("fontview.cell-size", Number(e.target.value))}
          />
        </label>
      </div>
      {asList && visible.length > 0 && <ListHead api={api} />}
      <div
        ref={gridRef}
        className={asList ? "fv-grid fv-list" : "fv-grid"}
        role="listbox"
        aria-multiselectable="true"
        aria-label={api.t("fontview.grid")}
        aria-activedescendant={focusIndex >= 0 ? `fv-cell-${focusIndex}` : undefined}
        tabIndex={0}
        onScroll={(e) => setScroll(e.currentTarget.scrollTop)}
        onKeyDown={onKeyDown}
        onPointerDown={(e) => {
          const target = (e.target as HTMLElement).closest<HTMLElement>(".fv-cell, .fv-line");
          if (!target?.dataset.name || e.button !== 0) return;
          pick(target.dataset.name, e);
        }}
        onDoubleClick={(e) => {
          const target = (e.target as HTMLElement).closest<HTMLElement>(".fv-cell, .fv-line");
          if (target?.dataset.name) open(target.dataset.name);
        }}
      >
        {visible.length === 0 ? (
          <p className="fv-empty">{rows.length === 0 ? api.t("glyphs.empty") : api.t("glyphs.noMatch")}</p>
        ) : (
          <div className="fv-canvas" style={{ height: totalRows * rowHeight }}>
            {cells}
          </div>
        )}
      </div>
    </div>
  );
}
