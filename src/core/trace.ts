import type { Contour, Point } from "./document/model.ts";

export interface Bitmap {
  readonly width: number;
  readonly height: number;
  readonly luminance: Uint8Array;
  readonly alpha?: Uint8Array;
}

export interface TraceOptions {
  readonly threshold: number;
  readonly smoothing: number;
  readonly speckle: number;
  readonly invert?: boolean;
}

export interface TracePoint {
  readonly x: number;
  readonly y: number;
  readonly type: "line" | "curve" | "offcurve";
  readonly smooth: boolean;
}

export interface InkBox {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface TraceResult {
  readonly paths: readonly (readonly TracePoint[])[];
  readonly ink: InkBox | null;
  readonly width: number;
  readonly height: number;
}

export interface Placement {
  readonly scale: number;
  readonly x: number;
  readonly y: number;
}

export type FitMode = "image" | "cap" | "xheight";

export interface PlacementMetrics {
  readonly ascender: number;
  readonly descender: number;
  readonly capHeight: number | null;
  readonly xHeight: number | null;
  readonly upm: number;
}

type Vec = [number, number];

const SNAP_SIN = Math.sin((3 * Math.PI) / 180);
const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];

export function otsu(bitmap: Bitmap): number {
  const hist = new Array<number>(256).fill(0);
  const { luminance, alpha } = bitmap;
  let total = 0;
  for (let i = 0; i < luminance.length; i++) {
    if (alpha && alpha[i] < 128) continue;
    hist[luminance[i]]++;
    total++;
  }
  if (total === 0) return 128;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0;
  let weightB = 0;
  let best = 0;
  let threshold = 128;
  for (let t = 0; t < 256; t++) {
    weightB += hist[t];
    if (weightB === 0) continue;
    const weightF = total - weightB;
    if (weightF === 0) break;
    sumB += t * hist[t];
    const meanB = sumB / weightB;
    const meanF = (sum - sumB) / weightF;
    const between = weightB * weightF * (meanB - meanF) ** 2;
    if (between > best) {
      best = between;
      threshold = t + 1;
    }
  }
  return threshold;
}

export function inkMask(bitmap: Bitmap, threshold: number, invert = false): Uint8Array {
  const { luminance, alpha } = bitmap;
  const mask = new Uint8Array(luminance.length);
  for (let i = 0; i < luminance.length; i++) {
    if (alpha && alpha[i] < 128) continue;
    const dark = luminance[i] < threshold;
    mask[i] = dark !== invert ? 1 : 0;
  }
  return mask;
}

export function despeckle(mask: Uint8Array, width: number, height: number, minArea: number): void {
  if (minArea <= 1) return;
  const seen = new Uint8Array(mask.length);
  const stack: number[] = [];
  const region: number[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (seen[start]) continue;
    const ink = mask[start];
    seen[start] = 1;
    stack.push(start);
    region.length = 0;
    let border = false;
    while (stack.length > 0) {
      const i = stack.pop()!;
      region.push(i);
      const x = i % width;
      const y = (i - x) / width;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) border = true;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          if (!ink && dx !== 0 && dy !== 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const j = ny * width + nx;
          if (seen[j] || mask[j] !== ink) continue;
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    if (region.length >= minArea) continue;
    if (ink) for (const i of region) mask[i] = 0;
    else if (!border) for (const i of region) mask[i] = 1;
  }
}

export function inkBox(mask: Uint8Array, width: number, height: number): InkBox | null {
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (!mask[row + x]) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? null : { x0, y0, x1: x1 + 1, y1: y1 + 1 };
}

export function boundaries(mask: Uint8Array, width: number, height: number): Vec[][] {
  const stride = width + 1;
  const out = new Uint8Array(stride * (height + 1));
  const ink = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && mask[y * width + x] === 1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!ink(x, y)) continue;
      if (!ink(x, y - 1)) out[y * stride + x] |= 1;
      if (!ink(x + 1, y)) out[y * stride + x + 1] |= 2;
      if (!ink(x, y + 1)) out[(y + 1) * stride + x + 1] |= 4;
      if (!ink(x - 1, y)) out[(y + 1) * stride + x] |= 8;
    }
  }
  const visited = new Uint8Array(out.length);
  const loops: Vec[][] = [];
  for (let v = 0; v < out.length; v++) {
    for (let d = 0; d < 4; d++) {
      const bit = 1 << d;
      if (!(out[v] & bit) || visited[v] & bit) continue;
      const loop: Vec[] = [];
      let at = v;
      let dir = d;
      for (;;) {
        visited[at] |= 1 << dir;
        const x = at % stride;
        const y = (at - x) / stride;
        loop.push([x, y]);
        const next = at + DX[dir] + DY[dir] * stride;
        const bits = out[next];
        let nd: number;
        if (bits === 1 || bits === 2 || bits === 4 || bits === 8) nd = Math.log2(bits);
        else nd = (dir + 3) % 4;
        at = next;
        dir = nd;
        if (visited[at] & (1 << dir)) break;
      }
      loops.push(loop);
    }
  }
  return loops;
}

const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1]];
const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1]];
const mul = (a: Vec, s: number): Vec => [a[0] * s, a[1] * s];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1];
const len = (a: Vec) => Math.hypot(a[0], a[1]);
const unit = (a: Vec): Vec => {
  const l = len(a);
  return l < 1e-12 ? [0, 0] : [a[0] / l, a[1] / l];
};

