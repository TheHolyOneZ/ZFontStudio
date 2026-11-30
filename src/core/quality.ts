import type { Contour, GlyphRecord, Point } from "./document/model.ts";
import { reverseContour } from "./components.ts";

export type IssueKind = "open" | "duplicate" | "direction" | "extreme" | "tiny" | "kink" | "slanted";

export interface Issue {
  readonly kind: IssueKind;
  readonly contour: number;
  readonly point: number;
  readonly x: number;
  readonly y: number;
}

export const ISSUE_KINDS: readonly IssueKind[] = ["open", "duplicate", "direction", "extreme", "tiny", "kink", "slanted"];

const DUPLICATE = 0.5;
const TINY = 2;
const KINK_DEGREES = 0.5;
const SLANT_DEGREES = 2;
const EXTREME_MARGIN = 0.5;

interface Segment {
  readonly from: number;
  readonly to: number;
  readonly handles: readonly number[];
}

function segments(c: Contour): Segment[] {
  const pts = c.points;
  const n = pts.length;
  const open = pts[0]?.type === "move";
  const ons = pts.map((p, i) => (p.type !== "offcurve" ? i : -1)).filter((i) => i >= 0);
  if (ons.length === 0) return [];
  const out: Segment[] = [];
  const count = open ? ons.length - 1 : ons.length;
  for (let k = 0; k < count; k++) {
    const from = ons[k];
    const to = ons[(k + 1) % ons.length];
    const handles: number[] = [];
    for (let i = (from + 1) % n; i !== to; i = (i + 1) % n) handles.push(i);
    out.push({ from, to, handles });
  }
  return out;
}

export function contourPolygon(c: Contour): [number, number][] {
  const pts = c.points;
  const out: [number, number][] = [];
  for (const s of segments(c)) {
    const a = pts[s.from];
    const b = pts[s.to];
    if (s.handles.length === 2 && pts[s.to].type === "curve") {
      const [h1, h2] = [pts[s.handles[0]], pts[s.handles[1]]];
      for (let i = 0; i < 8; i++) {
        const t = i / 8;
        const u = 1 - t;
        out.push([u * u * u * a.x + 3 * u * u * t * h1.x + 3 * u * t * t * h2.x + t * t * t * b.x, u * u * u * a.y + 3 * u * u * t * h1.y + 3 * u * t * t * h2.y + t * t * t * b.y]);
      }
    } else if (s.handles.length > 0 && pts[s.to].type === "qcurve") {
      const hs = s.handles.map((h) => pts[h]);
      let start: { x: number; y: number } = a;
      hs.forEach((c, k) => {
        const end = k + 1 < hs.length ? { x: (c.x + hs[k + 1].x) / 2, y: (c.y + hs[k + 1].y) / 2 } : b;
        for (let i = 0; i < 8; i++) {
          const t = i / 8;
          const u = 1 - t;
          out.push([u * u * start.x + 2 * u * t * c.x + t * t * end.x, u * u * start.y + 2 * u * t * c.y + t * t * end.y]);
        }
        start = end;
      });
    } else {
      out.push([a.x, a.y]);
      for (const h of s.handles) out.push([pts[h].x, pts[h].y]);
    }
  }
  if (out.length === 0) for (const p of pts) out.push([p.x, p.y]);
  return out;
}

export function signedArea(poly: readonly (readonly [number, number])[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i];
    const [x1, y1] = poly[(i + 1) % poly.length];
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
}

function inside(poly: readonly (readonly [number, number])[], x: number, y: number): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

type Poly = readonly (readonly [number, number])[];

