import { tunniLines, type GlyphRecord, type Guideline, type InfoRecord, type PlistValue, type SnapGuide, type SnapTargets, type StudioApi } from "../../core/api.ts";
import type { Theme } from "./renderer.ts";
import type { GuideRef } from "./session.ts";
import { toScreen, type Viewport } from "./view.ts";

export const BACKGROUND = "public.background";

export interface Line {
  readonly x: number;
  readonly y: number;
  readonly angle: number;
}

export function lineOf(g: Guideline): Line {
  if (g.angle !== undefined) return { x: g.x ?? 0, y: g.y ?? 0, angle: g.angle };
  if (g.x !== undefined && g.y === undefined) return { x: g.x, y: 0, angle: 90 };
  return { x: g.x ?? 0, y: g.y ?? 0, angle: 0 };
}

const num = (v: PlistValue | undefined) => (v && (v.t === "integer" || v.t === "real") ? v.v : undefined);

export function fontGuides(api: StudioApi, source: string): Guideline[] {
  const raw = api.document.get<InfoRecord>(api.keys.info(source))?.fields.guidelines;
  if (raw?.t !== "array") return [];
  return raw.v.flatMap((g): Guideline[] => {
    if (g.t !== "dict") return [];
    const name = g.v.name?.t === "string" ? g.v.name.v : undefined;
    const color = g.v.color?.t === "string" ? g.v.color.v : undefined;
    const identifier = g.v.identifier?.t === "string" ? g.v.identifier.v : undefined;
    const dashed = g.v.dashed?.t === "bool" && g.v.dashed.v;
    const out: { x?: number; y?: number; angle?: number; name?: string; color?: string; identifier?: string; dashed?: boolean } = {};
    const x = num(g.v.x);
    const y = num(g.v.y);
    const angle = num(g.v.angle);
    if (x !== undefined) out.x = x;
    if (y !== undefined) out.y = y;
    if (angle !== undefined) out.angle = angle;
    if (name !== undefined) out.name = name;
    if (color !== undefined) out.color = color;
    if (identifier !== undefined) out.identifier = identifier;
    if (dashed) out.dashed = true;
    return [out];
  });
}

const plistNumber = (v: number): PlistValue => (Number.isInteger(v) ? { t: "integer", v } : { t: "real", v });

export function guidesValue(guides: readonly Guideline[]): PlistValue {
  return {
    t: "array",
    v: guides.map((g) => {
      const d: Record<string, PlistValue> = {};
      if (g.x !== undefined) d.x = plistNumber(g.x);
      if (g.y !== undefined) d.y = plistNumber(g.y);
      if (g.angle !== undefined) d.angle = plistNumber(g.angle);
      if (g.name !== undefined) d.name = { t: "string", v: g.name };
      if (g.color !== undefined) d.color = { t: "string", v: g.color };
      if (g.identifier !== undefined) d.identifier = { t: "string", v: g.identifier };
      if (g.dashed) d.dashed = { t: "bool", v: true };
      return { t: "dict", v: d };
    }),
  };
}

export function movedGuide(g: Guideline, x: number, y: number): Guideline {
  const l = lineOf(g);
  const rx = Math.round(x);
  const ry = Math.round(y);
  if (l.angle === 0 && g.angle === undefined) return { ...g, y: ry };
  if (l.angle === 90 && g.angle === undefined) return { ...g, x: rx };
  return { ...g, x: rx, y: ry };
}

export function guideDistance(g: Guideline, x: number, y: number): number {
  const l = lineOf(g);
  const r = (l.angle * Math.PI) / 180;
  return Math.abs((x - l.x) * Math.sin(r) - (y - l.y) * Math.cos(r));
}

export function nearestGuide(guides: readonly Guideline[], x: number, y: number, tolerance: number): number | null {
  let best: number | null = null;
  let gap = tolerance;
  guides.forEach((g, i) => {
    const d = guideDistance(g, x, y);
    if (d <= gap) {
      gap = d;
      best = i;
    }
  });
  return best;
}