function bezierAt(p: readonly Vec[], t: number): Vec {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return [a * p[0][0] + b * p[1][0] + c * p[2][0] + d * p[3][0], a * p[0][1] + b * p[1][1] + c * p[2][1] + d * p[3][1]];
}

function bezierD1(p: readonly Vec[], t: number): Vec {
  const u = 1 - t;
  return [3 * (u * u * (p[1][0] - p[0][0]) + 2 * u * t * (p[2][0] - p[1][0]) + t * t * (p[3][0] - p[2][0])), 3 * (u * u * (p[1][1] - p[0][1]) + 2 * u * t * (p[2][1] - p[1][1]) + t * t * (p[3][1] - p[2][1]))];
}

function bezierD2(p: readonly Vec[], t: number): Vec {
  const u = 1 - t;
  return [6 * (u * (p[2][0] - 2 * p[1][0] + p[0][0]) + t * (p[3][0] - 2 * p[2][0] + p[1][0])), 6 * (u * (p[2][1] - 2 * p[1][1] + p[0][1]) + t * (p[3][1] - 2 * p[2][1] + p[1][1]))];
}

function chordParams(d: readonly Vec[]): number[] {
  const u = [0];
  for (let i = 1; i < d.length; i++) u.push(u[i - 1] + len(sub(d[i], d[i - 1])));
  const total = u[u.length - 1] || 1;
  return u.map((v) => v / total);
}

function generateBezier(d: readonly Vec[], u: readonly number[], t1: Vec, t2: Vec): Vec[] {
  const first = d[0];
  const last = d[d.length - 1];
  const c = [
    [0, 0],
    [0, 0],
  ];
  const x = [0, 0];
  for (let i = 0; i < d.length; i++) {
    const t = u[i];
    const v = 1 - t;
    const a1 = mul(t1, 3 * v * v * t);
    const a2 = mul(t2, 3 * v * t * t);
    c[0][0] += dot(a1, a1);
    c[0][1] += dot(a1, a2);
    c[1][1] += dot(a2, a2);
    const base = add(mul(first, v * v * v + 3 * v * v * t), mul(last, 3 * v * t * t + t * t * t));
    const tmp = sub(d[i], base);
    x[0] += dot(a1, tmp);
    x[1] += dot(a2, tmp);
  }
  c[1][0] = c[0][1];
  const det = c[0][0] * c[1][1] - c[1][0] * c[0][1];
  let alpha1 = 0;
  let alpha2 = 0;
  if (Math.abs(det) > 1e-12) {
    alpha1 = (x[0] * c[1][1] - c[0][1] * x[1]) / det;
    alpha2 = (c[0][0] * x[1] - c[1][0] * x[0]) / det;
  }
  const segment = len(sub(last, first));
  const eps = 1e-6 * segment;
  if (alpha1 < eps || alpha2 < eps || alpha1 > segment * 2 || alpha2 > segment * 2) {
    alpha1 = alpha2 = segment / 3;
  }
  return [first, add(first, mul(t1, alpha1)), add(last, mul(t2, alpha2)), last];
}

function reparameterize(bez: readonly Vec[], d: readonly Vec[], u: readonly number[]): number[] {
  return u.map((t, i) => {
    const diff = sub(bezierAt(bez, t), d[i]);
    const d1 = bezierD1(bez, t);
    const d2 = bezierD2(bez, t);
    const num = dot(diff, d1);
    const den = dot(d1, d1) + dot(diff, d2);
    if (Math.abs(den) < 1e-12) return t;
    return Math.min(1, Math.max(0, t - num / den));
  });
}

function maxError(bez: readonly Vec[], d: readonly Vec[], u: readonly number[]): [number, number] {
  let worst = 0;
  let at = Math.floor(d.length / 2);
  for (let i = 1; i < d.length - 1; i++) {
    const e = len(sub(bezierAt(bez, u[i]), d[i]));
    if (e > worst) {
      worst = e;
      at = i;
    }
  }
  return [worst, at];
}

type Segment = { line: true; to: Vec } | { line: false; c1: Vec; c2: Vec; to: Vec };

function lineFits(d: readonly Vec[], tolerance: number): boolean {
  const a = d[0];
  const b = d[d.length - 1];
  const ab = sub(b, a);
  const l = len(ab);
  if (l < 1e-9) return d.every((p) => len(sub(p, a)) <= tolerance);
  for (const p of d) {
    const cross = Math.abs(ab[0] * (p[1] - a[1]) - ab[1] * (p[0] - a[0])) / l;
    if (cross > tolerance) return false;
  }
  return true;
}

