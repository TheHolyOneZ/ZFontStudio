import { Circle, RectangleHorizontal } from "lucide-react";
import { ellipse, rectangle, type CanvasPointer, type CanvasToolContext, type CanvasToolHandlers, type GlyphRecord, type ModuleManifest, type StudioApi } from "../../core/api.ts";

const RECT = "shapes.rectangle";
const ELLIPSE = "shapes.ellipse";
const RADIUS = "shapes.radius";

interface Drag {
  start: [number, number];
  end: [number, number];
  base: GlyphRecord;
}

const drags = new WeakMap<StudioApi, Drag | null>();

function corners(d: Drag, p: CanvasPointer): [number, number, number, number] {
  let [x0, y0] = d.start;
  let [x1, y1] = d.end;
  if (p.shift) {
    const side = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    x1 = x0 + Math.sign(x1 - x0 || 1) * side;
    y1 = y0 + Math.sign(y1 - y0 || 1) * side;
  }
  if (p.alt) {
    x0 = 2 * d.start[0] - x1;
    y0 = 2 * d.start[1] - y1;
  }
  return [Math.round(x0), Math.round(y0), Math.round(x1), Math.round(y1)];
}

function shapeTool(kind: "rect" | "ellipse"): CanvasToolHandlers {
  const update = (ctx: CanvasToolContext, p: CanvasPointer) => {
    const d = drags.get(ctx.api);
    if (!d) return;
    d.end = ctx.snap(p.x, p.y);
    const [x0, y0, x1, y1] = corners(d, p);
    if (Math.abs(x1 - x0) < 2 || Math.abs(y1 - y0) < 2) {
      ctx.update(d.base);
      return;
    }
    ctx.begin({ key: kind === "rect" ? "edit.drawRectangle" : "edit.drawEllipse" });
    const contour = kind === "rect" ? rectangle(x0, y0, x1, y1, ctx.api.settings.get<number>(RADIUS)) : ellipse(x0, y0, x1, y1);
    ctx.update({ ...d.base, contours: [...d.base.contours, contour] });
  };
  return {
    down(ctx, p) {
      const start = ctx.snap(p.x, p.y);
      drags.set(ctx.api, { start, end: start, base: ctx.glyph });
    },
    move: update,
    up(ctx, p) {
      update(ctx, p);
      drags.set(ctx.api, null);
    },
  };
}

const help = { title: "help.shape.title", lead: "help.shape.lead", tips: ["help.shape.square", "help.shape.centre", "help.shape.snap"] } as const;

const manifest: ModuleManifest = {
  id: "shapes",
  name: "module.shapes",
  modes: ["designer", "beginner"],
  contributes: {
    tools: [
      { id: RECT, title: "tool.rectangle", icon: RectangleHorizontal, shortcut: "R", order: 2, canvas: shapeTool("rect"), help },
      { id: ELLIPSE, title: "tool.ellipse", icon: Circle, shortcut: "E", order: 3, canvas: shapeTool("ellipse"), help },
    ],
    commands: [
      { id: "shapes.tool-rectangle", title: "tool.rectangle", run: (api) => api.tool.set(RECT) },
      { id: "shapes.tool-ellipse", title: "tool.ellipse", run: (api) => api.tool.set(ELLIPSE) },
    ],
    shortcuts: [
      { id: "shapes.tool-rectangle.keys", command: "shapes.tool-rectangle", keys: "R" },
      { id: "shapes.tool-ellipse.keys", command: "shapes.tool-ellipse", keys: "E" },
    ],
    settings: [{ id: RADIUS, title: "setting.cornerRadius", type: "number", default: 0, min: 0, max: 1000 }],
  },
};

export default manifest;
