import { reverseContour } from "./components.ts";
import type { Contour, GlyphRecord, Point, Transform } from "./document/model.ts";

type V = readonly [number, number];

const KAPPA = 0.5523;

const clean = (v: number) => {
  const r = Math.round(v);
  return Object.is(r, -0) ? 0 : r;
};

const on = (p: Point) => p.type !== "offcurve";

export interface Segment {
  readonly start: number;
  readonly end: number;
  readonly controls: readonly number[];
}

export function segmentsOf(c: Contour): Segment[] {
  const pts = c.points;
  const n = pts.length;
  const ons = pts.map((p, i) => (on(p) ? i : -1)).filter((i) => i >= 0);
  if (ons.length === 0) return [];
  const open = pts[0].type === "move";
  const out: Segment[] = [];
  for (let k = 0; k < ons.length; k++) {
    if (open && k === 0) continue;
    const end = ons[k];
    const start = ons[(k - 1 + ons.length) % ons.length];
    const controls: number[] = [];
    for (let i = (start + 1) % n; i !== end; i = (i + 1) % n) controls.push(i);
    out.push({ start, end, controls });
  }
  return out;
}

export function multiply(a: Transform, b: Transform): Transform {
  return [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
}

export const isTranslation = (m: Transform) => m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1;

const round4 = (v: number) => {
  const r = Math.round(v * 10000) / 10000;
  return Object.is(r, -0) ? 0 : r;
};

export function movePoint(m: Transform, x: number, y: number): V {
  if (isTranslation(m)) return [x + m[4], y + m[5]];
  return [clean(m[0] * x + m[2] * y + m[4]), clean(m[1] * x + m[3] * y + m[5])];
}

export function moveComponent(m: Transform, t: Transform): Transform {
  if (isTranslation(m)) return [t[0], t[1], t[2], t[3], t[4] + m[4], t[5] + m[5]];
  const r = multiply(m, t);
  return [round4(r[0]), round4(r[1]), round4(r[2]), round4(r[3]), clean(r[4]), clean(r[5])];
}

export const translate = (dx: number, dy: number): Transform => [1, 0, 0, 1, dx, dy];

function around(m: Transform, ox: number, oy: number): Transform {
  return multiply(translate(ox, oy), multiply(m, translate(-ox, -oy)));
}

export const scaleAround = (sx: number, sy: number, ox: number, oy: number): Transform => around([sx, 0, 0, sy, 0, 0], ox, oy);

export function rotateAround(degrees: number, ox: number, oy: number): Transform {
  const r = (degrees * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return around([c, s, -s, c, 0, 0], ox, oy);
}

export function skewAround(degrees: number, ox: number, oy: number): Transform {
  return around([1, 0, Math.tan((degrees * Math.PI) / 180), 1, 0, 0], ox, oy);
}

export interface Bounds {
  readonly xMin: number;
  readonly yMin: number;
  readonly xMax: number;
  readonly yMax: number;
}

export function pointBounds(glyph: GlyphRecord, which: ReadonlySet<number> | null): Bounds | null {
  let b: Bounds | null = null;
  glyph.contours.forEach((c, i) => {
    if (which && !which.has(i)) return;
    for (const p of c.points) b = b ? { xMin: Math.min(b.xMin, p.x), yMin: Math.min(b.yMin, p.y), xMax: Math.max(b.xMax, p.x), yMax: Math.max(b.yMax, p.y) } : { xMin: p.x, yMin: p.y, xMax: p.x, yMax: p.y };
  });
  if (!which) for (const a of glyph.anchors) b = b ? { xMin: Math.min(b.xMin, a.x), yMin: Math.min(b.yMin, a.y), xMax: Math.max(b.xMax, a.x), yMax: Math.max(b.yMax, a.y) } : { xMin: a.x, yMin: a.y, xMax: a.x, yMax: a.y };
  return b;
}

export function transformGlyph(glyph: GlyphRecord, which: ReadonlySet<number> | null, m: Transform): GlyphRecord {
  const flips = m[0] * m[3] - m[1] * m[2] < 0;
  const contours = glyph.contours.map((c, i) => {
    if (which && !which.has(i)) return c;
    const moved: Contour = { ...c, points: c.points.map((p) => {
      const [x, y] = movePoint(m, p.x, p.y);
      return { ...p, x, y };
    }) };
    return flips ? reverseContour(moved) : moved;
  });
  if (which) return { ...glyph, contours };
  const components = glyph.components.map((comp) => ({ ...comp, transform: moveComponent(m, comp.transform) }));
  const anchors = glyph.anchors.map((a) => {
    const [x, y] = movePoint(m, a.x, a.y);
    return { ...a, x, y };
  });
  return { ...glyph, contours, components, anchors };
}

function intersectLines(a0: V, a1: V, b0: V, b1: V): V | null {
  const d1x = a1[0] - a0[0];
  const d1y = a1[1] - a0[1];
  const d2x = b1[0] - b0[0];
  const d2y = b1[1] - b0[1];
  const den = d1x * d2y - d1y * d2x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((b0[0] - a0[0]) * d2y - (b0[1] - a0[1]) * d2x) / den;
  return [a0[0] + d1x * t, a0[1] + d1y * t];
}

const dist = (a: V, b: V) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const xy = (p: Point): V => [p.x, p.y];

export function tunniPoint(p0: V, p1: V, p2: V, p3: V): V | null {
  const t = intersectLines(p0, p1, p3, p2);
  if (!t) return null;
  const forward = (p1[0] - p0[0]) * (t[0] - p0[0]) + (p1[1] - p0[1]) * (t[1] - p0[1]) > 0 && (p2[0] - p3[0]) * (t[0] - p3[0]) + (p2[1] - p3[1]) * (t[1] - p3[1]) > 0;
  return forward ? t : null;
}

export interface TunniLine {
  readonly contour: number;
  readonly start: number;
  readonly end: number;
  readonly controls: readonly [number, number];
  readonly p1: V;
  readonly p2: V;
  readonly t: V;
}

export function tunniLines(glyph: GlyphRecord): TunniLine[] {
  const out: TunniLine[] = [];
  glyph.contours.forEach((c, ci) => {
    for (const s of segmentsOf(c)) {
      if (s.controls.length !== 2 || c.points[s.end].type !== "curve") continue;
      const [p0, p1, p2, p3] = [s.start, s.controls[0], s.controls[1], s.end].map((i) => xy(c.points[i]));
      const t = tunniPoint(p0, p1, p2, p3);
      if (t) out.push({ contour: ci, start: s.start, end: s.end, controls: [s.controls[0], s.controls[1]], p1, p2, t });
    }
  });
  return out;
}

export function dragTunni(glyph: GlyphRecord, line: TunniLine, x: number, y: number): GlyphRecord {
  const c = glyph.contours[line.contour];
  if (!c) return glyph;
  const p0 = xy(c.points[line.start]);
  const p3 = xy(c.points[line.end]);
  const m: V = [(p0[0] + p3[0]) / 2, (p0[1] + p3[1]) / 2];
  const dx = line.t[0] - m[0];
  const dy = line.t[1] - m[1];
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-9) return glyph;
  const s = Math.max(0.01, ((x - m[0]) * dx + (y - m[1]) * dy) / len2);
  const [i1, i2] = line.controls;
  const pts = [...c.points];
  pts[i1] = { ...pts[i1], x: clean(p0[0] + (line.p1[0] - p0[0]) * s), y: clean(p0[1] + (line.p1[1] - p0[1]) * s) };
  pts[i2] = { ...pts[i2], x: clean(p3[0] + (line.p2[0] - p3[0]) * s), y: clean(p3[1] + (line.p2[1] - p3[1]) * s) };
  const contours = glyph.contours.slice();
  contours[line.contour] = { ...c, points: pts };
  return { ...glyph, contours };
}

export function balanceCurves(glyph: GlyphRecord, which: ReadonlySet<number> | null): GlyphRecord {
  let changed = false;
  const contours = glyph.contours.map((c, ci) => {
    if (which && !which.has(ci)) return c;
    const pts = [...c.points];
    for (const s of segmentsOf(c)) {
      if (s.controls.length !== 2 || c.points[s.end].type !== "curve") continue;
      const [i1, i2] = s.controls;
      const p0 = xy(pts[s.start]);
      const p3 = xy(pts[s.end]);
      const t = tunniPoint(p0, xy(pts[i1]), xy(pts[i2]), p3);
      if (!t) continue;
      const a = dist(p0, xy(pts[i1])) / dist(p0, t);
      const b = dist(p3, xy(pts[i2])) / dist(p3, t);
      const avg = (a + b) / 2;
      const n1 = { ...pts[i1], x: clean(p0[0] + (t[0] - p0[0]) * avg), y: clean(p0[1] + (t[1] - p0[1]) * avg) };
      const n2 = { ...pts[i2], x: clean(p3[0] + (t[0] - p3[0]) * avg), y: clean(p3[1] + (t[1] - p3[1]) * avg) };
      if (n1.x !== pts[i1].x || n1.y !== pts[i1].y || n2.x !== pts[i2].x || n2.y !== pts[i2].y) changed = true;
      pts[i1] = n1;
      pts[i2] = n2;
    }
    return { ...c, points: pts };
  });
  return changed ? { ...glyph, contours } : glyph;
}

export function harmonize(glyph: GlyphRecord, which: ReadonlySet<number> | null): GlyphRecord {
  let changed = false;
  const contours = glyph.contours.map((c, ci) => {
    if (which && !which.has(ci)) return c;
    const pts = [...c.points];
    const n = pts.length;
    if (pts[0]?.type === "move") return c;
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      if (!on(p) || !p.smooth || p.type !== "curve") continue;
      const a1 = pts[(i - 1 + n) % n];
      const a0 = pts[(i - 2 + n) % n];
      const b1 = pts[(i + 1) % n];
      const b0 = pts[(i + 2) % n];
      if (a1.type !== "offcurve" || a0.type !== "offcurve" || b1.type !== "offcurve" || b0.type !== "offcurve") continue;
      const d = intersectLines(xy(a0), xy(a1), xy(b1), xy(b0));
      if (!d) continue;
      const da = dist(xy(a1), d);
      const db = dist(xy(b1), xy(b0));
      if (da < 1e-6 || db < 1e-6) continue;
      const r = Math.sqrt((dist(xy(a0), xy(a1)) / da) * (dist(d, xy(b1)) / db));
      if (!Number.isFinite(r) || r <= 0) continue;
      const t = r / (r + 1);
      const x = clean(a1.x + (b1.x - a1.x) * t);
      const y = clean(a1.y + (b1.y - a1.y) * t);
      if (x !== p.x || y !== p.y) {
        pts[i] = { ...p, x, y };
        changed = true;
      }
    }
    return { ...c, points: pts };
  });
  return changed ? { ...glyph, contours } : glyph;
}