function fitCubic(d: readonly Vec[], t1: Vec, t2: Vec, error: number, out: Segment[], depth = 0): void {
  const last = d[d.length - 1];
  if (d.length === 2) {
    const dist = len(sub(last, d[0])) / 3;
    out.push({ line: false, c1: add(d[0], mul(t1, dist)), c2: add(last, mul(t2, dist)), to: last });
    return;
  }
  let u = chordParams(d);
  let bez = generateBezier(d, u, t1, t2);
  let [err, split] = maxError(bez, d, u);
  if (err < error) {
    out.push({ line: false, c1: bez[1], c2: bez[2], to: last });
    return;
  }
  if (err < error * 4) {
    for (let i = 0; i < 12; i++) {
      u = reparameterize(bez, d, u);
      bez = generateBezier(d, u, t1, t2);
      [err, split] = maxError(bez, d, u);
      if (err < error) {
        out.push({ line: false, c1: bez[1], c2: bez[2], to: last });
        return;
      }
    }
  }
  if (depth > 24 || d.length < 4) {
    out.push({ line: false, c1: bez[1], c2: bez[2], to: last });
    return;
  }
  split = d.length >= 8 ? Math.min(d.length - 4, Math.max(3, split)) : Math.min(d.length - 2, Math.max(1, split));
  let center = unit(sub(d[split - 1], d[split + 1]));
  if (center[0] === 0 && center[1] === 0) center = unit(sub(d[split - 1], d[split]));
  fitCubic(d.slice(0, split + 1), t1, center, error, out, depth + 1);
  fitCubic(d.slice(split), mul(center, -1), t2, error, out, depth + 1);
}

function circular<T>(a: readonly T[], i: number): T {
  const n = a.length;
  return a[((i % n) + n) % n];
}

function smoothSamples(p: readonly Vec[]): Vec[] {
  return p.map((_, i) => {
    const a = circular(p, i - 1);
    const b = p[i];
    const c = circular(p, i + 1);
    return [(a[0] + 2 * b[0] + c[0]) / 4, (a[1] + 2 * b[1] + c[1]) / 4];
  });
}

function turning(q: readonly Vec[], k: number, w: number): number {
  const before = sub(circular(q, k - 1), circular(q, k - w));
  const after = sub(circular(q, k + w - 1), circular(q, k));
  const a = unit(before);
  const b = unit(after);
  if ((a[0] === 0 && a[1] === 0) || (b[0] === 0 && b[1] === 0)) return 0;
  return Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
}

function findCorners(q: readonly Vec[], w: number, minAngle: number): number[] {
  const n = q.length;
  const angles = q.map((_, k) => turning(q, k, w));
  const corners: number[] = [];
  for (let k = 0; k < n; k++) {
    const a = angles[k];
    if (a < minAngle) continue;
    let peak = true;
    for (let j = 1; j <= w && peak; j++) {
      if (circular(angles, k - j) >= a || circular(angles, k + j) > a) peak = false;
    }
    if (peak) corners.push(k);
  }
  return corners;
}

interface Extremum {
  readonly index: number;
  readonly axis: 0 | 1;
}

function extremaOf(q: readonly Vec[], from: number, to: number, hysteresis: number, plateau: number): Extremum[] {
  const found: Extremum[] = [];
  const count = to - from;
  if (count < 3) return found;
  for (const axis of [0, 1] as const) {
    const value = (i: number) => circular(q, from + i)[axis];
    let mode = 0;
    let hi = value(0);
    let hiAt = 0;
    let lo = hi;
    let loAt = 0;
    const record = (at: number) => {
      const target = value(at);
      let l = at;
      let r = at;
      while (l - 1 >= 0 && Math.abs(value(l - 1) - target) <= plateau) l--;
      while (r + 1 < count && Math.abs(value(r + 1) - target) <= plateau) r++;
      found.push({ index: from + Math.round((l + r) / 2), axis });
    };
    for (let i = 1; i < count; i++) {
      const v = value(i);
      if (v > hi) {
        hi = v;
        hiAt = i;
      }
      if (v < lo) {
        lo = v;
        loAt = i;
      }
      if (mode >= 0 && hi - v >= hysteresis) {
        if (mode === 1 || (mode === 0 && hiAt > 0)) record(hiAt);
        mode = -1;
        lo = v;
        loAt = i;
      } else if (mode <= 0 && v - lo >= hysteresis) {
        if (mode === -1 || (mode === 0 && loAt > 0)) record(loAt);
        mode = 1;
        hi = v;
        hiAt = i;
      }
    }
  }
  return found;
}

function tangentFrom(points: readonly Vec[], forward: boolean, reach: number): Vec {
  const n = points.length;
  const m = Math.max(1, Math.min(n - 1, reach));
  return forward ? unit(sub(points[m], points[0])) : unit(sub(points[n - 1 - m], points[n - 1]));
}

function axisTangent(axis: 0 | 1, toward: Vec): Vec {
  if (axis === 0) return [0, toward[1] >= 0 ? 1 : -1];
  return [toward[0] >= 0 ? 1 : -1, 0];
}

interface Split {
  readonly lo: number;
  readonly hi: number;
  readonly corner: boolean;
  readonly axis?: 0 | 1;
  readonly at: Vec;
  readonly arrive?: Vec;
  readonly leave?: Vec;
}

interface Run {
  readonly from: number;
  readonly to: number;
  readonly point: Vec;
  readonly dir: Vec;
  readonly radius: number;
  readonly length: number;
}

function segmentDistance(p: Vec, a: Vec, b: Vec): number {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  if (l2 < 1e-12) return len(sub(p, a));
  const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2));
  return len(sub(p, add(a, mul(ab, t))));
}

function simplifyClosed(q: readonly Vec[], eps: number): number[] {
  const n = q.length;
  let far = 0;
  let best = -1;
  for (let i = 1; i < n; i++) {
    const d = len(sub(q[i], q[0]));
    if (d > best) {
      best = d;
      far = i;
    }
  }
  const keep = new Set<number>([0, far]);
  const stack: [number, number][] = [
    [0, far],
    [far, n],
  ];
  while (stack.length > 0) {
    const [a, b] = stack.pop()!;
    if (b - a < 2) continue;
    const pa = q[a % n];
    const pb = q[b % n];
    let worst = -1;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const d = segmentDistance(q[i % n], pa, pb);
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (worst > eps) {
      keep.add(at % n);
      stack.push([a, at], [at, b]);
    }
  }
  return [...keep].sort((x, y) => x - y);
}

