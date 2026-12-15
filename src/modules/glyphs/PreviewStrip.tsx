import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { GlyphRecord, SlotProps, StudioApi } from "../../core/api.ts";
import { glyphPath } from "../../ui/glyphPath.ts";
import { useRevision } from "../../ui/hooks.ts";
import { neighboursOf, savedContext } from "./context.ts";
import { currentGlyph } from "./session.ts";

const HEIGHT = 84;
const PAD = 14;

export function contextFor(api: StudioApi, g: GlyphRecord): [string, string] {
  const ref = api.glyph.get();
  const layer = ref ? api.glyphs.defaultLayer(ref.source) : null;
  if (!ref || !layer) return ["", ""];
  const has = (name: string) => api.glyphs.lookup(ref.source, layer)(name) !== undefined;
  const c = g.unicodes[0] !== undefined ? String.fromCodePoint(g.unicodes[0]) : "";
  if (/\p{Ll}/u.test(c) && has("n") && has("o")) return ["nno", "onn"];
  if (has("H") && has("O")) return ["HHO", "OHH"];
  if (has("n") && has("o")) return ["nno", "onn"];
  return ["", ""];
}

export function PreviewStrip({ api }: SlotProps) {
  const glyph = useSyncExternalStore(api.document.subscribe, () => currentGlyph(api));
  const revision = useRevision(api);
  useSyncExternalStore(api.document.subscribe, () => api.project.current()?.path ?? "");
  const typed = useSyncExternalStore(api.settings.subscribe, () => savedContext(api));
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const ro = new ResizeObserver(() => setWidth(host.clientWidth));
    ro.observe(host);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ref = api.glyph.get();
    if (!canvas || !glyph || !ref || width === 0) return;
    const layer = api.glyphs.defaultLayer(ref.source);
    if (!layer) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(HEIGHT * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const m = api.glyphs.metrics(ref.source);
    const [b, a] = typed.before || typed.after ? [typed.before, typed.after] : contextFor(api, glyph);
    const placed = [{ name: glyph.name, x: 0 }, ...neighboursOf(api, glyph, b, a)];
    const lookup = api.glyphs.lookup(ref.source, layer);
    const left = Math.min(...placed.map((p) => p.x));
    const right = Math.max(...placed.map((p) => p.x + ((p.name === glyph.name ? glyph : lookup(p.name))?.width ?? 0)));
    const span = Math.max(1, m.ascender - m.descender);
    let scale = (HEIGHT - PAD * 2) / span;
    if ((right - left) * scale > width - PAD * 2) scale = (width - PAD * 2) / Math.max(1, right - left);
    const ox = (width - (right - left) * scale) / 2 - left * scale;
    const baseline = PAD + m.ascender * ((HEIGHT - PAD * 2) / span);
    const css = getComputedStyle(canvas);
    const ink = css.getPropertyValue("--text-primary").trim() || "#e9e7ef";
    const accent = css.getPropertyValue("--accent").trim() || "#9d8ff4";
    for (const p of placed) {
      const record = p.name === glyph.name ? glyph : lookup(p.name);
      if (!record) continue;
      const { path } = glyphPath(record, lookup);
      ctx.setTransform(dpr * scale, 0, 0, -dpr * scale, dpr * (ox + p.x * scale), dpr * baseline);
      ctx.fillStyle = ink;
      ctx.fill(path, "nonzero");
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = accent;
    ctx.fillRect(Math.round(ox), HEIGHT - 6, Math.max(2, Math.round(glyph.width * scale)), 2);
  }, [api, glyph, revision, typed, width]);

  if (!glyph) return null;
  return (
    <div ref={hostRef} className="ge-preview" aria-hidden="true">
      <canvas ref={canvasRef} style={{ width: "100%", height: HEIGHT }} />
    </div>
  );
}
