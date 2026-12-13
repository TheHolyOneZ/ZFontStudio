import { reverseContour } from "./components.ts";
import { contourPolygon } from "./quality.ts";
import type { Anchor, Contour, GlyphRecord, Point, Transform } from "./document/model.ts";

export type CompatKind = "missing" | "contours" | "points" | "pointTypes" | "openClosed" | "components" | "anchors" | "direction" | "startPoint" | "contourOrder";

export interface CompatProblem {
  readonly kind: CompatKind;
  readonly master: number;
  readonly contour?: number;
  readonly fix?: CompatFix;
}

export type CompatFix = { readonly kind: "rotate"; readonly contour: number; readonly by: number } | { readonly kind: "reorder"; readonly order: readonly number[] } | { readonly kind: "reverse"; readonly contour: number };

const BLOCKING: ReadonlySet<CompatKind> = new Set(["contours", "points", "pointTypes", "openClosed", "components"]);
const NOTES: ReadonlySet<CompatKind> = new Set(["missing"]);

export const isBlocking = (p: CompatProblem) => BLOCKING.has(p.kind);
export const isNote = (p: CompatProblem) => NOTES.has(p.kind);

export function canonicalContour(c: Contour): Contour {
  if (c.points.length === 0 || c.points[0].type === "move" || c.points[0].type !== "offcurve") return c;
  const first = c.points.findIndex((p) => p.type !== "offcurve");
  return first <= 0 ? c : { ...c, points: [...c.points.slice(first), ...c.points.slice(0, first)] };
}

export function canonicalGlyph(g: GlyphRecord): GlyphRecord {
  return g.contours.some((c) => canonicalContour(c) !== c) ? { ...g, contours: g.contours.map(canonicalContour) } : g;
}

function selfIntersects(c: Contour): boolean {
  const poly = contourPolygon(c);
  const n = poly.length;
  const orient = (a: number[], b: number[], p: number[]) => Math.sign((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const p = poly[j];
      const q = poly[(j + 1) % n];
      if (orient(a, b, p) * orient(a, b, q) < 0 && orient(p, q, a) * orient(p, q, b) < 0) return true;
    }
  }
  return false;
}

const onCurve = (p: Point) => p.type !== "offcurve";
const isOpen = (c: Contour) => c.points[0]?.type === "move";
const pattern = (c: Contour) => c.points.map((p) => (onCurve(p) ? (p.type === "qcurve" ? "q" : "o") : "x")).join("");

function signedArea(c: Contour): number {
  let a = 0;
  const pts = c.points;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

interface Shape {
  readonly cx: number;
  readonly cy: number;
  readonly scale: number;
}

function shapeOf(points: readonly Point[]): Shape {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of points) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, scale: Math.hypot(x1 - x0, y1 - y0) || 1 };
}

function rotationCost(a: readonly Point[], b: readonly Point[], by: number): number {
  const sa = shapeOf(a);
  const sb = shapeOf(b);
  let cost = 0;
  const n = a.length;
  for (let i = 0; i < n; i++) {
    const p = a[i];
    const q = b[(i + by) % n];
    const dx = (p.x - sa.cx) / sa.scale - (q.x - sb.cx) / sb.scale;
    const dy = (p.y - sa.cy) / sa.scale - (q.y - sb.cy) / sb.scale;
    cost += dx * dx + dy * dy;
  }
  return cost / n;
}

export function alignRotation(reference: Contour, other: Contour): number | null {
  const n = reference.points.length;
  if (n < 2 || other.points.length !== n || isOpen(reference) || isOpen(other)) return null;
  const want = pattern(reference);
  const doubled = pattern(other).repeat(2);
  let best: { by: number; cost: number } | null = null;
  for (let by = 1; by < n; by++) {
    if (doubled.slice(by, by + n) !== want) continue;
    const cost = rotationCost(reference.points, other.points, by);
    if (!best || cost < best.cost) best = { by, cost };
  }
  return best ? best.by : null;
}