function lineThrough(q: readonly Vec[], from: number, to: number): { point: Vec; dir: Vec; radius: number; length: number } {
  const margin = to - from > 8 ? 2 : 0;
  let cx = 0;
  let cy = 0;
  let count = 0;
  for (let i = from + margin; i <= to - margin; i++) {
    const p = circular(q, i);
    cx += p[0];
    cy += p[1];
    count++;
  }
  cx /= count;
  cy /= count;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = from + margin; i <= to - margin; i++) {
    const p = circular(q, i);
    sxx += (p[0] - cx) ** 2;
    sxy += (p[0] - cx) * (p[1] - cy);
    syy += (p[1] - cy) ** 2;
  }
  const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  let dir: Vec = [Math.cos(angle), Math.sin(angle)];
  if (dot(dir, sub(circular(q, to), circular(q, from))) < 0) dir = mul(dir, -1);
  if (Math.abs(dir[0]) < SNAP_SIN) dir = [0, Math.sign(dir[1])];
  else if (Math.abs(dir[1]) < SNAP_SIN) dir = [Math.sign(dir[0]), 0];
  let dev = 0;
  for (let i = from + margin; i <= to - margin; i++) {
    const p = circular(q, i);
    dev = Math.max(dev, Math.abs((p[0] - cx) * dir[1] - (p[1] - cy) * dir[0]));
  }
  const length = len(sub(circular(q, to - margin), circular(q, from + margin)));
  return { point: [cx, cy], dir, radius: (length * length) / (8 * Math.max(dev, 0.05)), length };
}

function straightRuns(q: readonly Vec[], eps: number, minLength: number): Run[] {
  const n = q.length;
  const keep = simplifyClosed(q, eps);
  const runs: Run[] = [];
  for (let j = 0; j < keep.length; j++) {
    const from = keep[j];
    const to = j + 1 < keep.length ? keep[j + 1] : keep[0] + n;
    if (to - from < minLength || len(sub(circular(q, to), circular(q, from))) < minLength) continue;
    const run = { from, to, ...lineThrough(q, from, to) };
    if (run.radius >= run.length * 2.5) runs.push(run);
  }
  return runs;
}

function intersect(a: Run, b: Run): Vec | null {
  const cross = a.dir[0] * b.dir[1] - a.dir[1] * b.dir[0];
  if (Math.abs(cross) < 1e-9) return null;
  const d = sub(b.point, a.point);
  const t = (d[0] * b.dir[1] - d[1] * b.dir[0]) / cross;
  return add(a.point, mul(a.dir, t));
}