export function rectangle(x0: number, y0: number, x1: number, y1: number, radius = 0): Contour {
  const l = clean(Math.min(x0, x1));
  const r = clean(Math.max(x0, x1));
  const b = clean(Math.min(y0, y1));
  const t = clean(Math.max(y0, y1));
  const rad = Math.max(0, Math.min(radius, (r - l) / 2, (t - b) / 2));
  if (rad < 1) {
    const P = (x: number, y: number): Point => ({ x, y, type: "line", smooth: false });
    return { points: [P(l, b), P(r, b), P(r, t), P(l, t)] };
  }
  const k = rad * (1 - KAPPA);
  const chain: Bez[] = [
    [[l + rad, b], [r - rad, b]],
    [[r - rad, b], [r - k, b], [r, b + k], [r, b + rad]],
    [[r, b + rad], [r, t - rad]],
    [[r, t - rad], [r, t - k], [r - k, t], [r - rad, t]],
    [[r - rad, t], [l + rad, t]],
    [[l + rad, t], [l + k, t], [l, t - k], [l, t - rad]],
    [[l, t - rad], [l, b + rad]],
    [[l, b + rad], [l, b + k], [l + k, b], [l + rad, b]],
  ];
  return contourFromBeziers(chain.filter((seg) => seg.length > 2 || dist(seg[0], seg[1]) >= 0.5), () => true);
}

