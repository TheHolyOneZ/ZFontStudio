export interface Viewport {
  readonly scale: number;
  readonly ox: number;
  readonly oy: number;
}

export interface Box {
  readonly xMin: number;
  readonly yMin: number;
  readonly xMax: number;
  readonly yMax: number;
}

export const MIN_SCALE = 0.005;
export const MAX_SCALE = 64;

export function toScreen(v: Viewport, x: number, y: number): [number, number] {
  return [x * v.scale + v.ox, v.oy - y * v.scale];
}

export function toFont(v: Viewport, sx: number, sy: number): [number, number] {
  return [(sx - v.ox) / v.scale, (v.oy - sy) / v.scale];
}

export function fit(width: number, height: number, box: Box, padding = 48): Viewport {
  const bw = Math.max(1, box.xMax - box.xMin);
  const bh = Math.max(1, box.yMax - box.yMin);
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.min((width - padding * 2) / bw, (height - padding * 2) / bh)));
  const ox = (width - bw * scale) / 2 - box.xMin * scale;
  const oy = (height + bh * scale) / 2 + box.yMin * scale;
  return { scale, ox, oy };
}

export function zoomAt(v: Viewport, factor: number, sx: number, sy: number): Viewport {
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.scale * factor));
  const [fx, fy] = toFont(v, sx, sy);
  return { scale, ox: sx - fx * scale, oy: sy + fy * scale };
}

export function pan(v: Viewport, dx: number, dy: number): Viewport {
  return { ...v, ox: v.ox + dx, oy: v.oy + dy };
}

export function union(a: Box | null, b: Box | null): Box | null {
  if (!a) return b;
  if (!b) return a;
  return { xMin: Math.min(a.xMin, b.xMin), yMin: Math.min(a.yMin, b.yMin), xMax: Math.max(a.xMax, b.xMax), yMax: Math.max(a.yMax, b.yMax) };
}