export function fitLoop(vertices: readonly Vec[], smoothing: number): TracePoint[] {
  const n = vertices.length;
  const s = Math.min(1, Math.max(0, smoothing));
  const tolerance = 1.2 + s * 2.6;
  const samples: Vec[] = vertices.map((v, i) => {
    const w = circular(vertices, i + 1);
    return [(v[0] + w[0]) / 2, (v[1] + w[1]) / 2];
  });
  if (n < 12) {
    const out: TracePoint[] = [];
    vertices.forEach((v, i) => {
      const prev = circular(vertices, i - 1);
      const next = circular(vertices, i + 1);
      const straight = (v[0] - prev[0]) * (next[1] - v[1]) - (v[1] - prev[1]) * (next[0] - v[0]) === 0;
      if (!straight) out.push({ x: v[0], y: v[1], type: "line", smooth: false });
    });
    return out;
  }
  const q = smoothSamples(samples);
  const window = Math.max(3, Math.min(Math.floor(n / 6), 3 + Math.round(s * 4)));
  const minLong = Math.max(6, Math.round(window * 1.6));
  const runs = straightRuns(q, Math.max(0.8, tolerance * 0.4), minLong);
  const splits: Split[] = [];
  const guarded: [number, number][] = [];
  const cornerMin = ((25 + s * 30) * Math.PI) / 180;
  const transition = Math.max(6, window * 2.5);
  for (let j = 0; j < runs.length; j++) {
    const a = runs[j];
    const b = runs[(j + 1) % runs.length];
    if (runs.length < 2) break;
    const bFrom = j + 1 < runs.length ? b.from : b.from + n;
    if (bFrom - a.to > transition || bFrom < a.to) continue;
    const angle = Math.acos(Math.max(-1, Math.min(1, dot(a.dir, b.dir))));
    if (angle < cornerMin) continue;
    const at = intersect(a, b);
    if (!at) continue;
    let near = Infinity;
    for (let i = a.to - 1; i <= bFrom + 1; i++) near = Math.min(near, len(sub(circular(q, i), at)));
    if (near > 4 + tolerance) continue;
    const lo = Math.min(a.to + 1, bFrom);
    const hi = Math.max(bFrom, a.to + 1);
    splits.push({ lo, hi, corner: true, at, arrive: a.dir, leave: b.dir });
    guarded.push([a.to - window, bFrom + window]);
  }
  const inGuard = (k: number) => guarded.some(([g0, g1]) => (k >= g0 && k <= g1) || (k + n >= g0 && k + n <= g1) || (k - n >= g0 && k - n <= g1));
  const minAngle = ((55 + s * 35) * Math.PI) / 180;
  for (const k of findCorners(q, window, minAngle)) {
    if (inGuard(k)) continue;
    splits.push({ lo: k, hi: k, corner: true, at: vertices[k] });
  }
  const hysteresis = Math.max(1, tolerance * 0.75);
  const gap = Math.max(3, window);
  const cornerNear = (k: number) =>
    splits.some((sp) => {
      const d = Math.abs(sp.lo - k);
      return Math.min(d, n - d) <= gap || Math.min(Math.abs(sp.hi - k), n - Math.abs(sp.hi - k)) <= gap;
    });
  const tangents: Split[] = [];
  for (const r of runs) {
    if (r.radius < r.length * 15 || r.length < minLong * 3) continue;
    for (const end of [r.from, r.to]) {
      const k = ((end % n) + n) % n;
      if (cornerNear(k)) continue;
      const p = q[k];
      const at = add(r.point, mul(r.dir, dot(sub(p, r.point), r.dir)));
      tangents.push({ lo: k, hi: k + 1, corner: false, at, arrive: r.dir, leave: r.dir });
    }
  }
  splits.push(...tangents);
  const addExtrema = (from: number, to: number, out: Split[]) => {
    const found = extremaOf(q, from, to, hysteresis, 0.5)
      .filter((e) => e.index - from >= gap && to - e.index >= gap)
      .sort((a, b) => a.index - b.index);
    let last = -Infinity;
    for (const e of found) {
      if (e.index - last < gap) continue;
      last = e.index;
      const k = ((e.index % n) + n) % n;
      out.push({ lo: k, hi: k + 1, corner: false, axis: e.axis, at: [q[k][0], q[k][1]] });
    }
  };
  if (splits.length === 0) {
    let top = 0;
    for (let k = 1; k < n; k++) if (q[k][1] < q[top][1]) top = k;
    const limit = q[top][1] + 0.5;
    let l = top;
    let r = top;
    while (r - l < n - 1 && circular(q, l - 1)[1] <= limit) l--;
    while (r - l < n - 1 && circular(q, r + 1)[1] <= limit) r++;
    const middle = ((Math.round((l + r) / 2) % n) + n) % n;
    splits.push({ lo: middle, hi: middle + 1, corner: false, axis: 1, at: [q[middle][0], q[middle][1]] });
  }
  const norm = (sp: Split): Split => {
    const lo = ((sp.lo % n) + n) % n;
    return { ...sp, lo, hi: lo + (sp.hi - sp.lo) };
  };
  let ordered = splits.map(norm).sort((a, b) => a.lo - b.lo);
  const merged: Split[] = [];
  const rank = (sp: Split) => (sp.arrive && sp.corner ? 3 : sp.corner ? 2 : sp.arrive ? 1 : 0);
  for (const sp of ordered) {
    const prev = merged[merged.length - 1];
    if (prev && (sp.lo < prev.hi || len(sub(sp.at, prev.at)) < gap)) {
      if (rank(sp) > rank(prev)) merged[merged.length - 1] = sp;
      continue;
    }
    merged.push(sp);
  }
  if (merged.length > 1 && merged[0].lo + n < merged[merged.length - 1].hi) merged.shift();
  ordered = merged;
  const extra: Split[] = [];
  for (let i = 0; i < ordered.length; i++) {
    const a = ordered[i];
    const b = ordered[(i + 1) % ordered.length];
    const end = i + 1 < ordered.length ? b.lo : b.lo + n;
    addExtrema(a.hi, end, extra);
  }
  ordered = [...ordered, ...extra.map(norm)].sort((a, b) => a.lo - b.lo);

  const segments: Segment[] = [];
  for (let i = 0; i < ordered.length; i++) {
    const a = ordered[i];
    const b = ordered[(i + 1) % ordered.length];
    const end = i + 1 < ordered.length ? b.lo : b.lo + n;
    const piece: Vec[] = [a.at];
    for (let k = a.hi; k < end; k++) piece.push(circular(samples, k));
    piece.push(b.at);
    const pts = piece.filter((p, idx) => idx === 0 || len(sub(p, piece[idx - 1])) > 1e-9);
    if (pts.length < 2) continue;
    if (lineFits(pts, Math.max(0.6, tolerance * 0.45))) {
      segments.push({ line: true, to: b.at });
      continue;
    }
    const reach = Math.max(2, Math.min(window * 2, Math.floor(pts.length / 3)));
    let t1 = a.leave ?? (a.axis !== undefined ? axisTangent(a.axis, sub(pts[Math.min(pts.length - 1, reach)], pts[0])) : tangentFrom(pts, true, reach));
    let t2 = b.arrive ? mul(b.arrive, -1) : b.axis !== undefined ? mul(axisTangent(b.axis, sub(pts[pts.length - 1], pts[Math.max(0, pts.length - 1 - reach)])), -1) : tangentFrom(pts, false, reach);
    if (t1[0] === 0 && t1[1] === 0) t1 = unit(sub(pts[pts.length - 1], pts[0]));
    if (t2[0] === 0 && t2[1] === 0) t2 = unit(sub(pts[0], pts[pts.length - 1]));
    fitCubic(pts, t1, t2, tolerance, segments);
  }
  return toPoints(ordered[0].at, segments, new Set(ordered.filter((u) => u.corner).map((u) => `${u.at[0]},${u.at[1]}`)));
}