export function ellipse(x0: number, y0: number, x1: number, y1: number): Contour {
  const l = Math.min(x0, x1);
  const r = Math.max(x0, x1);
  const b = Math.min(y0, y1);
  const t = Math.max(y0, y1);
  const cx = (l + r) / 2;
  const cy = (b + t) / 2;
  const kx = ((r - l) / 2) * KAPPA;
  const ky = ((t - b) / 2) * KAPPA;
  const P = (x: number, y: number, type: Point["type"], smooth = false): Point => ({ x: clean(x), y: clean(y), type, smooth });
  return {
    points: [
      P(cx, b, "curve", true),
      P(cx + kx, b, "offcurve"),
      P(r, cy - ky, "offcurve"),
      P(r, cy, "curve", true),
      P(r, cy + ky, "offcurve"),
      P(cx + kx, t, "offcurve"),
      P(cx, t, "curve", true),
      P(cx - kx, t, "offcurve"),
      P(l, cy + ky, "offcurve"),
      P(l, cy, "curve", true),
      P(l, cy - ky, "offcurve"),
      P(cx - kx, b, "offcurve"),
    ],
  };
}

export type Bez = readonly V[];

export function quadExtremes(b: Bez): number[] {
  return [0, 1]
    .flatMap((i) => {
      const d = b[0][i] - 2 * b[1][i] + b[2][i];
      return d === 0 ? [] : [(b[0][i] - b[1][i]) / d];
    })
    .filter((t) => t > 0 && t < 1)
    .sort((x, y) => x - y);
}

