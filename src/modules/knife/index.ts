import { Ruler, Slice } from "lucide-react";
import { cutGlyph, lineCrossings, type CanvasPointer, type CanvasToolHandlers, type CanvasView, type GlyphRecord, type ModuleManifest, type StudioApi } from "../../core/api.ts";

const KNIFE = "knife.knife";
const MEASURE = "knife.measure";

interface Line {
  a: [number, number];
  b: [number, number];
  glyph: GlyphRecord;
}

const lines = new WeakMap<StudioApi, Line | null>();
function constrained(a: [number, number], p: CanvasPointer): [number, number] {
  if (!p.shift) return [p.x, p.y];
  const dx = p.x - a[0];
  const dy = p.y - a[1];
  const step = Math.PI / 4;
  const angle = Math.round(Math.atan2(dy, dx) / step) * step;
  const len = Math.hypot(dx, dy);
  return [a[0] + Math.cos(angle) * len, a[1] + Math.sin(angle) * len];
}

function lineTool(cut: boolean): CanvasToolHandlers {
  let current: StudioApi | null = null;
  const handlers: CanvasToolHandlers = {
    down(ctx, p) {
      current = ctx.api;
      const a = ctx.snap(p.x, p.y);
      lines.set(ctx.api, { a, b: a, glyph: ctx.glyph });
    },
    move(ctx, p) {
      const l = lines.get(ctx.api);
      if (!l) return;
      const free = constrained(l.a, p);
      l.b = p.shift ? free : ctx.snap(free[0], free[1]);
      ctx.redraw();
    },
    up(ctx, p) {
      const l = lines.get(ctx.api);
      if (!l) return;
      handlers.move(ctx, p);
      if (cut) {
        const next = cutGlyph(l.glyph, l.a, l.b);
        if (next !== l.glyph) {
          ctx.begin({ key: "edit.cut", vars: { glyph: l.glyph.name } });
          ctx.update(next);
          ctx.commit();
        }
        lines.set(ctx.api, null);
      }
    },
    reset() {
      if (current) lines.set(current, null);
    },
    draw(g, view) {
      const l = current ? lines.get(current) : null;
      if (!l) return;
      drawLine(g, view, l, !cut);
    },
  };
  return handlers;
}

function drawLine(g: CanvasRenderingContext2D, view: CanvasView, l: Line, measure: boolean) {
  const [ax, ay] = view.toScreen(l.a[0], l.a[1]);
  const [bx, by] = view.toScreen(l.b[0], l.b[1]);
  g.strokeStyle = view.accent;
  g.lineWidth = 1;
  g.setLineDash(measure ? [] : [5, 4]);
  g.beginPath();
  g.moveTo(ax, ay);
  g.lineTo(bx, by);
  g.stroke();
  g.setLineDash([]);
  const hits = lineCrossings(view.glyph, l.a, l.b);
  g.fillStyle = view.accent;
  for (const h of hits) {
    const [x, y] = view.toScreen(h.x, h.y);
    g.beginPath();
    g.arc(x, y, 3, 0, Math.PI * 2);
    g.fill();
  }
  if (!measure) return;
  g.font = `11px ${view.font}`;
  g.textBaseline = "middle";
  const label = (text: string, x: number, y: number) => {
    const w = g.measureText(text).width + 8;
    g.fillStyle = view.accent;
    g.fillRect(x - w / 2, y - 8, w, 16);
    g.fillStyle = "#fff";
    g.textAlign = "center";
    g.fillText(text, x, y);
    g.textAlign = "start";
  };
  const stops = [{ x: l.a[0], y: l.a[1] }, ...hits, { x: l.b[0], y: l.b[1] }];
  for (let i = 0; i + 1 < stops.length; i++) {
    const p = stops[i];
    const q = stops[i + 1];
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < 0.5) continue;
    const [sx, sy] = view.toScreen((p.x + q.x) / 2, (p.y + q.y) / 2);
    const [px, py] = view.toScreen(p.x, p.y);
    const [qx, qy] = view.toScreen(q.x, q.y);
    if (Math.hypot(qx - px, qy - py) < 28 && stops.length > 2) continue;
    label(String(Math.round(d * 10) / 10), sx, sy - 12);
  }
  const total = Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1]);
  const angle = (Math.atan2(l.b[1] - l.a[1], l.b[0] - l.a[0]) * 180) / Math.PI;
  label(`${Math.round(total * 10) / 10}  ${Math.round(angle * 10) / 10}°`, bx + 46, by + 14);
}

const manifest: ModuleManifest = {
  id: "knife",
  name: "module.knife",
  modes: ["designer"],
  contributes: {
    tools: [
      { id: KNIFE, title: "tool.knife", icon: Slice, shortcut: "K", order: 4, canvas: lineTool(true) },
      { id: MEASURE, title: "tool.measure", icon: Ruler, shortcut: "M", order: 5, canvas: lineTool(false) },
    ],
    commands: [
      { id: "knife.tool-knife", title: "tool.knife", run: (api) => api.tool.set(KNIFE) },
      { id: "knife.tool-measure", title: "tool.measure", run: (api) => api.tool.set(MEASURE) },
    ],
    shortcuts: [
      { id: "knife.tool-knife.keys", command: "knife.tool-knife", keys: "K" },
      { id: "knife.tool-measure.keys", command: "knife.tool-measure", keys: "M" },
    ],
  },
};

export default manifest;
