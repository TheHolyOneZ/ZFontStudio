import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { bestMatch, glyphChar, matchesGlyph, type ProjectRecord, type SlotProps, type SourceRecord } from "../../core/api.ts";
import { Select } from "../../ui/Select.tsx";

const ROW = 28;

export function GlyphList({ api }: SlotProps) {
  const project = useSyncExternalStore(api.document.subscribe, () => api.document.get<ProjectRecord>(api.keys.project()));
  const structure = useSyncExternalStore(api.document.subscribe, api.document.structure);
  const current = useSyncExternalStore(api.glyph.subscribe, api.glyph.get);
  const [query, setQuery] = useState("");
  const [scroll, setScroll] = useState(0);
  const [height, setHeight] = useState(400);
  const listRef = useRef<HTMLDivElement>(null);

  const sources = project?.sources ?? [];
  const chosen = useSyncExternalStore(api.master.subscribe, api.master.get);
  const source = current?.source ?? (chosen && sources.includes(chosen) ? chosen : sources[0]) ?? null;
  const layer = source ? api.glyphs.defaultLayer(source) : null;
  const rows = useMemo(() => (source && layer ? api.glyphs.ordered(source, layer) : []), [api, source, layer, structure]);
  const visible = useMemo(() => rows.filter((r) => matchesGlyph(r, query)), [rows, query]);
  const activeIndex = current ? visible.findIndex((r) => r.name === current.glyph) : -1;

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = listRef.current;
    if (!el || activeIndex < 0) return;
    const top = activeIndex * ROW;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + ROW > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW - el.clientHeight;
  }, [activeIndex]);

  const open = (name: string) => {
    if (source && layer) api.glyph.set({ source, layer, glyph: name });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (visible.length === 0) return;
    let next = activeIndex;
    if (e.key === "ArrowDown") next = Math.min(visible.length - 1, activeIndex + 1);
    else if (e.key === "ArrowUp") next = Math.max(0, activeIndex < 0 ? 0 : activeIndex - 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = visible.length - 1;
    else if (e.key === "PageDown") next = Math.min(visible.length - 1, activeIndex + Math.floor(height / ROW));
    else if (e.key === "PageUp") next = Math.max(0, activeIndex - Math.floor(height / ROW));
    else if (e.key === "Enter" && activeIndex < 0) next = 0;
    else return;
    e.preventDefault();
    open(visible[next].name);
  };

  const first = Math.max(0, Math.floor(scroll / ROW) - 4);
  const last = Math.min(visible.length, Math.ceil((scroll + height) / ROW) + 4);
  const sourceName = (sid: string) => api.document.get<SourceRecord>(api.keys.source(sid))?.name ?? sid;

  return (
    <div className="glyph-list">
      {sources.length > 1 && (
        <Select className="glyph-list-source" aria-label={api.t("glyphs.source")} value={source ?? ""} options={sources.map((sid) => ({ value: sid, label: sourceName(sid) }))} onChange={(v) => api.master.set(v)} />
      )}
      <input
        className="glyph-list-search"
        type="search"
        value={query}
        placeholder={api.t("glyphs.search")}
        aria-label={api.t("glyphs.search")}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && query.trim()) {
            const hit = bestMatch(visible, query);
            if (hit) {
              e.preventDefault();
              open(hit.name);
            }
          } else if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter") onKeyDown(e);
        }}
      />
      <div
        ref={listRef}
        className="glyph-list-rows"
        role="listbox"
        tabIndex={0}
        aria-label={api.t("glyphs.list")}
        aria-activedescendant={activeIndex >= 0 ? `glyph-row-${activeIndex}` : undefined}
        onScroll={(e) => setScroll(e.currentTarget.scrollTop)}
        onKeyDown={onKeyDown}
      >
        {visible.length === 0 ? (
          <p className="glyph-list-empty">{rows.length === 0 ? api.t("glyphs.empty") : api.t("glyphs.noMatch")}</p>
        ) : (
          <div style={{ height: visible.length * ROW, position: "relative" }}>
            {visible.slice(first, last).map((row, i) => {
              const index = first + i;
              return (
                <div
                  key={row.name}
                  id={`glyph-row-${index}`}
                  role="option"
                  aria-selected={index === activeIndex}
                  className="glyph-row"
                  style={{ top: index * ROW, height: ROW }}
                  onPointerDown={() => open(row.name)}
                >
                  <span className="glyph-row-char" aria-hidden="true">
                    {glyphChar(row.unicode)}
                  </span>
                  <span className="glyph-row-name">{row.name}</span>
                  {row.unicode !== null && <span className="glyph-row-code">{row.unicode.toString(16).toUpperCase().padStart(4, "0")}</span>}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