export function cubicExtremes(b: Bez): number[] {
  return [0, 1]
    .flatMap((i) => {
      const a = -b[0][i] + 3 * b[1][i] - 3 * b[2][i] + b[3][i];
      const m = 2 * (b[0][i] - 2 * b[1][i] + b[2][i]);
      const c = b[1][i] - b[0][i];
      if (Math.abs(a) < 1e-9) return Math.abs(m) < 1e-9 ? [] : [-c / m];
      const disc = m * m - 4 * a * c;
      if (disc <= 0) return [];
      const r = Math.sqrt(disc);
      return [(-m - r) / (2 * a), (-m + r) / (2 * a)];
    })
    .filter((t) => t > 0 && t < 1)
    .sort((x, y) => x - y);
}

export function evalBez(b: Bez, t: number): V {
  if (b.length === 2) return [b[0][0] + (b[1][0] - b[0][0]) * t, b[0][1] + (b[1][1] - b[0][1]) * t];
  const u = 1 - t;
  if (b.length === 3) return [u * u * b[0][0] + 2 * u * t * b[1][0] + t * t * b[2][0], u * u * b[0][1] + 2 * u * t * b[1][1] + t * t * b[2][1]];
  return [u * u * u * b[0][0] + 3 * u * u * t * b[1][0] + 3 * u * t * t * b[2][0] + t * t * t * b[3][0], u * u * u * b[0][1] + 3 * u * u * t * b[1][1] + 3 * u * t * t * b[2][1] + t * t * t * b[3][1]];
}

export function splitBez(b: Bez, t: number): [Bez, Bez] {
  const mix = (p: V, q: V): V => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  if (b.length === 2) {
    const m = mix(b[0], b[1]);
    return [
      [b[0], m],
      [m, b[1]],
    ];
  }
  if (b.length === 3) {
    const a = mix(b[0], b[1]);
    const c = mix(b[1], b[2]);
    const m = mix(a, c);
    return [
      [b[0], a, m],
      [m, c, b[2]],
    ];
  }
  const a = mix(b[0], b[1]);
  const bb = mix(b[1], b[2]);
  const c = mix(b[2], b[3]);
  const d = mix(a, bb);
  const e = mix(bb, c);
  const f = mix(d, e);
  return [
    [b[0], a, d, f],
    [f, e, c, b[3]],
  ];
}

export interface Crossing {
  readonly u: number;
  readonly t: number;
  readonly x: number;
  readonly y: number;
}

