import { ArrowUp, Plus, SquareArrowOutUpRight, X } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { FOREGROUND, fromHex, toHex, type ColorLayer, type Rgba, type SlotProps, type StudioApi } from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { useRevision } from "../../ui/hooks.ts";
import { addLayerGlyph, removeColor, setLayers, setPalettes } from "./edit.ts";
import "./color.css";
import { Select } from "../../ui/Select.tsx";

const swatch = (c: Rgba | undefined) => (c ? `rgba(${Math.round(c[0] * 255)}, ${Math.round(c[1] * 255)}, ${Math.round(c[2] * 255)}, ${c[3]})` : "transparent");

function source(api: StudioApi): string | null {
  return api.glyph.get()?.source ?? api.master.get() ?? api.project.current()?.sources[0] ?? null;
}

export function ColorPanel({ api }: SlotProps) {
  useRevision(api);
  const ref = useSyncExternalStore(api.glyph.subscribe, api.glyph.get);
  const [paletteIndex, setPaletteIndex] = useState(0);
  const [selected, setSelected] = useState(0);
  const [draftName, setDraftName] = useState<{ index: number; value: string } | null>(null);
  const sid = source(api);
  if (!sid) return null;
  const palettes = api.color.palettes(sid);
  const p = Math.min(paletteIndex, Math.max(0, palettes.length - 1));
  const palette = palettes[p] ?? [];
  const current = palette[Math.min(selected, palette.length - 1)];
  const sel = Math.min(selected, palette.length - 1);
  const colorGlyph = ref ? api.color.glyph(ref.source, ref.glyph) : null;
  const layers: readonly ColorLayer[] = colorGlyph?.kind === "layers" ? colorGlyph.layers : [];
  const used = new Set(layers.map((l) => l.color));
  const editColor = (rgba: Rgba) => setPalettes(api, palettes.map((pal, i) => (i === p ? pal.map((c, j) => (j === sel ? rgba : c)) : pal)), "edit.colorPalette");
  const exists = (name: string) => !!ref && !!api.document.get(api.keys.glyph(ref.source, ref.layer, name));
  const label = (i: number) => (i === FOREGROUND ? api.t("color.foreground") : api.t("color.number", { number: i + 1 }));

  return (
    <div className="co-panel">
      <div className="co-row">
        {palettes.length > 1 && (
          <Select className="co-field" aria-label={api.t("color.palette")} value={String(p)} options={palettes.map((_, i) => ({ value: String(i), label: api.t("color.paletteNumber", { number: i + 1 }) }))} onChange={(v) => setPaletteIndex(Number(v))} />
        )}
        <div className="co-swatches" role="listbox" aria-label={api.t("color.palette")}>
          {palette.map((c, i) => (
            <button key={i} type="button" role="option" aria-selected={i === sel} className="co-swatch" style={{ background: swatch(c) }} title={label(i)} onClick={() => setSelected(i)} />
          ))}
          <button
            type="button"
            className="co-swatch co-add"
            aria-label={api.t("color.add")}
            title={api.t("color.add")}
            onClick={() => {
              setPalettes(api, palettes.map((pal) => [...pal, pal[pal.length - 1] ?? [0, 0, 0, 1]]), "edit.colorAdd");
              setSelected(palette.length);
            }}
          >
            <Plus size={14} />
          </button>
        </div>
      </div>
      {current && (
        <div className="co-editor">
          <label className="co-label">
            {label(sel)}
            <input type="color" className="co-picker" value={toHex(current)} onChange={(e) => editColor(fromHex(e.target.value, current[3]))} />
          </label>
          <label className="co-label co-alpha">
            {api.t("color.opacity")}
            <input type="range" min={0} max={100} value={Math.round(current[3] * 100)} onChange={(e) => editColor([current[0], current[1], current[2], Number(e.target.value) / 100])} />
            <span className="co-value">{Math.round(current[3] * 100)} %</span>
          </label>
          <Button disabled={palette.length <= 1 || used.has(sel)} title={used.has(sel) ? api.t("color.inUse") : undefined} onClick={() => removeColor(api, palettes, sel)}>
            {api.t("color.remove")}
          </Button>
        </div>
      )}
      <div className="co-row co-palettes">
        <Button onClick={() => setPalettes(api, [...palettes, [...palette]], "edit.paletteAdd")}>{api.t("color.addPalette")}</Button>
        {palettes.length > 1 && (
          <Button
            onClick={() => {
              setPalettes(api, palettes.filter((_, i) => i !== p), "edit.paletteRemove");
              setPaletteIndex(0);
            }}
          >
            {api.t("color.removePalette")}
          </Button>
        )}
      </div>
      {ref && (
        <section className="co-layers" aria-labelledby="co-layers">
          <h3 id="co-layers" className="co-heading">
            {api.t("color.layersOf", { glyph: ref.glyph })}
          </h3>
          {colorGlyph?.kind === "paint" ? (
            <p className="co-hint">{api.t("color.paint")}</p>
          ) : (
            <>
              {layers.length === 0 && <p className="co-hint">{api.t("color.noLayers")}</p>}
              <ol className="co-list">
                {layers.map((l, i) => {
                  const typed = draftName?.index === i ? draftName.value : l.glyph;
                  const missing = !exists(l.glyph);
                  const commitName = () => {
                    if (draftName?.index !== i) return;
                    const value = draftName.value.trim();
                    setDraftName(null);
                    if (value && value !== l.glyph) setLayers(api, ref.glyph, layers.map((x, j) => (j === i ? { ...x, glyph: value } : x)));
                  };
                  return (
                    <li key={i} className="co-layer">
                      <Select
                        className="co-field co-color"
                        aria-label={api.t("color.layerColor")}
                        value={String(l.color)}
                        style={{ borderLeftColor: l.color === FOREGROUND ? "var(--text-primary)" : swatch(palettes[0]?.[l.color]) }}
                        options={[...(palettes[0]?.map((_, ci) => ({ value: String(ci), label: String(ci + 1) })) ?? []), { value: String(FOREGROUND), label: api.t("color.foregroundShort") }]}
                        onChange={(v) => setLayers(api, ref.glyph, layers.map((x, j) => (j === i ? { ...x, color: Number(v) } : x)))}
                      />
                      <input
                        className={`co-field co-name${missing ? " co-missing" : ""}`}
                        aria-label={api.t("color.layerGlyph")}
                        aria-invalid={missing || undefined}
                        value={typed}
                        onChange={(e) => setDraftName({ index: i, value: e.target.value })}
                        onBlur={commitName}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") commitName();
                          if (e.key === "Escape") setDraftName(null);
                        }}
                      />
                      <button type="button" className="co-icon" aria-label={api.t("color.open", { glyph: l.glyph })} title={api.t("color.open", { glyph: l.glyph })} disabled={missing} onClick={() => api.glyph.set({ ...ref, glyph: l.glyph })}>
                        <SquareArrowOutUpRight size={13} />
                      </button>
                      <button type="button" className="co-icon" aria-label={api.t("color.up")} disabled={i === 0} onClick={() => setLayers(api, ref.glyph, layers.map((x, j) => (j === i - 1 ? layers[i] : j === i ? layers[i - 1] : x)))}>
                        <ArrowUp size={13} />
                      </button>
                      <button type="button" className="co-icon" aria-label={api.t("color.removeLayer")} onClick={() => setLayers(api, ref.glyph, layers.filter((_, j) => j !== i))}>
                        <X size={13} />
                      </button>
                    </li>
                  );
                })}
              </ol>
              {layers.length > 1 && <p className="co-hint">{api.t("color.order")}</p>}
              <Button onClick={() => addLayerGlyph(api, ref.glyph, layers, Math.min(layers.length, Math.max(0, (palettes[0]?.length ?? 1) - 1)))}>{api.t("color.addLayer")}</Button>
            </>
          )}
        </section>
      )}
    </div>
  );
}