export function snapTargets(api: StudioApi, g: GlyphRecord, source: string, exclude: ReadonlySet<string>): SnapTargets {
  const m = api.glyphs.metrics(source);
  const points: [number, number][] = [];
  g.contours.forEach((c, ci) =>
    c.points.forEach((p, pi) => {
      if (p.type !== "offcurve" && !exclude.has(`${ci}:${pi}`)) points.push([p.x, p.y]);
    }),
  );
  g.anchors.forEach((a, i) => {
    if (!exclude.has(`a:${i}`)) points.push([a.x, a.y]);
  });
  const ys = [0, m.ascender, m.descender, ...(m.xHeight !== null ? [m.xHeight] : []), ...(m.capHeight !== null ? [m.capHeight] : [])];
  const guides: SnapGuide[] = [...g.guidelines, ...fontGuides(api, source)].map(lineOf);
  return { xs: [0, g.width], ys, points, guides };
}

function infinite(ctx: CanvasRenderingContext2D, v: Viewport, l: Line, width: number, height: number) {
  const [sx, sy] = toScreen(v, l.x, l.y);
  const r = (l.angle * Math.PI) / 180;
  const dx = Math.cos(r);
  const dy = -Math.sin(r);
  const far = (width + height) * 2;
  ctx.moveTo(sx - dx * far, sy - dy * far);
  ctx.lineTo(sx + dx * far, sy + dy * far);
}

export function drawGuides(ctx: CanvasRenderingContext2D, v: Viewport, glyphGuides: readonly Guideline[], font: readonly Guideline[], theme: Theme, width: number, height: number, active: GuideRef | null) {
  const one = (g: Guideline, color: string, on: boolean) => {
    ctx.strokeStyle = color;
    ctx.globalAlpha = on ? 1 : 0.55;
    ctx.lineWidth = on ? 1.5 : 1;
    ctx.setLineDash(g.dashed ? [7, 4] : []);
    ctx.beginPath();
    infinite(ctx, v, lineOf(g), width, height);
    ctx.stroke();
    ctx.setLineDash([]);
    if (g.name) {
      const l = lineOf(g);
      const [sx, sy] = toScreen(v, l.x, l.y);
      ctx.globalAlpha = on ? 1 : 0.75;
      ctx.fillStyle = color;
      ctx.font = `10px ${theme.font}`;
      ctx.textBaseline = "bottom";
      ctx.fillText(g.name, l.angle === 90 ? sx + 4 : 6, l.angle === 90 ? 14 : sy - 3);
    }
  };
  font.forEach((g, i) => one(g, theme.warning, active?.scope === "font" && active.index === i));
  glyphGuides.forEach((g, i) => one(g, theme.accent, active?.scope === "glyph" && active.index === i));
  ctx.globalAlpha = 1;
  ctx.lineWidth = 1;
}

export function drawSnapLines(ctx: CanvasRenderingContext2D, v: Viewport, lines: { x: number | null; y: number | null }, theme: Theme, width: number, height: number) {
  ctx.strokeStyle = `rgba(${theme.accentRgb}, 0.8)`;
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 3]);
  ctx.beginPath();
  if (lines.x !== null) {
    const sx = Math.round(toScreen(v, lines.x, 0)[0]) + 0.5;
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, height);
  }
  if (lines.y !== null) {
    const sy = Math.round(toScreen(v, 0, lines.y)[1]) + 0.5;
    ctx.moveTo(0, sy);
    ctx.lineTo(width, sy);
  }
  ctx.stroke();
  ctx.setLineDash([]);
}

export function drawTunni(ctx: CanvasRenderingContext2D, v: Viewport, g: GlyphRecord, theme: Theme) {
  const lines = tunniLines(g);
  if (lines.length === 0) return;
  ctx.strokeStyle = `rgba(${theme.accentRgb}, 0.7)`;
  ctx.fillStyle = theme.accent;
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  for (const l of lines) {
    const [ax, ay] = toScreen(v, l.p1[0], l.p1[1]);
    const [bx, by] = toScreen(v, l.p2[0], l.p2[1]);
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  for (const l of lines) {
    const [tx, ty] = toScreen(v, l.t[0], l.t[1]);
    ctx.beginPath();
    ctx.moveTo(tx, ty - 3.5);
    ctx.lineTo(tx + 3.5, ty);
    ctx.lineTo(tx, ty + 3.5);
    ctx.lineTo(tx - 3.5, ty);
    ctx.closePath();
    ctx.fill();
  }
}
