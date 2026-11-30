import type { PathCommand } from "./outline.ts";

export interface Bands {
  readonly yMin: number;
  readonly step: number;
  readonly count: number;
}

export interface InkProfile {
  readonly bands: Bands;
  readonly left: Float64Array;
  readonly right: Float64Array;
}

export function bandsFor(yMin: number, yMax: number, step: number): Bands {
  const lo = Math.floor(yMin / step) * step;
  return { yMin: lo, step, count: Math.max(1, Math.ceil((yMax - lo) / step)) };
}

function curveSteps(length: number, step: number): number {
  return Math.max(4, Math.min(64, Math.ceil(length / Math.max(step, 1))));
}

export function flatten(commands: readonly PathCommand[], step: number, line: (x0: number, y0: number, x1: number, y1: number) => void): void {
  let sx = 0;
  let sy = 0;
  let x = 0;
  let y = 0;
  for (const c of commands) {
    switch (c[0]) {
      case "M":
        sx = x = c[1];
        sy = y = c[2];
        break;
      case "L":
        line(x, y, c[1], c[2]);
        x = c[1];
        y = c[2];
        break;
      case "Q": {
        const n = curveSteps(Math.hypot(c[1] - x, c[2] - y) + Math.hypot(c[3] - c[1], c[4] - c[2]), step);
        let px = x;
        let py = y;
        for (let i = 1; i <= n; i++) {
          const t = i / n;
          const u = 1 - t;
          const qx = u * u * x + 2 * u * t * c[1] + t * t * c[3];
          const qy = u * u * y + 2 * u * t * c[2] + t * t * c[4];
          line(px, py, qx, qy);
          px = qx;
          py = qy;
        }
        x = c[3];
        y = c[4];
        break;
      }
      case "C": {
        const n = curveSteps(Math.hypot(c[1] - x, c[2] - y) + Math.hypot(c[3] - c[1], c[4] - c[2]) + Math.hypot(c[5] - c[3], c[6] - c[4]), step);
        let px = x;
        let py = y;
        for (let i = 1; i <= n; i++) {
          const t = i / n;
          const u = 1 - t;
          const cx = u * u * u * x + 3 * u * u * t * c[1] + 3 * u * t * t * c[3] + t * t * t * c[5];
          const cy = u * u * u * y + 3 * u * u * t * c[2] + 3 * u * t * t * c[4] + t * t * t * c[6];
          line(px, py, cx, cy);
          px = cx;
          py = cy;
        }
        x = c[5];
        y = c[6];
        break;
      }
      case "Z":
        if (x !== sx || y !== sy) line(x, y, sx, sy);
        x = sx;
        y = sy;
        break;
    }
  }
}

export function inkProfile(commands: readonly PathCommand[], bands: Bands): InkProfile {
  const left = new Float64Array(bands.count).fill(Infinity);
  const right = new Float64Array(bands.count).fill(-Infinity);
  const { yMin, step, count } = bands;
  const mark = (k: number, a: number, b: number) => {
    const lo = a < b ? a : b;
    const hi = a < b ? b : a;
    if (lo < left[k]) left[k] = lo;
    if (hi > right[k]) right[k] = hi;
  };
  flatten(commands, step, (x0, y0, x1, y1) => {
    const lo = Math.min(y0, y1);
    const hi = Math.max(y0, y1);
    const k0 = Math.max(0, Math.floor((lo - yMin) / step));
    const k1 = Math.min(count - 1, Math.floor((hi - yMin) / step));
    if (y0 === y1) {
      if (k0 <= k1) mark(k0, x0, x1);
      return;
    }
    const slope = (x1 - x0) / (y1 - y0);
    for (let k = k0; k <= k1; k++) {
      const a = Math.max(lo, yMin + k * step);
      const b = Math.min(hi, yMin + (k + 1) * step);
      mark(k, x0 + (a - y0) * slope, x0 + (b - y0) * slope);
    }
  });
  for (let k = 0; k < count; k++) {
    if (left[k] === Infinity) {
      left[k] = NaN;
      right[k] = NaN;
    }
  }
  return { bands, left, right };
}

export function pairGap(first: InkProfile, advance: number, second: InkProfile, kern: number): number | null {
  const n = Math.min(first.right.length, second.left.length);
  let gap = Infinity;
  for (let k = 0; k < n; k++) {
    const r = first.right[k];
    const l = second.left[k];
    if (Number.isNaN(r) || Number.isNaN(l)) continue;
    const d = advance + kern + l - r;
    if (d < gap) gap = d;
  }
  return gap === Infinity ? null : gap;
}