export function bestRotation(reference: Contour, other: Contour): { by: number; gain: number } | null {
  const n = reference.points.length;
  if (n < 3 || other.points.length !== n || isOpen(reference) || isOpen(other)) return null;
  const want = pattern(reference);
  const doubled = pattern(other).repeat(2);
  const here = rotationCost(reference.points, other.points, 0);
  let best = { by: 0, cost: here };
  for (let by = 1; by < n; by++) {
    if (doubled.slice(by, by + n) !== want) continue;
    const cost = rotationCost(reference.points, other.points, by);
    if (cost < best.cost) best = { by, cost };
  }
  if (best.by === 0 || here === 0) return null;
  return { by: best.by, gain: best.cost / here };
}

function footprint(c: Contour, frame: Shape): [number, number, number] {
  const own = shapeOf(c.points);
  let x = 0;
  let y = 0;
  for (const p of c.points) {
    x += p.x;
    y += p.y;
  }
  const n = c.points.length || 1;
  return [(x / n - frame.cx) / frame.scale, (y / n - frame.cy) / frame.scale, own.scale / frame.scale];
}

function contourOrder(reference: GlyphRecord, other: GlyphRecord): number[] | null {
  const n = reference.contours.length;
  if (n < 2 || n > 8) return null;
  const fa = shapeOf(reference.contours.flatMap((c) => c.points));
  const fb = shapeOf(other.contours.flatMap((c) => c.points));
  const ca = reference.contours.map((c) => footprint(c, fa));
  const cb = other.contours.map((c) => footprint(c, fb));
  const fits = (i: number, j: number) => pattern(reference.contours[i]) === pattern(other.contours[j]) && isOpen(reference.contours[i]) === isOpen(other.contours[j]);
  const dist = (i: number, j: number) => (ca[i][0] - cb[j][0]) ** 2 + (ca[i][1] - cb[j][1]) ** 2 + (ca[i][2] - cb[j][2]) ** 2;
  let best: { order: number[]; cost: number } | null = null;
  const used = new Array<boolean>(n).fill(false);
  const order: number[] = [];
  const walk = (i: number, cost: number) => {
    if (best && cost >= best.cost) return;
    if (i === n) {
      best = { order: [...order], cost };
      return;
    }
    for (let j = 0; j < n; j++) {
      if (used[j] || !fits(i, j)) continue;
      used[j] = true;
      order.push(j);
      walk(i + 1, cost + dist(i, j));
      order.pop();
      used[j] = false;
    }
  };
  walk(0, 0);
  const found = best as { order: number[]; cost: number } | null;
  if (!found || found.order.every((j, i) => i === j)) return null;
  const identity = reference.contours.reduce((sum, _c, i) => sum + dist(i, i), 0);
  return identity > 0.002 && found.cost < identity * 0.5 ? found.order : null;
}

