import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import type { StudioApi } from "../core/api.ts";
import { glyphPath, inkOf } from "./glyphPath.ts";

export function GlyphThumb({ api, source, name, size, className }: { api: StudioApi; source: string; name: string; size: number; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const revision = useSyncExternalStore(api.document.subscribe, api.document.revision);
  const theme = useSyncExternalStore(api.settings.subscribe, api.settings.version);

  useLayoutEffect(() => {
    const el = canvas.current;
    const layer = api.glyphs.defaultLayer(source);
    if (!el || !layer) return;
    const dpr = window.devicePixelRatio || 1;
    el.width = Math.round(size * dpr);
    el.height = Math.round(size * dpr);
    const ctx = el.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, el.width, el.height);
    const lookup = api.glyphs.lookup(source, layer);
    const glyph = lookup(name);
    if (!glyph) return;
    const m = api.glyphs.metrics(source);
    const span = Math.max(1, m.ascender - m.descender);
    const pad = size * 0.12;
    const scale = Math.min((size - pad * 2) / span, (size - pad * 2) / Math.max(1, glyph.width || span));
    const ox = (size - (glyph.width || span) * scale) / 2;
    const baseline = pad + m.ascender * ((size - pad * 2) / span);
    ctx.setTransform(dpr * scale, 0, 0, -dpr * scale, dpr * ox, dpr * baseline);
    ctx.fillStyle = inkOf(el);
    ctx.fill(glyphPath(glyph, lookup).path, "nonzero");
  }, [api, source, name, size, revision, theme]);

  return <canvas ref={canvas} className={className} style={{ width: size, height: size }} aria-hidden="true" />;
}
