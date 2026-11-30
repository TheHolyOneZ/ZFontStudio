import type { Contour, GlyphRecord, Point } from "./document/model.ts";
import { bezOf, cubicExtremes, evalBez, quadExtremes, segmentsOf, splitBez, type Bez, type Segment } from "./pathedit.ts";

type V = readonly [number, number];

const on = (p: Point) => p.type !== "offcurve";

const clean = (v: number) => {
  const r = Math.round(v);
  return Object.is(r, -0) ? 0 : r;
};

function rebuild(c: Contour, perSegment: (s: Segment) => readonly Point[]): Contour {
  const open = c.points[0]?.type === "move";
  const segs = segmentsOf(c);
  if (segs.length === 0) return c;
  if (open) return { ...c, points: [c.points[0], ...segs.flatMap((s) => [...perSegment(s)])] };
  const points = [...segs.slice(1), segs[0]].flatMap((s) => [...perSegment(s)]);
  const first = points[points.length - 1];
  return { ...c, points: [first, ...points.slice(0, -1)] };
}

function mapContours(g: GlyphRecord, which: ReadonlySet<number> | null, change: (c: Contour) => Contour): GlyphRecord {
  let changed = false;
  const contours = g.contours.map((c, i) => {
    if (which && !which.has(i)) return c;
    const next = change(c);
    if (next !== c) changed = true;
    return next;
  });
  return changed ? { ...g, contours } : g;
}

export interface OutlineHit {
  readonly contour: number;
  readonly start: number;
  readonly end: number;
  readonly piece: number;
  readonly t: number;
  readonly x: number;
  readonly y: number;
  readonly distance: number;
}

export function piecesOf(c: Contour, s: Segment): Bez[] {
  const simple = bezOf(c, s);
  if (simple) return [simple];
  const end = c.points[s.end];
  if (end.type !== "qcurve" || s.controls.length < 2) return [];
  const qs = s.controls.map((i): V => [c.points[i].x, c.points[i].y]);
  const out: Bez[] = [];
  let from: V = [c.points[s.start].x, c.points[s.start].y];
  qs.forEach((q, k) => {
    const to: V = k === qs.length - 1 ? [end.x, end.y] : [(q[0] + qs[k + 1][0]) / 2, (q[1] + qs[k + 1][1]) / 2];
    out.push([from, q, to]);
    from = to;
  });
  return out;
}

function nearestOn(b: Bez, x: number, y: number): { t: number; d: number } {
  const steps = b.length === 2 ? 1 : 24;
  if (b.length === 2) {
    const dx = b[1][0] - b[0][0];
    const dy = b[1][1] - b[0][1];
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - b[0][0]) * dx + (y - b[0][1]) * dy) / len2));
    const p = evalBez(b, t);
    return { t, d: Math.hypot(p[0] - x, p[1] - y) };
  }
  const at = (t: number) => {
    const p = evalBez(b, t);
    return Math.hypot(p[0] - x, p[1] - y);
  };
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i <= steps; i++) {
    const d = at(i / steps);
    if (d < bestD) {
      bestD = d;
      best = i / steps;
    }
  }
  let lo = Math.max(0, best - 1 / steps);
  let hi = Math.min(1, best + 1 / steps);
  for (let i = 0; i < 40; i++) {
    const a = lo + (hi - lo) / 3;
    const z = hi - (hi - lo) / 3;
    if (at(a) < at(z)) hi = z;
    else lo = a;
  }
  const t = (lo + hi) / 2;
  return { t, d: at(t) };
}

export function nearestOutline(g: GlyphRecord, x: number, y: number, radius: number): OutlineHit | null {
  let best: OutlineHit | null = null;
  g.contours.forEach((c, contour) => {
    let box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const p of c.points) box = [Math.min(box[0], p.x), Math.min(box[1], p.y), Math.max(box[2], p.x), Math.max(box[3], p.y)];
    if (x < box[0] - radius || y < box[1] - radius || x > box[2] + radius || y > box[3] + radius) return;
    for (const s of segmentsOf(c)) {
      piecesOf(c, s).forEach((b, piece) => {
        const xs = b.map((p) => p[0]);
        const ys = b.map((p) => p[1]);
        if (x < Math.min(...xs) - radius || x > Math.max(...xs) + radius || y < Math.min(...ys) - radius || y > Math.max(...ys) + radius) return;
        const { t, d } = nearestOn(b, x, y);
        if (d <= radius && (!best || d < best.distance)) {
          const p = evalBez(b, t);
          best = { contour, start: s.start, end: s.end, piece, t, x: p[0], y: p[1], distance: d };
        }
      });
    }
  });
  return best;
}

