import type { Guideline, StudioApi } from "../../core/api.ts";
import { toFont, toScreen, type Viewport } from "./view.ts";
import type { Theme } from "./renderer.ts";

export const RULER_PX = 22;

export const rulersShown = (api: StudioApi): boolean => api.settings.get<boolean>("glyphs.rulers") !== false;

export function rulerGuide(axis: "x" | "y", x: number, y: number): Guideline {
  return axis === "x" ? { y: Math.round(y) } : { x: Math.round(x) };
}

export function overRuler(x: number, y: number): boolean {
  return x < RULER_PX || y < RULER_PX;
}

export function rulerHit(x: number, y: number): "x" | "y" | null {
  if (y < RULER_PX) return x < RULER_PX ? null : "x";
  if (x < RULER_PX) return "y";
  return null;
}

const SERIES = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000];

export function tickStep(scale: number): number {
  if (!(scale > 0)) return 1000;
  const min = 52 / scale;
  for (const s of SERIES) if (s >= min) return s;
  const top = SERIES[SERIES.length - 1];
  return top * Math.ceil(min / top);
}

export function drawRulers(ctx: CanvasRenderingContext2D, v: Viewport, w: number, h: number, cursor: readonly [number, number] | null, theme: Theme) {
  ctx.save();
  ctx.fillStyle = theme.canvas;
  ctx.fillRect(0, 0, w, RULER_PX);
  ctx.fillRect(0, 0, RULER_PX, h);
  ctx.fillStyle = `rgba(${theme.inkRgb}, 0.05)`;
  ctx.fillRect(0, 0, w, RULER_PX);
  ctx.fillRect(0, 0, RULER_PX, h);
  ctx.strokeStyle = theme.line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, RULER_PX + 0.5);
  ctx.lineTo(w, RULER_PX + 0.5);
  ctx.moveTo(RULER_PX + 0.5, 0);
  ctx.lineTo(RULER_PX + 0.5, h);
  ctx.stroke();
  const step = tickStep(v.scale);
  ctx.font = `9px ${theme.font}`;
  ctx.strokeStyle = theme.lineStrong;
  ctx.fillStyle = theme.faint;
  const [fx0] = toFont(v, RULER_PX, 0);
  const [fx1] = toFont(v, w, 0);
  for (let fx = Math.ceil(fx0 / step) * step; fx <= fx1; fx += step) {
    const sx = toScreen(v, fx, 0)[0];
    if (sx < RULER_PX) continue;
    ctx.beginPath();
    ctx.moveTo(sx + 0.5, RULER_PX);
    ctx.lineTo(sx + 0.5, RULER_PX - 5);
    ctx.stroke();
    ctx.fillText(String(fx), sx + 2, 9);
  }
  const [, fyTop] = toFont(v, 0, RULER_PX);
  const [, fyBottom] = toFont(v, 0, h);
  for (let fy = Math.ceil(fyBottom / step) * step; fy <= fyTop; fy += step) {
    const sy = toScreen(v, 0, fy)[1];
    if (sy < RULER_PX) continue;
    ctx.beginPath();
    ctx.moveTo(RULER_PX, sy + 0.5);
    ctx.lineTo(RULER_PX - 5, sy + 0.5);
    ctx.stroke();
    ctx.save();
    ctx.translate(8, sy - 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(String(fy), 0, 0);
    ctx.restore();
  }
  if (cursor) {
    const sx = toScreen(v, cursor[0], 0)[0];
    const sy = toScreen(v, 0, cursor[1])[1];
    ctx.strokeStyle = theme.accent;
    if (sx >= RULER_PX && sx <= w) {
      ctx.beginPath();
      ctx.moveTo(sx + 0.5, RULER_PX);
      ctx.lineTo(sx + 0.5, 0);
      ctx.stroke();
    }
    if (sy >= RULER_PX && sy <= h) {
      ctx.beginPath();
      ctx.moveTo(RULER_PX, sy + 0.5);
      ctx.lineTo(0, sy + 0.5);
      ctx.stroke();
    }
  }
  ctx.restore();
}