function toPoints(start: Vec, segments: readonly Segment[], corners: ReadonlySet<string>): TracePoint[] {
  const nodes: { at: Vec; seg: Segment }[] = segments.map((seg) => ({ at: seg.to, seg }));
  const out: TracePoint[] = [];
  const count = nodes.length;
  if (count === 0) return out;
  for (let i = 0; i < count; i++) {
    const { seg } = nodes[i];
    const next = nodes[(i + 1) % count].seg;
    const end = seg.to;
    const inDir = seg.line ? unit(sub(end, i === 0 ? start : nodes[i - 1].at)) : unit(sub(end, seg.c2));
    const outDir = next.line ? unit(sub(next.to, end)) : unit(sub(next.c1, end));
    const parallel = dot(inDir, outDir) > Math.cos((3 * Math.PI) / 180);
    const smooth = parallel && !corners.has(`${end[0]},${end[1]}`) && !(seg.line && next.line);
    if (!seg.line) {
      out.push({ x: seg.c1[0], y: seg.c1[1], type: "offcurve", smooth: false });
      out.push({ x: seg.c2[0], y: seg.c2[1], type: "offcurve", smooth: false });
    }
    out.push({ x: end[0], y: end[1], type: seg.line ? "line" : "curve", smooth });
  }
  return [out[out.length - 1], ...out.slice(0, -1)];
}

export function traceBitmap(bitmap: Bitmap, options: TraceOptions): TraceResult {
  const { width, height } = bitmap;
  const mask = inkMask(bitmap, options.threshold, options.invert);
  despeckle(mask, width, height, Math.round(options.speckle));
  const ink = inkBox(mask, width, height);
  const loops = ink ? boundaries(mask, width, height) : [];
  const paths = loops.map((loop) => fitLoop([...loop].reverse(), options.smoothing)).filter((p) => p.length >= 2);
  return { paths, ink, width, height };
}

export function placementFor(fit: FitMode, result: Pick<TraceResult, "ink" | "height">, m: PlacementMetrics): Placement {
  const top = m.ascender;
  const bottom = m.descender;
  const target = fit === "cap" ? (m.capHeight ?? Math.round(m.upm * 0.7)) : fit === "xheight" ? (m.xHeight ?? Math.round(m.upm * 0.5)) : null;
  if (target === null || !result.ink) {
    const scale = (top - bottom) / Math.max(1, result.height);
    return { scale, x: 0, y: bottom };
  }
  const inkHeight = Math.max(1, result.ink.y1 - result.ink.y0);
  const scale = target / inkHeight;
  return { scale, x: -result.ink.x0 * scale, y: -(result.height - result.ink.y1) * scale };
}

const round = (v: number) => {
  const r = Math.round(v);
  return Object.is(r, -0) ? 0 : r;
};

export function placeTrace(result: Pick<TraceResult, "paths" | "height">, placement: Placement): Contour[] {
  const { scale, x, y } = placement;
  const contours: Contour[] = [];
  for (const path of result.paths) {
    const mapped: Point[] = path.map((p) => ({ x: round(x + p.x * scale), y: round(y + (result.height - p.y) * scale), type: p.type, smooth: p.smooth }));
    const cleaned: Point[] = [];
    for (let i = 0; i < mapped.length; i++) {
      const p = mapped[i];
      if (p.type === "offcurve") {
        cleaned.push(p);
        continue;
      }
      const prevOn = [...cleaned].reverse().find((c) => c.type !== "offcurve") ?? null;
      const handles = cleaned.length > 0 && cleaned[cleaned.length - 1].type === "offcurve";
      if (prevOn && prevOn.x === p.x && prevOn.y === p.y) {
        if (handles) cleaned.splice(cleaned.length - 2, 2);
        continue;
      }
      cleaned.push(p);
    }
    while (cleaned.length > 1) {
      const last = cleaned[cleaned.length - 1];
      const first = cleaned[0];
      if (last.type === "offcurve" || first.type === "offcurve" || last.x !== first.x || last.y !== first.y) break;
      cleaned.pop();
      cleaned[0] = { ...first, type: last.type };
    }
    const merged = tidy(addExtremes(mergeCollinear(dropTiny(cleaned, Math.max(2, scale * 2.5)))));
    if (merged.filter((p) => p.type !== "offcurve").length >= 2) contours.push({ points: merged });
  }
  return contours;
}

function mergeCollinear(points: readonly Point[]): Point[] {
  let pts = [...points];
  let changed = true;
  while (changed && pts.length > 3) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const next = pts[(i + 1) % pts.length];
      const prev = pts[(i - 1 + pts.length) % pts.length];
      if (p.type !== "line" || next.type !== "line" || prev.type === "offcurve") continue;
      const cross = (p.x - prev.x) * (next.y - p.y) - (p.y - prev.y) * (next.x - p.x);
      const forward = (p.x - prev.x) * (next.x - p.x) + (p.y - prev.y) * (next.y - p.y);
      if (cross === 0 && forward > 0) {
        pts = pts.filter((_, j) => j !== i);
        changed = true;
        break;
      }
    }
  }
  return pts;
}

type MutablePoint = { x: number; y: number; type: Point["type"]; smooth: boolean };

