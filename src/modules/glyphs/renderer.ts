import { contourCommands, type CanvasFrame, type CanvasLayerContribution, type Component, type Contour, type FontMetrics, type GlyphRecord, type Issue, type StudioApi } from "../../core/api.ts";
import { anchorOf, isOn, parseRef } from "./geometry.ts";
import { toScreen, type Viewport } from "./view.ts";

export interface Theme {
  readonly ink: string;
  readonly inkRgb: string;
  readonly muted: string;
  readonly faint: string;
  readonly line: string;
  readonly lineStrong: string;
  readonly canvas: string;
  readonly accent: string;
  readonly accentRgb: string;
  readonly font: string;
  readonly warning: string;
}

export function readTheme(el: Element): Theme {
  const css = getComputedStyle(el);
  const v = (name: string) => css.getPropertyValue(name).trim();
  return {
    ink: v("--text-primary"),
    inkRgb: v("--ink-rgb") || "233, 231, 239",
    muted: v("--text-secondary"),
    faint: v("--text-tertiary"),
    line: v("--line"),
    lineStrong: v("--line-strong"),
    canvas: v("--canvas"),
    accent: v("--accent"),
    accentRgb: v("--accent-rgb") || "157, 143, 244",
    warning: v("--warning") || "#fbbf24",
    font: v("--font-ui"),
  };
}

const contourPaths = new WeakMap<Contour, Path2D>();

export function contourPath(c: Contour): Path2D {
  let path = contourPaths.get(c);
  if (path) return path;
  path = new Path2D();
  for (const cmd of contourCommands(c)) {
    if (cmd[0] === "M") path.moveTo(cmd[1], cmd[2]);
    else if (cmd[0] === "L") path.lineTo(cmd[1], cmd[2]);
    else if (cmd[0] === "Q") path.quadraticCurveTo(cmd[1], cmd[2], cmd[3], cmd[4]);
    else if (cmd[0] === "C") path.bezierCurveTo(cmd[1], cmd[2], cmd[3], cmd[4], cmd[5], cmd[6]);
    else path.closePath();
  }
  contourPaths.set(c, path);
  return path;
}

export type Lookup = (name: string) => GlyphRecord | undefined;

const glyphPaths = new WeakMap<GlyphRecord, Path2D>();

function fullPath(g: GlyphRecord, lookup: Lookup, depth: number): Path2D {
  const cached = glyphPaths.get(g);
  if (cached) return cached;
  const path = new Path2D();
  for (const c of g.contours) path.addPath(contourPath(c));
  if (depth < 16) for (const comp of g.components) addComponent(path, comp, lookup, depth + 1);
  glyphPaths.set(g, path);
  return path;
}

export function glyphFull(g: GlyphRecord, lookup: Lookup): Path2D {
  return fullPath(g, lookup, 0);
}

function addComponent(into: Path2D, comp: Component, lookup: Lookup, depth: number) {
  const base = lookup(comp.base);
  if (!base) return;
  const [a, b, c, d, e, f] = comp.transform;
  into.addPath(fullPath(base, lookup, depth), new DOMMatrix([a, b, c, d, e, f]));
}

export function componentPath(comp: Component, lookup: Lookup): Path2D {
  const path = new Path2D();
  addComponent(path, comp, lookup, 1);
  return path;
}

export function componentsPath(g: GlyphRecord, lookup: Lookup): Path2D | null {
  if (g.components.length === 0) return null;
  const path = new Path2D();
  for (const comp of g.components) addComponent(path, comp, lookup, 1);
  return path;
}

export interface Scene {
  readonly glyph: GlyphRecord;
  readonly metrics: FontMetrics;
  readonly components: Path2D | null;
  readonly fill: boolean;
  readonly masks: readonly Path2D[];
  readonly neighbours: readonly { readonly path: Path2D; readonly x: number }[];
  readonly zones: readonly (readonly [number, number])[];
  readonly nodes: boolean;
  readonly handles: boolean;
  readonly anchors: boolean;
  readonly outline: boolean;
  readonly preview: boolean;
  readonly reference: string | null;
  readonly labels: MetricLabels | null;
  readonly labelInset?: number;
}