function orient(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  return Math.sign((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
}

function crosses(a: Poly, b: Poly): boolean {
  for (let i = 0; i < a.length; i++) {
    const [ax, ay] = a[i];
    const [bx, by] = a[(i + 1) % a.length];
    for (let j = 0; j < b.length; j++) {
      const [cx, cy] = b[j];
      const [dx, dy] = b[(j + 1) % b.length];
      if (Math.max(ax, bx) < Math.min(cx, dx) || Math.max(cx, dx) < Math.min(ax, bx) || Math.max(ay, by) < Math.min(cy, dy) || Math.max(cy, dy) < Math.min(ay, by)) continue;
      const o1 = orient(ax, ay, bx, by, cx, cy);
      const o2 = orient(ax, ay, bx, by, dx, dy);
      const o3 = orient(cx, cy, dx, dy, ax, ay);
      const o4 = orient(cx, cy, dx, dy, bx, by);
      if (o1 * o2 < 0 && o3 * o4 < 0) return true;
    }
  }
  return false;
}

function nestedIn(inner: Poly, outer: Poly): boolean {
  return inner.every(([x, y]) => inside(outer, x, y)) && !crosses(inner, outer);
}

function angleOff(dx: number, dy: number): number | null {
  if (dx === 0 || dy === 0) return null;
  const deg = (Math.atan2(Math.abs(dy), Math.abs(dx)) * 180) / Math.PI;
  const off = Math.min(deg, 90 - deg);
  return off;
}

function cubicExtremes(p0: number, p1: number, p2: number, p3: number): number[] {
  const a = -p0 + 3 * p1 - 3 * p2 + p3;
  const b = 2 * (p0 - 2 * p1 + p2);
  const c = p1 - p0;
  const ts: number[] = [];
  if (Math.abs(a) < 1e-9) {
    if (Math.abs(b) > 1e-9) ts.push(-c / b);
  } else {
    const d = b * b - 4 * a * c;
    if (d >= 0) {
      const s = Math.sqrt(d);
      ts.push((-b + s) / (2 * a), (-b - s) / (2 * a));
    }
  }
  return ts.filter((t) => t > 0.001 && t < 0.999);
}

const at = (p0: number, p1: number, p2: number, p3: number, t: number) => {
  const u = 1 - t;
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
};

export function wrongDirections(glyph: GlyphRecord): number[] {
  const closed = glyph.contours.map((c, i) => ({ c, i })).filter(({ c }) => c.points.length > 2 && c.points[0].type !== "move");
  if (closed.length === 0) return [];
  const polys = closed.map(({ c }) => contourPolygon(c));
  const areas = polys.map(signedArea);
  const out: number[] = [];
  closed.forEach(({ i }, k) => {
    const area = areas[k];
    if (Math.abs(area) < 1e-6) return;
    let depth = 0;
    polys.forEach((poly, j) => {
      if (j !== k && Math.abs(areas[j]) > Math.abs(area) && nestedIn(polys[k], poly)) depth++;
    });
    if (area > 0 !== (depth % 2 === 0)) out.push(i);
  });
  return out;
}

function direction(glyph: GlyphRecord, push: (i: Issue) => void) {
  for (const i of wrongDirections(glyph)) {
    const c = glyph.contours[i];
    const probe = c.points.find((p) => p.type !== "offcurve") ?? c.points[0];
    push({ kind: "direction", contour: i, point: c.points.indexOf(probe), x: probe.x, y: probe.y });
  }
}

export function correctDirections(glyph: GlyphRecord): GlyphRecord {
  const wrong = new Set(wrongDirections(glyph));
  if (wrong.size === 0) return glyph;
  return { ...glyph, contours: glyph.contours.map((c, i) => (wrong.has(i) ? reverseContour(c) : c)) };
}

export function flipContours(glyph: GlyphRecord, which: ReadonlySet<number> | null, axis: "x" | "y"): GlyphRecord {
  const chosen = (i: number) => which === null || which.has(i);
  const pts = glyph.contours.flatMap((c, i) => (chosen(i) ? c.points : []));
  if (pts.length === 0 && which !== null) return glyph;
  const key = axis === "x" ? "x" : "y";
  const values = pts.map((p) => p[key]);
  const center = values.length > 0 ? (Math.min(...values) + Math.max(...values)) / 2 : axis === "x" ? glyph.width / 2 : 0;
  const mirror = (v: number) => {
    const r = Math.round(2 * center - v);
    return Object.is(r, -0) ? 0 : r;
  };
  const contours = glyph.contours.map((c, i) => (chosen(i) ? reverseContour({ ...c, points: c.points.map((p) => ({ ...p, [key]: mirror(p[key]) })) }) : c));
  if (which !== null) return { ...glyph, contours };
  const components = glyph.components.map((comp) => {
    const [a, b, cc, d, e, f] = comp.transform;
    const neg = (v: number) => (v === 0 ? 0 : -v);
    const t = axis === "x" ? ([neg(a), b, neg(cc), d, 2 * center - e, f] as const) : ([a, neg(b), cc, neg(d), e, 2 * center - f] as const);
    return { ...comp, transform: t };
  });
  const anchors = glyph.anchors.map((an) => ({ ...an, [key]: mirror(an[key]) }));
  return { ...glyph, contours, components, anchors };
}

export function outlineIssues(glyph: GlyphRecord): Issue[] {
  const out: Issue[] = [];
  const push = (i: Issue) => out.push(i);
  glyph.contours.forEach((c, ci) => {
    const pts = c.points;
    const n = pts.length;
    if (n === 0) return;
    const p = (i: number): Point => pts[(i + n) % n];
    if (pts[0].type === "move") {
      push({ kind: "open", contour: ci, point: 0, x: pts[0].x, y: pts[0].y });
      push({ kind: "open", contour: ci, point: n - 1, x: pts[n - 1].x, y: pts[n - 1].y });
    }
    for (const s of segments(c)) {
      const a = pts[s.from];
      const b = pts[s.to];
      const chord = Math.hypot(b.x - a.x, b.y - a.y);
      const handles = s.handles.map((h) => pts[h]);
      if (chord < DUPLICATE && handles.every((h) => Math.hypot(h.x - a.x, h.y - a.y) < DUPLICATE)) {
        push({ kind: "duplicate", contour: ci, point: s.to, x: b.x, y: b.y });
        continue;
      }
      const length = handles.length === 0 ? chord : handles.reduce((sum, h, k) => sum + Math.hypot(h.x - (k ? handles[k - 1].x : a.x), h.y - (k ? handles[k - 1].y : a.y)), 0) + Math.hypot(b.x - handles[handles.length - 1].x, b.y - handles[handles.length - 1].y);
      if (length < TINY) push({ kind: "tiny", contour: ci, point: s.to, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      if (handles.length === 0) {
        const off = angleOff(b.x - a.x, b.y - a.y);
        if (off !== null && off > 0 && off < SLANT_DEGREES && chord >= TINY) push({ kind: "slanted", contour: ci, point: s.to, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      }
      if (handles.length === 2 && b.type === "curve") {
        const [h1, h2] = handles;
        const xs = [a.x, h1.x, h2.x, b.x] as const;
        const ys = [a.y, h1.y, h2.y, b.y] as const;
        for (const [vals, other, axis] of [
          [xs, ys, "x"],
          [ys, xs, "y"],
        ] as const) {
          for (const t of cubicExtremes(vals[0], vals[1], vals[2], vals[3])) {
            const v = at(vals[0], vals[1], vals[2], vals[3], t);
            const lo = Math.min(vals[0], vals[3]);
            const hi = Math.max(vals[0], vals[3]);
            if (v < lo - EXTREME_MARGIN || v > hi + EXTREME_MARGIN) {
              const o = at(other[0], other[1], other[2], other[3], t);
              push({ kind: "extreme", contour: ci, point: s.from, x: axis === "x" ? v : o, y: axis === "x" ? o : v });
            }
          }
        }
        for (const [h, anchor, idx] of [
          [h1, a, s.handles[0]],
          [h2, b, s.handles[1]],
        ] as const) {
          const off = angleOff(h.x - anchor.x, h.y - anchor.y);
          if (off !== null && off > 0 && off < SLANT_DEGREES && Math.hypot(h.x - anchor.x, h.y - anchor.y) >= TINY) push({ kind: "slanted", contour: ci, point: idx, x: h.x, y: h.y });
        }
      }
    }
    pts.forEach((pt, i) => {
      if (!pt.smooth || pt.type === "offcurve") return;
      if (pts[0].type === "move" && (i === 0 || i === n - 1)) return;
      const before = p(i - 1);
      const after = p(i + 1);
      const v1 = [pt.x - before.x, pt.y - before.y];
      const v2 = [after.x - pt.x, after.y - pt.y];
      const l1 = Math.hypot(v1[0], v1[1]);
      const l2 = Math.hypot(v2[0], v2[1]);
      if (l1 < 1e-9 || l2 < 1e-9) return;
      const cross = (v1[0] * v2[1] - v1[1] * v2[0]) / (l1 * l2);
      const dot = (v1[0] * v2[0] + v1[1] * v2[1]) / (l1 * l2);
      const deg = (Math.atan2(Math.abs(cross), dot) * 180) / Math.PI;
      if (deg > KINK_DEGREES) push({ kind: "kink", contour: ci, point: i, x: pt.x, y: pt.y });
    });
  });
  direction(glyph, push);
  return out;
}