export function compatibility(input: readonly (GlyphRecord | undefined)[], reference = input.findIndex((g) => g !== undefined)): CompatProblem[] {
  const glyphs = input.map((g) => g && canonicalGlyph(g));
  const refIndex = glyphs[reference] ? reference : glyphs.findIndex((g) => g !== undefined);
  if (refIndex < 0) return [];
  const ref = glyphs[refIndex]!;
  const out: CompatProblem[] = [];
  glyphs.forEach((g, master) => {
    if (master === refIndex) return;
    if (!g) {
      out.push({ kind: "missing", master });
      return;
    }
    if (g.components.map((c) => c.base).join("\u0000") !== ref.components.map((c) => c.base).join("\u0000")) out.push({ kind: "components", master });
    const names = (list: readonly Anchor[]) => list.map((a) => a.name).sort().join("\u0000");
    if (names(g.anchors) !== names(ref.anchors)) out.push({ kind: "anchors", master });
    if (g.contours.length !== ref.contours.length) {
      out.push({ kind: "contours", master });
      return;
    }
    let structural = false;
    g.contours.forEach((c, i) => {
      const r = ref.contours[i];
      if (isOpen(c) !== isOpen(r)) {
        out.push({ kind: "openClosed", master, contour: i });
        structural = true;
      } else if (c.points.length !== r.points.length) {
        out.push({ kind: "points", master, contour: i });
        structural = true;
      } else if (pattern(c) !== pattern(r)) {
        const by = alignRotation(r, c);
        out.push(by === null ? { kind: "pointTypes", master, contour: i } : { kind: "pointTypes", master, contour: i, fix: { kind: "rotate", contour: i, by } });
        structural = true;
      }
    });
    if (structural) {
      const order = contourOrder(ref, g);
      if (order) out.push({ kind: "contourOrder", master, fix: { kind: "reorder", order } });
      return;
    }
    const order = contourOrder(ref, g);
    if (order) {
      out.push({ kind: "contourOrder", master, fix: { kind: "reorder", order } });
      return;
    }
    g.contours.forEach((c, i) => {
      const r = ref.contours[i];
      const flipped = !isOpen(c) && signedArea(c) !== 0 && signedArea(r) !== 0 && Math.sign(signedArea(c)) !== Math.sign(signedArea(r));
      if (flipped && !selfIntersects(c) && !selfIntersects(r)) {
        out.push({ kind: "direction", master, contour: i, fix: { kind: "reverse", contour: i } });
        return;
      }
      const rot = bestRotation(r, c);
      if (rot && rot.gain < 0.5) out.push({ kind: "startPoint", master, contour: i, fix: { kind: "rotate", contour: i, by: rot.by } });
    });
  });
  return out;
}

export function applyFix(original: GlyphRecord, fix: CompatFix): GlyphRecord {
  const g = canonicalGlyph(original);
  switch (fix.kind) {
    case "rotate":
      return {
        ...g,
        contours: g.contours.map((c, i) => (i === fix.contour ? { ...c, points: [...c.points.slice(fix.by), ...c.points.slice(0, fix.by)] } : c)),
      };
    case "reorder":
      return { ...g, contours: fix.order.map((j) => g.contours[j]) };
    case "reverse":
      return { ...g, contours: g.contours.map((c, i) => (i === fix.contour ? reverseContour(c) : c)) };
  }
}

const mix = (values: readonly number[], weights: readonly number[]) => {
  let v = 0;
  for (let i = 0; i < values.length; i++) if (weights[i]) v += values[i] * weights[i];
  return v;
};

export function interpolateGlyph(input: readonly GlyphRecord[], weights: readonly number[], reference = 0): GlyphRecord | null {
  if (input.length === 0 || input.length !== weights.length || !input[reference]) return null;
  const glyphs = input.map(canonicalGlyph);
  if (compatibility(glyphs, reference).some(isBlocking)) return null;
  const ref = glyphs[reference];
  const anchors = ref.anchors.filter((a) => glyphs.every((g) => g.anchors.some((b) => b.name === a.name)));
  return {
    ...ref,
    width: mix(glyphs.map((g) => g.width), weights),
    height: mix(glyphs.map((g) => g.height), weights),
    contours: ref.contours.map((c, ci) => ({
      ...c,
      points: c.points.map((p, pi) => ({
        ...p,
        x: mix(glyphs.map((g) => g.contours[ci].points[pi].x), weights),
        y: mix(glyphs.map((g) => g.contours[ci].points[pi].y), weights),
      })),
    })),
    components: ref.components.map((comp, k) => {
      const t = (i: number) => mix(glyphs.map((g) => g.components[k].transform[i]), weights);
      const transform: Transform = [t(0), t(1), t(2), t(3), t(4), t(5)];
      return { ...comp, transform };
    }),
    anchors: anchors.map((a) => {
      const all = glyphs.map((g) => g.anchors.find((b) => b.name === a.name)!);
      return { ...a, x: mix(all.map((b) => b.x), weights), y: mix(all.map((b) => b.y), weights) };
    }),
  };
}
