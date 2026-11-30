import { useEffect, useMemo, useRef, useState } from "react";
import { kernLookup, type DesignspaceRecord, type GlyphLookup, type SourceRecord, type StudioApi } from "../../core/api.ts";
import { glyphPath, inkOf } from "../../ui/glyphPath.ts";
import { useRevision, useSetting } from "../../ui/hooks.ts";
import { layout, tokenize, type Placed } from "./layout.ts";

export const WATERFALL = [8, 10, 12, 14, 16, 18, 24, 32, 48, 64, 96, 128] as const;

interface Row {
  readonly id: string;
  readonly label: string;
  readonly size: number;
  readonly view: GlyphLookup;
  readonly kern: (l: string, r: string) => number;
}

interface LineProps {
  readonly row: Row;
  readonly text: string;
  readonly byUnicode: ReadonlyMap<number, string>;
  readonly metrics: { readonly unitsPerEm: number; readonly ascender: number; readonly descender: number };
  readonly width: number;
  readonly tracking: number;
  readonly revision: number;
  readonly look: string;
  readonly wrap: boolean;
  readonly leading: number;
}

function ProofLine({ row, text, byUnicode, metrics, width, tracking, revision, look, wrap, leading }: LineProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const scale = row.size / metrics.unitsPerEm;
  const lines = useMemo<Placed[][]>(() => {
    const tokens = tokenize(wrap ? text : (text.split("\n").find((l) => l.trim()) ?? ""), byUnicode, (n) => !!row.view(n));
    return layout(tokens, {
      advance: (n) => row.view(n)?.width ?? 0,
      kern: (l, r) => row.kern(l, r) + tracking,
      missingWidth: Math.round(metrics.unitsPerEm * 0.5),
      maxWidth: wrap ? width / scale : Infinity,
      isSpace: (n) => (row.view(n)?.unicodes ?? []).some((u) => /\s/u.test(String.fromCodePoint(u))),
    });
  }, [row, text, byUnicode, metrics, width, tracking, scale, wrap, revision]);
  const lineHeight = Math.ceil((metrics.ascender - metrics.descender) * scale * leading);
  const height = Math.max(lineHeight, lines.length * lineHeight) + 4;
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    ctx.fillStyle = inkOf(canvas);
    lines.forEach((line, i) => {
      const baseline = i * lineHeight + metrics.ascender * scale + 2;
      for (const p of line) {
        const g = p.name ? row.view(p.name) : undefined;
        if (!g || p.x * scale > width) continue;
        ctx.setTransform(dpr * scale, 0, 0, -dpr * scale, dpr * p.x * scale, dpr * baseline);
        ctx.fill(glyphPath(g, row.view).path, "nonzero");
      }
    });
  }, [lines, width, height, lineHeight, scale, metrics, row, look]);
  return (
    <div className="tv-proof">
      <span className="tv-proof-label">{row.label}</span>
      <canvas ref={ref} className="tv-proof-canvas" style={{ width, height }} role="img" aria-label={`${row.label}: ${text}`} />
    </div>
  );
}

interface ProofProps {
  readonly api: StudioApi;
  readonly kind: "waterfall" | "compare";
  readonly text: string;
  readonly byUnicode: ReadonlyMap<number, string>;
  readonly source: string;
  readonly sources: readonly string[];
  readonly view: GlyphLookup;
  readonly kern: (l: string, r: string) => number;
  readonly size: number;
  readonly tracking: number;
  readonly leading: number;
}

export function Proofs({ api, kind, text, byUnicode, source, sources, view, kern, size, tracking, leading }: ProofProps) {
  const revision = useRevision(api);
  const look = `${useSetting<string>(api, "core.theme")}${useSetting<string>(api, "core.appearance")}`;
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.max(100, el.clientWidth - 168)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const rows = useMemo<Row[]>(() => {
    if (kind === "waterfall") return WATERFALL.map((s) => ({ id: String(s), label: String(s), size: s, view, kern }));
    const masters = sources.flatMap((sid): Row[] => {
      const layer = api.glyphs.defaultLayer(sid);
      if (!layer) return [];
      const table = api.glyphs.kerning(sid);
      return [{ id: `m:${sid}`, label: api.document.get<SourceRecord>(api.keys.source(sid))?.name ?? sid, size, view: api.glyphs.lookup(sid, layer), kern: (l, r) => kernLookup(table, l, r)?.value ?? 0 }];
    });
    if (typeof api.interpolation.space() === "string") return masters;
    const instances = (api.document.get<DesignspaceRecord>(api.keys.designspace())?.instances ?? []).map((inst, i): Row => ({
      id: `i:${i}`,
      label: inst.styleName ?? inst.name,
      size,
      view: api.interpolation.ruled(inst.location),
      kern: (l, r) => api.interpolation.kern(l, r, inst.location, (sid) => api.glyphs.kerning(sid)),
    }));
    return [...masters, ...instances];
  }, [api, kind, sources, size, view, kern, revision]);
  const metrics = api.glyphs.metrics(source);
  return (
    <div ref={host} className="tv-proofs" tabIndex={0} role="region" aria-label={api.t(`textview.${kind}`)}>
      {rows.map((row) => (
        <ProofLine key={row.id} row={row} text={text} byUnicode={byUnicode} metrics={metrics} width={width} tracking={tracking} revision={revision} look={look} wrap={kind === "compare"} leading={leading} />
      ))}
    </div>
  );
}