function nearAxis(dx: number, dy: number): "x" | "y" | null {
  const l = Math.hypot(dx, dy);
  if (l < 1e-9 || dx === 0 || dy === 0) return null;
  if (Math.abs(dx) / l < SNAP_SIN) return "x";
  if (Math.abs(dy) / l < SNAP_SIN) return "y";
  return null;
}

function bestOnRay(origin: MutablePoint, dir: Vec, length: number): [number, number] {
  const ideal: Vec = [origin.x + dir[0] * length, origin.y + dir[1] * length];
  let best: [number, number] = [Math.round(ideal[0]), Math.round(ideal[1])];
  let bestErr = Infinity;
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      const x = Math.round(ideal[0]) + dx;
      const y = Math.round(ideal[1]) + dy;
      const v = unit([x - origin.x, y - origin.y]);
      const err = 1 - dot(v, dir);
      if (err < bestErr) {
        bestErr = err;
        best = [x, y];
      }
    }
  }
  return best;
}

function tidy(points: readonly Point[]): Point[] {
  const pts: MutablePoint[] = points.map((p) => ({ x: p.x, y: p.y, type: p.type, smooth: p.smooth }));
  const n = pts.length;
  if (n < 3) return points.slice();
  const at = (i: number) => pts[((i % n) + n) % n];
  const moveNode = (i: number, x: number, y: number) => {
    const node = at(i);
    const dx = x - node.x;
    const dy = y - node.y;
    node.x = x;
    node.y = y;
    for (const j of [i - 1, i + 1]) {
      const h = at(j);
      if (h.type === "offcurve") {
        h.x += dx;
        h.y += dy;
      }
    }
  };
  for (let i = 0; i < n; i++) {
    const b = pts[i];
    const a = at(i - 1);
    if (b.type !== "line" || a.type === "offcurve") continue;
    const axis = nearAxis(b.x - a.x, b.y - a.y);
    if (axis === "x") {
      const x = Math.round((a.x + b.x) / 2);
      moveNode(i - 1, x, a.y);
      moveNode(i, x, b.y);
    } else if (axis === "y") {
      const y = Math.round((a.y + b.y) / 2);
      moveNode(i - 1, a.x, y);
      moveNode(i, b.x, y);
    }
  }
  for (let i = 0; i < n; i++) {
    const h = pts[i];
    if (h.type !== "offcurve") continue;
    const node = at(i - 1).type !== "offcurve" ? at(i - 1) : at(i + 1);
    const axis = nearAxis(h.x - node.x, h.y - node.y);
    if (axis === "x") h.x = node.x;
    else if (axis === "y") h.y = node.y;
  }
  for (let i = 0; i < n; i++) {
    const node = pts[i];
    if (node.type === "offcurve" || !node.smooth) continue;
    const before = at(i - 1);
    const after = at(i + 1);
    const vin: Vec = [node.x - before.x, node.y - before.y];
    const vout: Vec = [after.x - node.x, after.y - node.y];
    const lin = len(vin);
    const lout = len(vout);
    if (lin < 1e-9 || lout < 1e-9) continue;
    const axisIn = vin[0] === 0 || vin[1] === 0;
    const axisOut = vout[0] === 0 || vout[1] === 0;
    const leadIsIn = before.type !== "offcurve" || (after.type === "offcurve" && (axisIn && !axisOut ? true : axisOut && !axisIn ? false : lin >= lout));
    const lead = leadIsIn ? unit(vin) : unit(vout);
    const follower = leadIsIn ? after : before;
    if (follower.type !== "offcurve") continue;
    const length = leadIsIn ? lout : lin;
    const dir: Vec = leadIsIn ? lead : mul(lead, -1);
    const leadPoint = leadIsIn ? before : after;
    const [x, y] = alignFollower(node, leadPoint, leadPoint.type === "offcurve", length) ?? bestOnRay(node, dir, length);
    follower.x = x;
    follower.y = y;
  }
  return pts.map((p) => (p.smooth ? { x: p.x, y: p.y, type: p.type, smooth: true } : { x: p.x, y: p.y, type: p.type, smooth: false }));
}

function dropTiny(points: readonly Point[], limit: number): Point[] {
  let pts = [...points];
  for (let guard = 0; guard < 64; guard++) {
    const n = pts.length;
    const ons = pts.map((p, i) => (p.type !== "offcurve" ? i : -1)).filter((i) => i >= 0);
    if (ons.length <= 3) break;
    let removed = false;
    for (let k = 0; k < ons.length && !removed; k++) {
      const from = ons[k];
      const to = ons[(k + 1) % ons.length];
      const a = pts[from];
      const b = pts[to];
      if (b.type !== "curve" || Math.hypot(b.x - a.x, b.y - a.y) >= limit) continue;
      const after = ons[(k + 2) % ons.length];
      const before = ons[(k - 1 + ons.length) % ons.length];
      if (b.smooth && pts[after].type === "curve") {
        const h2 = pts[(after - 1 + n) % n];
        const drop = new Set([to, (to + 1) % n, (from + 2) % n, (after - 1 + n) % n]);
        drop.delete((after - 1 + n) % n);
        const next = pts.map((p, i) => (i === (after - 1 + n) % n ? h2 : p));
        pts = next.filter((_, i) => !drop.has(i));
        removed = true;
      } else if (a.smooth && a.type === "curve" && pts[before] !== undefined) {
        const drop = new Set([from, (from - 1 + n) % n, (from + 1) % n]);
        const keepEnd = { ...b };
        pts = pts.map((p, i) => (i === to ? keepEnd : p)).filter((_, i) => !drop.has(i));
        removed = true;
      }
    }
    if (!removed) break;
  }
  return pts;
}