const joint = (p: V): Point => ({ x: clean(p[0]), y: clean(p[1]), type: "qcurve", smooth: true });

export function insertPoint(g: GlyphRecord, hit: OutlineHit): { glyph: GlyphRecord; contour: number; point: number } | null {
  const c = g.contours[hit.contour];
  const seg = c && segmentsOf(c).find((s) => s.start === hit.start && s.end === hit.end);
  if (!c || !seg || hit.t <= 1e-4 || hit.t >= 1 - 1e-4) return null;
  const pieces = piecesOf(c, seg);
  const piece = pieces[hit.piece];
  if (!piece) return null;
  const [a, z] = splitBez(piece, hit.t);
  const at = a[a.length - 1];
  const type = piece.length === 4 ? "curve" : piece.length === 3 ? "qcurve" : "line";
  const added: Point = { x: clean(at[0]), y: clean(at[1]), type, smooth: piece.length > 2 };
  const off = (p: V): Point => ({ x: clean(p[0]), y: clean(p[1]), type: "offcurve", smooth: false });
  const end = c.points[seg.end];
  let points: Point[];
  if (pieces.length === 1) points = [...a.slice(1, -1).map(off), added, ...z.slice(1, -1).map(off), end];
  else {
    const controls = seg.controls.map((i) => c.points[i]);
    const first = hit.piece === 0 ? [] : [joint(piece[0])];
    const last = hit.piece === pieces.length - 1 ? [] : [joint(piece[2])];
    points = [...controls.slice(0, hit.piece), ...first, off(a[1]), added, off(z[1]), ...last, ...controls.slice(hit.piece + 1), end];
  }
  const next = rebuild(c, (s) => (s.start === seg.start && s.end === seg.end ? points : [...s.controls.map((i) => c.points[i]), c.points[s.end]]));
  const contours = g.contours.slice();
  contours[hit.contour] = next;
  return { glyph: { ...g, contours }, contour: hit.contour, point: next.points.indexOf(added) };
}

const neighbours = (c: Contour, i: number) => {
  const n = c.points.length;
  const open = c.points[0]?.type === "move";
  return { before: open && i === 0 ? null : (i - 1 + n) % n, after: open && i === n - 1 ? null : (i + 1) % n };
};

function alignHandles(points: Point[], i: number, before: number, after: number) {
  const p = points[i];
  const a = points[before];
  const b = points[after];
  const la = Math.hypot(a.x - p.x, a.y - p.y);
  const lb = Math.hypot(b.x - p.x, b.y - p.y);
  if (la === 0 || lb === 0) return;
  const turn = (index: number, len: number, ux: number, uy: number) => {
    points[index] = { ...points[index], x: clean(p.x + ux * len), y: clean(p.y + uy * len) };
  };
  if (!on(a) && !on(b)) {
    let ux = (b.x - p.x) / lb - (a.x - p.x) / la;
    let uy = (b.y - p.y) / lb - (a.y - p.y) / la;
    const len = Math.hypot(ux, uy);
    if (len < 1e-9) return;
    ux /= len;
    uy /= len;
    if (Math.abs(ux) < 0.12) [ux, uy] = [0, Math.sign(uy)];
    else if (Math.abs(uy) < 0.12) [ux, uy] = [Math.sign(ux), 0];
    turn(after, lb, ux, uy);
    turn(before, la, -ux, -uy);
  } else if (on(a)) turn(after, lb, (p.x - a.x) / la, (p.y - a.y) / la);
  else turn(before, la, (p.x - b.x) / lb, (p.y - b.y) / lb);
}

export function toggleSmooth(g: GlyphRecord, refs: readonly { readonly contour: number; readonly point: number }[]): GlyphRecord {
  const able = refs.filter(({ contour, point }) => {
    const c = g.contours[contour];
    const p = c?.points[point];
    if (!p || !on(p)) return false;
    const { before, after } = neighbours(c, point);
    return before !== null && after !== null && (!on(c.points[before]) || !on(c.points[after]));
  });
  if (able.length === 0) return g;
  const smooth = !able.every(({ contour, point }) => g.contours[contour].points[point].smooth);
  const contours = g.contours.slice();
  for (const { contour, point } of able) {
    const c = contours[contour];
    const points = c.points.slice();
    points[point] = { ...points[point], smooth };
    const { before, after } = neighbours(c, point);
    if (smooth) alignHandles(points, point, before!, after!);
    contours[contour] = { ...c, points };
  }
  return { ...g, contours };
}

const isExtreme = (t: number) => t > 0.02 && t < 0.98;

