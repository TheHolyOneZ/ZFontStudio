export interface SnapGuide {
  readonly x: number;
  readonly y: number;
  readonly angle: number;
}

export interface SnapTargets {
  readonly xs: readonly number[];
  readonly ys: readonly number[];
  readonly points: readonly (readonly [number, number])[];
  readonly guides: readonly SnapGuide[];
}

export interface SnapResult {
  readonly x: number;
  readonly y: number;
  readonly lineX: number | null;
  readonly lineY: number | null;
  readonly point: readonly [number, number] | null;
  readonly guide: SnapGuide | null;
}

function nearest(v: number, list: readonly number[], tolerance: number): number | null {
  let best: number | null = null;
  let gap = tolerance;
  for (const c of list) {
    const d = Math.abs(c - v);
    if (d <= gap) {
      gap = d;
      best = c;
    }
  }
  return best;
}

export function snap(x: number, y: number, targets: SnapTargets, tolerance: number): SnapResult {
  let bestPoint: readonly [number, number] | null = null;
  let gap = tolerance;
  for (const p of targets.points) {
    const d = Math.hypot(p[0] - x, p[1] - y);
    if (d <= gap) {
      gap = d;
      bestPoint = p;
    }
  }
  if (bestPoint) return { x: bestPoint[0], y: bestPoint[1], lineX: bestPoint[0], lineY: bestPoint[1], point: bestPoint, guide: null };
  const xs = [...targets.xs, ...targets.guides.filter((g) => Math.abs(Math.cos((g.angle * Math.PI) / 180)) < 1e-9).map((g) => g.x)];
  const ys = [...targets.ys, ...targets.guides.filter((g) => Math.abs(Math.sin((g.angle * Math.PI) / 180)) < 1e-9).map((g) => g.y)];
  const sx = nearest(x, xs, tolerance);
  const sy = nearest(y, ys, tolerance);
  if (sx !== null || sy !== null) return { x: sx ?? x, y: sy ?? y, lineX: sx, lineY: sy, point: null, guide: null };
  for (const g of targets.guides) {
    const r = (g.angle * Math.PI) / 180;
    const dx = Math.cos(r);
    const dy = Math.sin(r);
    if (Math.abs(dx) < 1e-9 || Math.abs(dy) < 1e-9) continue;
    const t = (x - g.x) * dx + (y - g.y) * dy;
    const px = g.x + dx * t;
    const py = g.y + dy * t;
    if (Math.hypot(px - x, py - y) <= tolerance) return { x: px, y: py, lineX: null, lineY: null, point: null, guide: g };
  }
  return { x, y, lineX: null, lineY: null, point: null, guide: null };
}
