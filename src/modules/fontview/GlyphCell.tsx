import { memo, useEffect, useRef, type CSSProperties } from "react";
import { glyphChar, type FontMetrics, type GlyphLookup, type GlyphRecord } from "../../core/api.ts";
import { cssColor, glyphPath, inkOf, parseMarkColor } from "../../ui/glyphPath.ts";
import { markColor } from "./filters.ts";

export interface CellProps {
  readonly glyph: GlyphRecord | undefined;
  readonly name: string;
  readonly lookup: GlyphLookup;
  readonly metrics: FontMetrics;
  readonly size: number;
  readonly label: number;
  readonly left: number;
  readonly top: number;
  readonly index: number;
  readonly selected: boolean;
  readonly focused: boolean;
  readonly unsaved: boolean;
  readonly look: string;
  readonly revision: number;
  readonly layers: readonly { readonly glyph: string; readonly css: string | null }[] | null;
}

export function useGlyphCanvas(glyph: GlyphRecord | undefined, lookup: GlyphLookup, metrics: FontMetrics, size: number, look: string, layers: CellProps["layers"]) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawn = glyph ? glyphPath(glyph, lookup) : null;
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const px = Math.max(1, Math.round(size * dpr));
    if (canvas.width !== px || canvas.height !== px) {
      canvas.width = px;
      canvas.height = px;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, px, px);
    if (!glyph || !drawn || (drawn.empty && !layers)) return;
    const pad = size * 0.14;
    const em = Math.max(1, metrics.ascender - metrics.descender);
    let scale = (size - pad * 2) / em;
    if (glyph.width * scale > size - pad) scale = (size - pad) / Math.max(1, glyph.width);
    const ox = (size - glyph.width * scale) / 2;
    const baseline = pad + metrics.ascender * scale + (size - pad * 2 - em * scale) / 2;
    const ink = inkOf(canvas);
    ctx.setTransform(dpr * scale, 0, 0, -dpr * scale, dpr * ox, dpr * baseline);
    if (layers) {
      for (const l of layers) {
        const part = lookup(l.glyph);
        if (!part) continue;
        ctx.fillStyle = l.css ?? ink;
        ctx.fill(glyphPath(part, lookup).path, "nonzero");
      }
      return;
    }
    ctx.fillStyle = ink;
    ctx.fill(drawn.path, "nonzero");
  }, [glyph, drawn, metrics, size, look, layers]);

  return { canvasRef, empty: !drawn || drawn.empty };
}

export const GlyphCell = memo(function GlyphCell({ glyph, name, lookup, metrics, size, label, left, top, index, selected, focused, unsaved, look, layers }: CellProps) {
  const { canvasRef, empty } = useGlyphCanvas(glyph, lookup, metrics, size, look, layers);
  const mark = parseMarkColor(markColor(glyph) ?? undefined);
  const placeholder = glyph && empty && !layers ? glyphChar(glyph.unicodes[0] ?? null).trim() : "";

  return (
    <div
      id={`fv-cell-${index}`}
      className="fv-cell"
      role="option"
      aria-selected={selected}
      aria-label={name}
      data-name={name}
      data-focused={focused || undefined}
      data-marked={mark ? "" : undefined}
      title={glyph?.unicodes.length ? `${name}  U+${glyph.unicodes[0].toString(16).toUpperCase().padStart(4, "0")}` : name}
      style={{ left, top, width: size, height: size + label, ...(mark ? { "--mark": cssColor(mark, 1), "--mark-tint": cssColor(mark, 0.07) } : {}) } as CSSProperties}
    >
      {mark && <span className="fv-mark" aria-hidden="true" />}
      {unsaved && <span className="fv-unsaved" aria-hidden="true" />}
      <canvas ref={canvasRef} className="fv-glyph" style={{ width: size, height: size }} />
      {placeholder && (
        <span className="fv-placeholder" aria-hidden="true" style={{ height: size, fontSize: Math.round(size * 0.42) }}>
          {placeholder}
        </span>
      )}
      <span className="fv-name" style={{ height: label }}>
        {name}
      </span>
    </div>
  );
});