export interface MetricLabels {
  readonly ascender: string;
  readonly capHeight: string;
  readonly xHeight: string;
  readonly baseline: string;
  readonly descender: string;
}

export interface Overlay {
  readonly selection: ReadonlySet<string>;
  readonly live: ReadonlySet<number>;
  readonly marquee: readonly [number, number, number, number] | null;
  readonly hover: { contour: number; point: number } | null;
  readonly penFrom: readonly [number, number] | null;
  readonly penTo: readonly [number, number] | null;
  readonly issues: readonly Issue[];
  readonly anchors: ReadonlySet<number>;
  readonly components: readonly Path2D[];
}

function setupCanvas(canvas: HTMLCanvasElement, width: number, height: number, dpr: number) {
  const w = Math.max(1, Math.round(width * dpr));
  const h = Math.max(1, Math.round(height * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
}

function fontSpace(ctx: CanvasRenderingContext2D, v: Viewport, dpr: number) {
  ctx.setTransform(dpr * v.scale, 0, 0, -dpr * v.scale, dpr * v.ox, dpr * v.oy);
}

export class GlyphCanvas {
  readonly back: HTMLCanvasElement;
  readonly fill: HTMLCanvasElement;
  readonly base: HTMLCanvasElement;
  readonly overlay: HTMLCanvasElement;
  readonly rulers: HTMLCanvasElement;
  width = 0;
  height = 0;
  dpr = 1;

  constructor(host: HTMLElement) {
    this.back = document.createElement("canvas");
    this.fill = document.createElement("canvas");
    this.base = document.createElement("canvas");
    this.overlay = document.createElement("canvas");
    this.rulers = document.createElement("canvas");
    for (const c of this.layers()) {
      c.className = "glyph-layer";
      host.appendChild(c);
    }
  }

  layers(): HTMLCanvasElement[] {
    return [this.back, this.fill, this.base, this.overlay, this.rulers];
  }

  destroy() {
    for (const c of this.layers()) c.remove();
  }

  resize(width: number, height: number, dpr: number) {
    this.width = width;
    this.height = height;
    this.dpr = dpr;
    for (const c of this.layers()) setupCanvas(c, width, height, dpr);
  }

  drawBack(layers: readonly CanvasLayerContribution[], api: StudioApi, frame: Omit<CanvasFrame, "width" | "height">) {
    const ctx = this.back.getContext("2d")!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.back.width, this.back.height);
    for (const layer of layers) {
      ctx.save();
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      layer.draw(ctx, api, { ...frame, width: this.width, height: this.height });
      ctx.restore();
    }
  }

  drawFill(scene: Scene, v: Viewport, theme: Theme) {
    const ctx = this.fill.getContext("2d")!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.fill.width, this.fill.height);
    fontSpace(ctx, v, this.dpr);
    if (scene.neighbours.length > 0) {
      ctx.fillStyle = `rgba(${theme.inkRgb}, ${scene.preview ? 1 : 0.22})`;
      for (const n of scene.neighbours) {
        ctx.save();
        ctx.translate(n.x, 0);
        ctx.fill(n.path, "nonzero");
        ctx.restore();
      }
    }
    if (scene.reference && !scene.preview) drawReference(ctx, scene, v, theme, this.dpr);
    if (scene.preview) {
      const solid = new Path2D();
      for (const c of scene.glyph.contours) if (!isOpenContour(c)) solid.addPath(contourPath(c));
      if (scene.components) solid.addPath(scene.components);
      ctx.fillStyle = theme.ink;
      ctx.fill(solid, "nonzero");
      return;
    }
    for (const back of scene.masks) {
      ctx.fillStyle = `rgba(${theme.inkRgb}, 0.07)`;
      ctx.fill(back, "nonzero");
      ctx.strokeStyle = `rgba(${theme.inkRgb}, 0.4)`;
      ctx.lineWidth = 1 / v.scale;
      ctx.setLineDash([4 / v.scale, 3 / v.scale]);
      ctx.stroke(back);
      ctx.setLineDash([]);
    }
    if (scene.components) {
      ctx.fillStyle = `rgba(${theme.inkRgb}, ${scene.fill ? 0.32 : 0.18})`;
      ctx.fill(scene.components);
    }
    if (!scene.fill || scene.glyph.contours.length === 0) return;
    const all = new Path2D();
    for (const c of scene.glyph.contours) if (!isOpenContour(c)) all.addPath(contourPath(c));
    ctx.fillStyle = `rgba(${theme.inkRgb}, 0.1)`;
    ctx.fill(all, "nonzero");
  }

  drawBase(scene: Scene, v: Viewport, theme: Theme, exclude: ReadonlySet<number>) {
    const ctx = this.base.getContext("2d")!;
    const dpr = this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.base.width, this.base.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (scene.preview) return;
    drawZones(ctx, scene, v, theme, this.width);
    drawMetrics(ctx, scene, v, theme, this.width);
    fontSpace(ctx, v, dpr);
    if (scene.outline) {
      ctx.lineWidth = 1 / v.scale;
      ctx.strokeStyle = theme.ink;
      scene.glyph.contours.forEach((c, i) => {
        if (!exclude.has(i)) ctx.stroke(contourPath(c));
      });
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (scene.nodes) drawNodes(ctx, scene.glyph, v, theme, scene.handles, (i) => !exclude.has(i));
  }

  drawOverlay(scene: Scene, v: Viewport, theme: Theme, o: Overlay) {
    const ctx = this.overlay.getContext("2d")!;
    const dpr = this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.overlay.width, this.overlay.height);
    if (o.live.size > 0) {
      fontSpace(ctx, v, dpr);
      ctx.lineWidth = 1 / v.scale;
      ctx.strokeStyle = theme.ink;
      for (const i of o.live) {
        const c = scene.glyph.contours[i];
        if (c) ctx.stroke(contourPath(c));
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (scene.nodes) drawNodes(ctx, scene.glyph, v, theme, scene.handles, (i) => o.live.has(i));
    }
    if (o.components.length > 0) {
      fontSpace(ctx, v, dpr);
      ctx.lineWidth = 1.5 / v.scale;
      ctx.strokeStyle = theme.accent;
      for (const p of o.components) ctx.stroke(p);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (scene.anchors && scene.glyph.anchors.length > 0) drawAnchors(ctx, scene.glyph, v, theme, o.anchors);
    if (o.issues.length > 0) drawIssues(ctx, o.issues, v, theme);
    if (o.hover) {
      const p = scene.glyph.contours[o.hover.contour]?.points[o.hover.point];
      if (p) {
        const [x, y] = toScreen(v, p.x, p.y);
        ctx.strokeStyle = theme.accent;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(x, y, 6.5, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    const selected = new Path2D();
    const selectedOff = new Path2D();
    for (const id of o.selection) {
      const { contour, point } = parseRef(id);
      const p = scene.glyph.contours[contour]?.points[point];
      if (!p) continue;
      const [x, y] = toScreen(v, p.x, p.y);
      if (!isOn(p)) {
        selectedOff.moveTo(x + 3.5, y);
        selectedOff.arc(x, y, 3.5, 0, Math.PI * 2);
      } else if (p.smooth) {
        selected.moveTo(x + 4.5, y);
        selected.arc(x, y, 4.5, 0, Math.PI * 2);
      } else selected.rect(x - 4, y - 4, 8, 8);
    }
    ctx.fillStyle = theme.accent;
    ctx.fill(selected);
    ctx.fill(selectedOff);
    if (o.penFrom && o.penTo) {
      const [ax, ay] = toScreen(v, o.penFrom[0], o.penFrom[1]);
      const [bx, by] = toScreen(v, o.penTo[0], o.penTo[1]);
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = theme.accent;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (o.marquee) {
      const [x0, y0, x1, y1] = o.marquee;
      ctx.fillStyle = `rgba(${theme.accentRgb}, 0.08)`;
      ctx.strokeStyle = `rgba(${theme.accentRgb}, 0.7)`;
      ctx.lineWidth = 1;
      const rx = Math.min(x0, x1) + 0.5;
      const ry = Math.min(y0, y1) + 0.5;
      ctx.fillRect(rx, ry, Math.abs(x1 - x0), Math.abs(y1 - y0));
      ctx.strokeRect(rx, ry, Math.abs(x1 - x0), Math.abs(y1 - y0));
    }
  }
}

function isOpenContour(c: Contour) {
  return c.points[0]?.type === "move";
}

function drawZones(ctx: CanvasRenderingContext2D, scene: Scene, v: Viewport, theme: Theme, width: number) {
  if (scene.zones.length === 0) return;
  ctx.fillStyle = `rgba(${theme.accentRgb}, 0.1)`;
  for (const [lo, hi] of scene.zones) {
    const top = toScreen(v, 0, hi)[1];
    const bottom = toScreen(v, 0, lo)[1];
    ctx.fillRect(0, top, width, Math.max(1, bottom - top));
  }
}

function drawReference(ctx: CanvasRenderingContext2D, scene: Scene, v: Viewport, theme: Theme, dpr: number) {
  const text = scene.reference;
  if (!text) return;
  const m = scene.metrics;
  const cap = m.capHeight ?? m.ascender * 0.9;
  if (cap <= 0) return;
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.font = `400 100px ${theme.font}`;
  const probe = ctx.measureText("H");
  const ratio = probe.actualBoundingBoxAscent / 100;
  if (ratio <= 0) {
    ctx.restore();
    return;
  }
  const size = (cap * v.scale) / ratio;
  ctx.font = `400 ${size}px ${theme.font}`;
  const t = ctx.measureText(text);
  const ink = t.actualBoundingBoxLeft + t.actualBoundingBoxRight;
  const [cx, baseline] = toScreen(v, scene.glyph.width / 2, 0);
  ctx.fillStyle = `rgba(${theme.inkRgb}, 0.12)`;
  ctx.textBaseline = "alphabetic";
  ctx.fillText(text, cx - ink / 2 + t.actualBoundingBoxLeft, baseline);
  ctx.restore();
}

function drawMetrics(ctx: CanvasRenderingContext2D, scene: Scene, v: Viewport, theme: Theme, width: number) {
  const m = scene.metrics;
  const names = scene.labels;
  const lines: [number, boolean, string][] = [
    [m.ascender, false, names?.ascender ?? ""],
    [m.descender, false, names?.descender ?? ""],
    [0, true, names?.baseline ?? ""],
  ];
  if (m.xHeight !== null) lines.push([m.xHeight, false, names?.xHeight ?? ""]);
  if (m.capHeight !== null) lines.push([m.capHeight, false, names?.capHeight ?? ""]);
  for (const [y, strong] of lines) {
    const sy = Math.round(toScreen(v, 0, y)[1]) + 0.5;
    ctx.strokeStyle = strong ? theme.lineStrong : theme.line;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, sy);
    ctx.lineTo(width, sy);
    ctx.stroke();
  }
  if (names) {
    ctx.font = `400 11px ${theme.font}`;
    ctx.fillStyle = theme.faint;
    ctx.textBaseline = "bottom";
    let last = -Infinity;
    for (const [y, , label] of [...lines].sort((a, b) => b[0] - a[0])) {
      const sy = Math.round(toScreen(v, 0, y)[1]);
      if (!label || sy - last < 14) continue;
      ctx.fillText(`${label} ${Math.round(y)}`, (scene.labelInset ?? 0) + 8, sy - 3);
      last = sy;
    }
  }
  const [x0, top] = toScreen(v, 0, m.ascender);
  const [x1, bottom] = toScreen(v, scene.glyph.width, m.descender);
  ctx.strokeStyle = theme.lineStrong;
  ctx.beginPath();
  for (const x of [Math.round(x0) + 0.5, Math.round(x1) + 0.5]) {
    ctx.moveTo(x, top);
    ctx.lineTo(x, bottom);
  }
  ctx.stroke();
}

function drawNodes(ctx: CanvasRenderingContext2D, g: GlyphRecord, v: Viewport, theme: Theme, showHandles: boolean, include: (i: number) => boolean) {
  const handles = new Path2D();
  const corners = new Path2D();
  const smooth = new Path2D();
  const offs = new Path2D();
  const starts = new Path2D();
  g.contours.forEach((c, ci) => {
    if (!include(ci)) return;
    const firstOn = c.points.findIndex(isOn);
    c.points.forEach((p, pi) => {
      const [x, y] = toScreen(v, p.x, p.y);
      if (p.type === "offcurve") {
        if (!showHandles) return;
        const a = anchorOf(c, pi);
        const anchor = a === null ? c.points[(pi - 1 + c.points.length) % c.points.length] : c.points[a];
        const [ax, ay] = toScreen(v, anchor.x, anchor.y);
        handles.moveTo(ax, ay);
        handles.lineTo(x, y);
        const n = c.points.length;
        const next = c.points[(pi + 1) % n];
        if (next.type === "offcurve" && (pi + 1 < n || c.points[0].type !== "move")) {
          let j = (pi + 1) % n;
          while (c.points[j].type === "offcurve" && j !== pi) j = (j + 1) % n;
          if (c.points[j].type === "qcurve") {
            const [nx, ny] = toScreen(v, next.x, next.y);
            handles.moveTo(x, y);
            handles.lineTo(nx, ny);
          }
        }
        offs.moveTo(x + 2.5, y);
        offs.arc(x, y, 2.5, 0, Math.PI * 2);
        return;
      }
      if (pi === firstOn) {
        starts.moveTo(x + 6, y);
        starts.arc(x, y, 6, 0, Math.PI * 2);
      }
      if (p.smooth) {
        smooth.moveTo(x + 3.5, y);
        smooth.arc(x, y, 3.5, 0, Math.PI * 2);
      } else corners.rect(x - 3, y - 3, 6, 6);
    });
  });
  ctx.lineWidth = 1;
  ctx.strokeStyle = theme.faint || theme.muted;
  ctx.stroke(handles);
  ctx.strokeStyle = theme.muted;
  ctx.stroke(starts);
  ctx.fillStyle = theme.canvas;
  ctx.fill(corners);
  ctx.fill(smooth);
  ctx.fill(offs);
  ctx.strokeStyle = theme.ink;
  ctx.stroke(corners);
  ctx.stroke(smooth);
  ctx.strokeStyle = theme.muted;
  ctx.stroke(offs);
}

function drawIssues(ctx: CanvasRenderingContext2D, issues: readonly Issue[], v: Viewport, theme: Theme) {
  ctx.strokeStyle = theme.warning;
  ctx.fillStyle = theme.warning;
  ctx.lineWidth = 1.5;
  const marks = new Path2D();
  for (const issue of issues) {
    const [x, y] = toScreen(v, issue.x, issue.y);
    marks.moveTo(x, y - 9);
    marks.lineTo(x + 8, y + 5);
    marks.lineTo(x - 8, y + 5);
    marks.closePath();
  }
  ctx.globalAlpha = 0.22;
  ctx.fill(marks);
  ctx.globalAlpha = 1;
  ctx.stroke(marks);
}

function drawAnchors(ctx: CanvasRenderingContext2D, g: GlyphRecord, v: Viewport, theme: Theme, selected: ReadonlySet<number>) {
  ctx.font = `10px ${theme.font}`;
  ctx.textBaseline = "middle";
  ctx.lineWidth = 1.25;
  g.anchors.forEach((a, i) => {
    const [x, y] = toScreen(v, a.x, a.y);
    const on = selected.has(i);
    ctx.beginPath();
    ctx.moveTo(x - 5, y);
    ctx.lineTo(x + 5, y);
    ctx.moveTo(x, y - 5);
    ctx.lineTo(x, y + 5);
    ctx.strokeStyle = on ? theme.accent : theme.muted;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = on ? theme.accent : theme.canvas;
    ctx.fill();
    ctx.stroke();
    if (a.name) {
      ctx.fillStyle = on ? theme.accent : theme.muted;
      ctx.fillText(a.name, x + 8, y);
    }
  });
}