export function addExtremes(g: GlyphRecord, which: ReadonlySet<number> | null): GlyphRecord {
  return mapContours(g, which, (c) => {
    let changed = false;
    const next = rebuild(c, (s) => {
      const keep = [...s.controls.map((i) => c.points[i]), c.points[s.end]];
      const pieces = piecesOf(c, s);
      if (pieces.length === 0 || pieces[0].length === 2) return keep;
      const out: Point[] = [];
      const cuts = pieces.map((b) => (b.length === 4 ? cubicExtremes(b) : quadExtremes(b)).filter(isExtreme));
      let split = false;
      pieces.forEach((b, k) => {
        const ts = cuts[k];
        if (k > 0 && (ts.length > 0 || cuts[k - 1].length > 0)) out.push(joint(b[0]));
        let rest = b;
        let used = 0;
        for (const t of ts) {
          const [head, tail] = splitBez(rest, (t - used) / (1 - used));
          for (const p of head.slice(1, -1)) out.push({ x: clean(p[0]), y: clean(p[1]), type: "offcurve", smooth: false });
          const e = head[head.length - 1];
          out.push({ x: clean(e[0]), y: clean(e[1]), type: b.length === 4 ? "curve" : "qcurve", smooth: true });
          rest = tail;
          used = t;
          split = true;
        }
        const control = pieces.length > 1 && ts.length === 0 ? [c.points[s.controls[k]]] : rest.slice(1, -1).map((p): Point => ({ x: clean(p[0]), y: clean(p[1]), type: "offcurve", smooth: false }));
        out.push(...(pieces.length === 1 && ts.length === 0 ? s.controls.map((i) => c.points[i]) : control));
        if (k === pieces.length - 1) out.push(c.points[s.end]);
      });
      if (!split) return keep;
      changed = true;
      return out;
    });
    return changed ? next : c;
  });
}

export function roundCoordinates(g: GlyphRecord, which: ReadonlySet<number> | null): GlyphRecord {
  const rounded = mapContours(g, which, (c) => {
    if (c.points.every((p) => Number.isInteger(p.x) && Number.isInteger(p.y))) return c;
    return { ...c, points: c.points.map((p) => (Number.isInteger(p.x) && Number.isInteger(p.y) ? p : { ...p, x: clean(p.x), y: clean(p.y) })) };
  });
  if (which) return rounded;
  const anchors = rounded.anchors.every((a) => Number.isInteger(a.x) && Number.isInteger(a.y)) ? rounded.anchors : rounded.anchors.map((a) => ({ ...a, x: clean(a.x), y: clean(a.y) }));
  const width = Number.isInteger(rounded.width) ? rounded.width : clean(rounded.width);
  return anchors === rounded.anchors && width === rounded.width ? rounded : { ...rounded, anchors, width };
}

function straight(a: Point, h1: Point, h2: Point, b: Point): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return false;
  const off = (p: Point) => Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / len;
  const along = (p: Point) => ((p.x - a.x) * dx + (p.y - a.y) * dy) / (len * len);
  return off(h1) < 0.5 && off(h2) < 0.5 && [h1, h2].every((p) => along(p) >= -0.001 && along(p) <= 1.001);
}

export function tidyPaths(g: GlyphRecord, which: ReadonlySet<number> | null): GlyphRecord {
  return mapContours(g, which, (c) => {
    let changed = false;
    let next = rebuild(c, (s) => {
      const end = c.points[s.end];
      const controls = s.controls.map((i) => c.points[i]);
      if (controls.length === 2 && end.type === "curve" && straight(c.points[s.start], controls[0], controls[1], end)) {
        changed = true;
        return [{ ...end, type: "line", smooth: false } as Point];
      }
      return [...controls, end];
    });
    for (;;) {
      const pts = next.points;
      const n = pts.length;
      const open = pts[0]?.type === "move";
      const drop = pts.findIndex((p, i) => {
        if (n <= 3 || p.type !== "line") return false;
        const before = pts[(i - 1 + n) % n];
        if (before.type === "offcurve") return false;
        if (p.x === before.x && p.y === before.y && !(open && i === 0)) return true;
        if (open && i === n - 1) return false;
        const after = pts[(i + 1) % n];
        if (after.type !== "line") return false;
        const cross = (p.x - before.x) * (after.y - p.y) - (p.y - before.y) * (after.x - p.x);
        return cross === 0 && (p.x - before.x) * (after.x - p.x) + (p.y - before.y) * (after.y - p.y) > 0;
      });
      if (drop < 0) break;
      next = { ...next, points: pts.filter((_, i) => i !== drop) };
      changed = true;
    }
    return changed ? next : c;
  });
}