function crossings(b: Bez, a: V, z: V): Crossing[] {
  const dx = z[0] - a[0];
  const dy = z[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) return [];
  const side = (p: V) => ((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / len;
  const along = (p: V) => ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (len * len);
  const out: Crossing[] = [];
  const steps = b.length === 2 ? 1 : 48;
  let prevT = 0;
  let prev = side(b[0]);
  for (let k = 1; k <= steps; k++) {
    const t = k / steps;
    const cur = side(evalBez(b, t));
    if ((prev <= 0 && cur > 0) || (prev > 0 && cur <= 0)) {
      let lo = prevT;
      let hi = t;
      let flo = prev;
      for (let it = 0; it < 50; it++) {
        const mid = (lo + hi) / 2;
        const fm = side(evalBez(b, mid));
        if (flo <= 0 === fm <= 0) {
          lo = mid;
          flo = fm;
        } else hi = mid;
      }
      const tt = (lo + hi) / 2;
      const p = evalBez(b, tt);
      const u = along(p);
      if (u >= 0 && u <= 1) out.push({ u, t: tt, x: p[0], y: p[1] });
    }
    prev = cur;
    prevT = t;
  }
  return out;
}

export function bezOf(c: Contour, s: Segment): Bez | null {
  const kinds = c.points[s.end].type;
  if (s.controls.length === 0) return [xy(c.points[s.start]), xy(c.points[s.end])];
  if (kinds === "curve" && s.controls.length === 2) return [xy(c.points[s.start]), ...s.controls.map((i) => xy(c.points[i])), xy(c.points[s.end])];
  if (kinds === "qcurve" && s.controls.length === 1) return [xy(c.points[s.start]), xy(c.points[s.controls[0]]), xy(c.points[s.end])];
  return null;
}

export function explicitPoints(c: Contour): Contour {
  if (!c.points.some((p, i) => p.type === "offcurve" && c.points[(i + 1) % c.points.length].type === "offcurve")) return c;
  const n = c.points.length;
  const onlyOff = c.points.every((p) => p.type === "offcurve");
  const points = c.points.flatMap((p, i): Point[] => {
    const next = c.points[(i + 1) % n];
    if (p.type !== "offcurve" || next.type !== "offcurve") return [p];
    if (!onlyOff) {
      let j = (i + 1) % n;
      while (c.points[j].type === "offcurve") j = (j + 1) % n;
      if (c.points[j].type !== "qcurve") return [p];
    }
    return [p, { x: (p.x + next.x) / 2, y: (p.y + next.y) / 2, type: "qcurve", smooth: true }];
  });
  return { ...c, points };
}

export function lineCrossings(glyph: GlyphRecord, a: V, z: V): Crossing[] {
  const all: Crossing[] = [];
  for (const raw of glyph.contours) for (const c of [explicitPoints(raw)]) for (const s of segmentsOf(c)) {
    const b = bezOf(c, s);
    if (b) all.push(...crossings(b, a, z));
  }
  return all.sort((p, q) => p.u - q.u);
}

interface Piece {
  readonly from: number;
  readonly to: number;
  readonly beziers: Bez[];
}

const spot = (p: V) => `${p[0]},${p[1]}`;

function contourFromBeziers(chain: readonly Bez[], smoothAt: (p: V) => boolean, original: ReadonlyMap<string, Point> = new Map()): Contour {
  const pts: Point[] = [];
  const spent = new Set<Point>();
  const take = (p: V, offcurve: boolean, type: Point["type"], smooth: boolean) => {
    const source = original.get(spot(p));
    if (source && (source.type === "offcurve") === offcurve && !spent.has(source)) {
      spent.add(source);
      return { ...source, type, smooth };
    }
    return { x: clean(p[0]), y: clean(p[1]), type, smooth };
  };
  for (const b of chain) {
    for (const p of b.slice(1, -1)) pts.push(take(p, true, "offcurve", false));
    const end = b[b.length - 1];
    pts.push(take(end, false, b.length === 4 ? "curve" : b.length === 3 ? "qcurve" : "line", smoothAt(end)));
  }
  const lastOn = pts.length - 1;
  const first = pts.splice(lastOn, 1)[0];
  return { points: [first, ...pts] };
}

const EDGE = 1e-6;

export function cutGlyph(glyph: GlyphRecord, a: V, z: V): GlyphRecord {
  const kept: Contour[] = [];
  const pieces: Piece[] = [];
  const hitsAll: { id: number; u: number }[] = [];
  const cutKeys = new Set<string>();
  const smoothKeys = new Set<string>();
  const original = new Map<string, Point>();
  let nextId = 0;
  for (const raw of glyph.contours) {
    const c = explicitPoints(raw);
    const open = c.points[0]?.type === "move";
    const segs = segmentsOf(c);
    const bez = segs.map((s) => bezOf(c, s));
    if (open || segs.length === 0 || bez.some((b) => b === null)) {
      kept.push(raw);
      continue;
    }
    const hits: { seg: number; t: number; u: number; id: number }[] = [];
    bez.forEach((b, k) => {
      for (const h of crossings(b!, a, z)) hits.push({ seg: k, t: h.t, u: h.u, id: 0 });
    });
    if (hits.length === 0 || hits.length % 2 !== 0) {
      kept.push(raw);
      continue;
    }
    for (const p of c.points) {
      original.set(spot([p.x, p.y]), p);
      if (on(p) && p.smooth) smoothKeys.add(spot([p.x, p.y]));
    }
    hits.sort((p, q) => p.seg - q.seg || p.t - q.t);
    for (const h of hits) {
      h.id = nextId++;
      hitsAll.push({ id: h.id, u: h.u });
      const pt = evalBez(bez[h.seg]!, h.t);
      cutKeys.add(spot([pt[0], pt[1]]));
    }
    const flat: { bez: Bez; endsAt: number | null }[] = [];
    let startCut: number | null = null;
    bez.forEach((b, k) => {
      let rest: Bez = b!;
      let consumed = 0;
      let alive = true;
      for (const h of hits.filter((x) => x.seg === k)) {
        if (h.t <= EDGE) {
          if (flat.length > 0) flat[flat.length - 1].endsAt = h.id;
          else startCut = h.id;
          continue;
        }
        if (h.t >= 1 - EDGE) {
          flat.push({ bez: rest, endsAt: h.id });
          alive = false;
          break;
        }
        const [head, tail] = splitBez(rest, (h.t - consumed) / (1 - consumed));
        flat.push({ bez: head, endsAt: h.id });
        rest = tail;
        consumed = h.t;
      }
      if (alive) flat.push({ bez: rest, endsAt: null });
    });
    if (startCut !== null) flat[flat.length - 1].endsAt = startCut;
    const firstCut = flat.findIndex((f) => f.endsAt !== null);
    const rotated = [...flat.slice(firstCut + 1), ...flat.slice(0, firstCut + 1)];
    let current: Bez[] = [];
    let from = flat[firstCut].endsAt!;
    for (const f of rotated) {
      current.push(f.bez);
      if (f.endsAt !== null) {
        pieces.push({ from, to: f.endsAt, beziers: current });
        current = [];
        from = f.endsAt;
      }
    }
  }
  if (hitsAll.length < 2 || hitsAll.length % 2 !== 0) return glyph;
  const order = [...hitsAll].sort((p, q) => p.u - q.u).map((h) => h.id);
  const partner = new Map<number, number>();
  for (let i = 0; i + 1 < order.length; i += 2) {
    partner.set(order[i], order[i + 1]);
    partner.set(order[i + 1], order[i]);
  }
  const byStart = new Map(pieces.map((p) => [p.from, p]));
  const used = new Set<Piece>();
  const smoothAt = (p: V) => !cutKeys.has(spot(p)) && smoothKeys.has(spot(p));
  const made: Contour[] = [];
  for (const start of pieces) {
    if (used.has(start)) continue;
    const chain: Bez[] = [];
    let piece: Piece | undefined = start;
    while (piece && !used.has(piece)) {
      used.add(piece);
      chain.push(...piece.beziers);
      const end = chain[chain.length - 1];
      const other = partner.get(piece.to);
      const next = other === undefined ? undefined : byStart.get(other);
      if (!next) return glyph;
      chain.push([end[end.length - 1], next.beziers[0][0]]);
      piece = next;
    }
    made.push(contourFromBeziers(chain, smoothAt, original));
  }
  return { ...glyph, contours: [...made, ...kept] };
}

function quadFor(b: Bez): Bez {
  const q: V = [(3 * (b[1][0] + b[2][0]) - b[0][0] - b[3][0]) / 4, (3 * (b[1][1] + b[2][1]) - b[0][1] - b[3][1]) / 4];
  return [b[0], q, b[3]];
}

function quadError(cubic: Bez, quad: Bez): number {
  let worst = 0;
  for (const t of [0.15, 0.3, 0.5, 0.7, 0.85]) worst = Math.max(worst, dist(evalBez(cubic, t), evalBez(quad, t)));
  return worst;
}

export function cubicToQuadratic(c: Contour, tolerance = 1): Contour {
  const segs = segmentsOf(c);
  if (segs.length === 0) return c;
  const open = c.points[0].type === "move";
  const pts: Point[] = [];
  const emit = (b: Bez | null, s: Segment) => {
    const end = c.points[s.end];
    if (!b || b.length !== 4) {
      for (const i of s.controls) pts.push(c.points[i]);
      pts.push(end);
      return;
    }
    for (let n = 1; n <= 16; n++) {
      const parts: Bez[] = [];
      let rest: Bez = b;
      for (let k = 0; k < n; k++) {
        if (k === n - 1) parts.push(rest);
        else {
          const [head, tail] = splitBez(rest, 1 / (n - k));
          parts.push(head);
          rest = tail;
        }
      }
      const quads = parts.map(quadFor);
      if (n < 16 && quads.some((q, i) => quadError(parts[i], q) > tolerance)) continue;
      quads.forEach((q, i) => {
        pts.push({ x: clean(q[1][0]), y: clean(q[1][1]), type: "offcurve", smooth: false });
        const last = i === quads.length - 1;
        pts.push(last ? { ...end, type: "qcurve" } : { x: clean(q[2][0]), y: clean(q[2][1]), type: "qcurve", smooth: true });
      });
      return;
    }
  };
  if (open) pts.push(c.points[0]);
  for (const s of open ? segs : [...segs.slice(1), segs[0]]) emit(bezOf(c, s), s);
  if (!open) {
    const closing = pts.pop()!;
    return { ...c, points: [closing, ...pts] };
  }
  return { ...c, points: pts };
}

export function quadraticToCubic(c: Contour): Contour {
  const segs = segmentsOf(c);
  if (segs.length === 0 || !c.points.some((p) => p.type === "qcurve")) return c;
  const open = c.points[0].type === "move";
  const pts: Point[] = [];
  if (open) pts.push(c.points[0]);
  for (const s of open ? segs : [...segs.slice(1), segs[0]]) {
    const end = c.points[s.end];
    if (end.type !== "qcurve" || s.controls.length === 0) {
      for (const i of s.controls) pts.push(c.points[i]);
      pts.push(end);
      continue;
    }
    const qs = s.controls.map((i) => xy(c.points[i]));
    let start = xy(c.points[s.start]);
    qs.forEach((q, k) => {
      const last = k === qs.length - 1;
      const stop: V = last ? xy(end) : [(q[0] + qs[k + 1][0]) / 2, (q[1] + qs[k + 1][1]) / 2];
      pts.push({ x: clean(start[0] + (2 / 3) * (q[0] - start[0])), y: clean(start[1] + (2 / 3) * (q[1] - start[1])), type: "offcurve", smooth: false });
      pts.push({ x: clean(stop[0] + (2 / 3) * (q[0] - stop[0])), y: clean(stop[1] + (2 / 3) * (q[1] - stop[1])), type: "offcurve", smooth: false });
      pts.push(last ? { ...end, type: "curve" } : { x: clean(stop[0]), y: clean(stop[1]), type: "curve", smooth: true });
      start = stop;
    });
  }
  if (!open) {
    const closing = pts.pop()!;
    return { ...c, points: [closing, ...pts] };
  }
  return { ...c, points: pts };
}
