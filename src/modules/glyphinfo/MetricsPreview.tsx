import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Box, GlyphRecord, Sidebearings, StudioApi } from "../../core/api.ts";
import { glyphPath } from "../../ui/glyphPath.ts";

const HEIGHT = 176;
const PAD_Y = 18;
const RULER = 14;

function token(el: Element, name: string): string {
  return getComputedStyle(el).getPropertyValue(name).trim();
}

export function MetricsPreview({ api, source, layer, glyph, bounds, sb }: { api: StudioApi; source: string; layer: string; glyph: GlyphRecord; bounds: Box | null; sb: Sidebearings | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const theme = useSyncExternalStore(api.settings.subscribe, api.settings.version);

  useLayoutEffect(() => {
    const el = canvas.current?.parentElement;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    setWidth(el.clientWidth);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el || width === 0) return;
    const dpr = window.devicePixelRatio || 1;
    el.width = Math.round(width * dpr);
    el.height = Math.round(HEIGHT * dpr);
    const ctx = el.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, HEIGHT);

    const m = api.glyphs.metrics(source);
    const top = Math.max(m.ascender, m.capHeight ?? 0, bounds?.yMax ?? 0);
    const bottom = Math.min(m.descender, bounds?.yMin ?? 0);
    const advance = Math.max(glyph.width, 1);
    const left = Math.min(0, bounds?.xMin ?? 0);
    const right = Math.max(advance, bounds?.xMax ?? advance);
    const usableH = HEIGHT - PAD_Y * 2 - RULER;
    const scale = Math.min(usableH / Math.max(1, top - bottom), (width - 48) / Math.max(1, right - left));
    const ox = (width - (right - left) * scale) / 2 - left * scale;
    const baseline = PAD_Y + top * scale;
    const X = (x: number) => ox + x * scale;
    const Y = (y: number) => baseline - y * scale;

    const line = token(el, "--line-strong");
    const faint = token(el, "--line");
    const ink = token(el, "--text-primary");
    const quiet = token(el, "--text-tertiary");
    const accent = token(el, "--accent");
    const font = `500 10px ${getComputedStyle(el).fontFamily}`;

    ctx.lineWidth = 1;
    ctx.strokeStyle = faint;
    ctx.setLineDash([2, 3]);
    for (const y of [m.xHeight, m.capHeight, m.ascender, m.descender]) {
      if (y === null || y === 0) continue;
      ctx.beginPath();
      ctx.moveTo(8, Math.round(Y(y)) + 0.5);
      ctx.lineTo(width - 8, Math.round(Y(y)) + 0.5);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.strokeStyle = line;
    ctx.beginPath();
    ctx.moveTo(8, Math.round(baseline) + 0.5);
    ctx.lineTo(width - 8, Math.round(baseline) + 0.5);
    for (const x of [0, glyph.width]) {
      ctx.moveTo(Math.round(X(x)) + 0.5, Math.round(Y(top)));
      ctx.lineTo(Math.round(X(x)) + 0.5, Math.round(Y(bottom)));
    }
    ctx.stroke();

    const lookup = api.glyphs.lookup(source, layer);
    ctx.save();
    ctx.setTransform(dpr * scale, 0, 0, -dpr * scale, dpr * ox, dpr * baseline);
    ctx.fillStyle = ink;
    ctx.fill(glyphPath(glyph, lookup).path, "nonzero");
    ctx.restore();

    const ry = Math.round(Y(bottom)) + RULER - 3.5;
    ctx.font = font;
    ctx.textBaseline = "bottom";
    const span = (a: number, b: number, color: string, label: string) => {
      const x1 = X(Math.min(a, b));
      const x2 = X(Math.max(a, b));
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.moveTo(x1, ry);
      ctx.lineTo(x2, ry);
      ctx.moveTo(x1 + 0.5, ry - 3);
      ctx.lineTo(x1 + 0.5, ry + 3);
      ctx.moveTo(x2 - 0.5, ry - 3);
      ctx.lineTo(x2 - 0.5, ry + 3);
      ctx.stroke();
      ctx.fillStyle = color;
      const w = ctx.measureText(label).width;
      const mid = (x1 + x2) / 2;
      ctx.fillText(label, Math.min(width - w - 4, Math.max(4, mid - w / 2)), ry - 4);
    };
    if (sb && bounds) {
      span(0, bounds.xMin, accent, String(sb.left));
      span(bounds.xMax, glyph.width, accent, String(sb.right));
    } else {
      span(0, glyph.width, quiet, String(glyph.width));
    }
  }, [api, source, layer, glyph, bounds, sb, width, theme]);

  return (
    <div className="gi-preview">
      <canvas ref={canvas} style={{ width: "100%", height: HEIGHT }} aria-hidden="true" />
    </div>
  );
}