function gcd(a: number, b: number): number {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a;
}

function alignFollower(node: MutablePoint, lead: MutablePoint, movable: boolean, desired: number): [number, number] | null {
  let best: { cost: number; at: [number, number]; ex: number; ey: number } | null = null;
  const reach = movable ? 1 : 0;
  for (let ex = -reach; ex <= reach; ex++) {
    for (let ey = -reach; ey <= reach; ey++) {
      const ux = lead.x + ex - node.x;
      const uy = lead.y + ey - node.y;
      const g = gcd(ux, uy);
      if (g === 0) continue;
      const rx = ux / g;
      const ry = uy / g;
      const step = Math.hypot(rx, ry);
      const k = Math.max(1, Math.round(desired / step));
      const length = k * step;
      if (length < desired * 0.6 - 2 || length > desired * 1.6 + 2) continue;
      const cost = (Math.abs(ex) + Math.abs(ey)) * 2 + Math.abs(length - desired);
      if (!best || cost < best.cost) best = { cost, at: [node.x - k * rx, node.y - k * ry], ex, ey };
    }
  }
  if (!best) return null;
  lead.x += best.ex;
  lead.y += best.ey;
  return best.at;
}

function splitAt(p0: Vec, p1: Vec, p2: Vec, p3: Vec, t: number): [Vec, Vec, Vec, Vec, Vec] {
  const lerp = (a: Vec, b: Vec): Vec => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const a = lerp(p0, p1);
  const b = lerp(p1, p2);
  const c = lerp(p2, p3);
  const d = lerp(a, b);
  const e = lerp(b, c);
  return [a, d, lerp(d, e), e, c];
}

function extremeParams(a: number, b: number, c: number, d: number): number[] {
  const qa = -a + 3 * b - 3 * c + d;
  const qb = 2 * (a - 2 * b + c);
  const qc = b - a;
  const out: number[] = [];
  if (Math.abs(qa) < 1e-9) {
    if (Math.abs(qb) > 1e-9) out.push(-qc / qb);
  } else {
    const disc = qb * qb - 4 * qa * qc;
    if (disc >= 0) {
      const r = Math.sqrt(disc);
      out.push((-qb + r) / (2 * qa), (-qb - r) / (2 * qa));
    }
  }
  return out.filter((t) => t > 0.08 && t < 0.92);
}

function addExtremes(points: readonly Point[]): Point[] {
  const n = points.length;
  const ons = points.map((p, i) => (p.type !== "offcurve" ? i : -1)).filter((i) => i >= 0);
  if (ons.length < 2) return points.slice();
  const out: Point[] = [];
  const start = ons[0];
  const order = [...points.slice(start), ...points.slice(0, start)];
  const firstOn = order[0];
  out.push(firstOn);
  for (let i = 1; i <= order.length; i++) {
    const p = order[i % n];
    if (p.type === "offcurve") continue;
    const h1 = order[i - 2];
    const h2 = order[i - 1];
    const a = [...out].reverse().find((q) => q.type !== "offcurve")!;
    if (p.type === "curve" && h1?.type === "offcurve" && h2?.type === "offcurve") {
      const p0: Vec = [a.x, a.y];
      const p1: Vec = [h1.x, h1.y];
      const p2: Vec = [h2.x, h2.y];
      const p3: Vec = [p.x, p.y];
      let t: number | null = null;
      let axis: 0 | 1 = 0;
      for (const ax of [0, 1] as const) {
        for (const cand of extremeParams(p0[ax], p1[ax], p2[ax], p3[ax])) {
          const v = bezierAt([p0, p1, p2, p3], cand)[ax];
          const lo = Math.min(p0[ax], p3[ax]);
          const hi = Math.max(p0[ax], p3[ax]);
          if (v < lo - 0.5 || v > hi + 0.5) {
            t = cand;
            axis = ax;
          }
        }
      }
      if (t !== null) {
        const [a1, b1, mid, b2, c2] = splitAt(p0, p1, p2, p3, t);
        const node: Vec = [Math.round(mid[0]), Math.round(mid[1])];
        const fix = (h: Vec): Vec => (axis === 0 ? [node[0], Math.round(h[1])] : [Math.round(h[0]), node[1]]);
        const hb1 = fix(b1);
        const hb2 = fix(b2);
        out.push({ x: Math.round(a1[0]), y: Math.round(a1[1]), type: "offcurve", smooth: false });
        out.push({ x: hb1[0], y: hb1[1], type: "offcurve", smooth: false });
        out.push({ x: node[0], y: node[1], type: "curve", smooth: true });
        out.push({ x: hb2[0], y: hb2[1], type: "offcurve", smooth: false });
        out.push({ x: Math.round(c2[0]), y: Math.round(c2[1]), type: "offcurve", smooth: false });
        if (i < order.length) out.push(p);
        else out[0] = { ...out[0], type: p.type };
        continue;
      }
      out.push(h1, h2);
    } else if (p.type === "curve") {
      if (h1?.type === "offcurve") out.push(h1);
      if (h2?.type === "offcurve") out.push(h2);
    }
    if (i < order.length) out.push(p);
  }
  return out;
}
