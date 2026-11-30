import { memo } from "react";
import type { StudioApi } from "../../core/api.ts";
import { cssColor, parseMarkColor } from "../../ui/glyphPath.ts";
import { markColor } from "./filters.ts";
import { useGlyphCanvas, type CellProps } from "./GlyphCell.tsx";

const THUMB = 26;

type RowProps = Omit<CellProps, "size" | "label" | "left"> & { readonly height: number; readonly category: string; readonly script: string };

export const GlyphRowLine = memo(function GlyphRowLine({ glyph, name, lookup, metrics, top, height, index, selected, focused, unsaved, look, layers, category, script }: RowProps) {
  const { canvasRef } = useGlyphCanvas(glyph, lookup, metrics, THUMB, look, layers);
  const mark = parseMarkColor(markColor(glyph) ?? undefined);
  const codes = (glyph?.unicodes ?? []).map((u) => u.toString(16).toUpperCase().padStart(4, "0")).join(" ");
  return (
    <div id={`fv-cell-${index}`} className="fv-line" role="option" aria-selected={selected} aria-label={name} data-name={name} data-focused={focused || undefined} style={{ top, height }}>
      <canvas ref={canvasRef} className="fv-line-glyph" style={{ width: THUMB, height: THUMB }} />
      <span className="fv-line-name">
        {name}
        {unsaved && <span className="fv-line-unsaved" aria-hidden="true" />}
      </span>
      <span className="fv-line-code">{codes}</span>
      <span className="fv-line-width">{glyph?.width ?? ""}</span>
      <span>{category}</span>
      <span>{script}</span>
      <span className="fv-line-mark" style={{ background: mark ? cssColor(mark, 1) : undefined }} />
    </div>
  );
});

export function ListHead({ api }: { readonly api: StudioApi }) {
  return (
    <div className="fv-line fv-line-head" aria-hidden="true">
      <span />
      <span>{api.t("smart.field.name")}</span>
      <span>{api.t("fontview.unicode")}</span>
      <span className="fv-line-width">{api.t("smart.field.width")}</span>
      <span>{api.t("smart.field.category")}</span>
      <span>{api.t("fontview.script")}</span>
      <span />
    </div>
  );
}
