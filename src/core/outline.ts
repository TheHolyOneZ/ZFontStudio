import type { Contour, GlyphRecord, Point, Transform } from "./document/model.ts";

export type PathCommand =
  | readonly ["M", number, number]
  | readonly ["L", number, number]
  | readonly ["Q", number, number, number, number]
  | readonly ["C", number, number, number, number, number, number]
  | readonly ["Z"];

export interface Box {
  readonly xMin: number;
  readonly yMin: number;
  readonly xMax: number;
  readonly yMax: number;
}

export type GlyphLookup = (name: string) => GlyphRecord | undefined;

export const IDENTITY: Transform = [1, 0, 0, 1, 0, 0];
export const MAX_COMPONENT_DEPTH = 16;

const mid = (a: Point, b: Point): [number, number] => [(a.x + b.x) / 2, (a.y + b.y) / 2];

export function contourCommands(contour: Contour): PathCommand[] {
  const pts = contour.points;
  const n = pts.length;
  if (n === 0) return [];
  const out: PathCommand[] = [];
  const open = pts[0].type === "move";
  const start = pts.findIndex((p) => p.type !== "offcurve");
  if (start < 0) {
    const mids = pts.map((p, i) => mid(p, pts[(i + 1) % n]));
    out.push(["M", mids[n - 1][0], mids[n - 1][1]]);
    pts.forEach((p, i) => out.push(["Q", p.x, p.y, mids[i][0], mids[i][1]]));
    out.push(["Z"]);
    return out;
  }
  out.push(["M", pts[start].x, pts[start].y]);
  let pending: Point[] = [];
  const steps = open ? n - 1 : n;
  for (let k = 1; k <= steps; k++) {
    const p = pts[(start + k) % n];
    if (p.type === "offcurve") {
      pending.push(p);
      continue;
    }
    if (p.type === "curve") {
      if (pending.length === 0) out.push(["L", p.x, p.y]);
      else if (pending.length === 1) out.push(["Q", pending[0].x, pending[0].y, p.x, p.y]);
      else {
        const [a, b] = [pending[pending.length - 2], pending[pending.length - 1]];
        if (pending.length > 2) for (const extra of pending.slice(0, -2)) out.push(["L", extra.x, extra.y]);
        out.push(["C", a.x, a.y, b.x, b.y, p.x, p.y]);
      }
    } else if (p.type === "qcurve") {
      if (pending.length === 0) out.push(["L", p.x, p.y]);
      for (let w = 0; w < pending.length; w++) {
        const end = w + 1 < pending.length ? mid(pending[w], pending[w + 1]) : [p.x, p.y];
        out.push(["Q", pending[w].x, pending[w].y, end[0], end[1]]);
      }
    } else {
      for (const extra of pending) out.push(["L", extra.x, extra.y]);
      out.push(["L", p.x, p.y]);
    }
    pending = [];
  }
  if (!open) out.push(["Z"]);
  return out;
}

export function contourBounds(contour: Contour): [number, number, number, number] | null {
  if (contour.points.length === 0) return null;
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of contour.points) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return [x0, y0, x1, y1];
}

export function compose(outer: Transform, inner: Transform): Transform {
  const [a, b, c, d, e, f] = outer;
  const [a2, b2, c2, d2, e2, f2] = inner;
  return [a * a2 + c * b2, b * a2 + d * b2, a * c2 + c * d2, b * c2 + d * d2, a * e2 + c * f2 + e, b * e2 + d * f2 + f];
}

export function applyTransform(t: Transform, x: number, y: number): [number, number] {
  return [t[0] * x + t[2] * y + t[4], t[1] * x + t[3] * y + t[5]];
}

function transformCommand(t: Transform, cmd: PathCommand): PathCommand {
  switch (cmd[0]) {
    case "M":
    case "L": {
      const [x, y] = applyTransform(t, cmd[1], cmd[2]);
      return [cmd[0], x, y];
    }
    case "Q": {
      const [x1, y1] = applyTransform(t, cmd[1], cmd[2]);
      const [x, y] = applyTransform(t, cmd[3], cmd[4]);
      return ["Q", x1, y1, x, y];
    }
    case "C": {
      const [x1, y1] = applyTransform(t, cmd[1], cmd[2]);
      const [x2, y2] = applyTransform(t, cmd[3], cmd[4]);
      const [x, y] = applyTransform(t, cmd[5], cmd[6]);
      return ["C", x1, y1, x2, y2, x, y];
    }
    default:
      return cmd;
  }
}

export function glyphCommands(glyph: GlyphRecord, lookup: GlyphLookup, transform: Transform = IDENTITY, depth = 0): PathCommand[] {
  const out: PathCommand[] = [];
  const plain = transform === IDENTITY;
  for (const c of glyph.contours) {
    for (const cmd of contourCommands(c)) out.push(plain ? cmd : transformCommand(transform, cmd));
  }
  if (depth >= MAX_COMPONENT_DEPTH) return out;
  for (const comp of glyph.components) {
    const base = lookup(comp.base);
    if (base) out.push(...glyphCommands(base, lookup, compose(transform, comp.transform), depth + 1));
  }
  return out;
}

function extremaT(p0: number, p1: number, p2: number, p3: number): number[] {
  const a = -p0 + 3 * p1 - 3 * p2 + p3;
  const b = 2 * (p0 - 2 * p1 + p2);
  const c = p1 - p0;
  const out: number[] = [];
  if (Math.abs(a) < 1e-12) {
    if (Math.abs(b) > 1e-12) out.push(-c / b);
  } else {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const s = Math.sqrt(disc);
      out.push((-b + s) / (2 * a), (-b - s) / (2 * a));
    }
  }
  return out.filter((t) => t > 0 && t < 1);
}

function cubicAt(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const u = 1 - t;
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
}

export function commandsBounds(commands: readonly PathCommand[]): Box | null {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  const add = (x: number, y: number) => {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  };
  let cx = 0;
  let cy = 0;
  for (const cmd of commands) {
    switch (cmd[0]) {
      case "M":
      case "L":
        add(cmd[1], cmd[2]);
        [cx, cy] = [cmd[1], cmd[2]];
        break;
      case "Q": {
        const [qx, qy, x, y] = [cmd[1], cmd[2], cmd[3], cmd[4]];
        const [ax, ay] = [cx + (2 / 3) * (qx - cx), cy + (2 / 3) * (qy - cy)];
        const [bx, by] = [x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y)];
        add(x, y);
        for (const t of extremaT(cx, ax, bx, x)) add(cubicAt(cx, ax, bx, x, t), cubicAt(cy, ay, by, y, t));
        for (const t of extremaT(cy, ay, by, y)) add(cubicAt(cx, ax, bx, x, t), cubicAt(cy, ay, by, y, t));
        [cx, cy] = [x, y];
        break;
      }
      case "C": {
        const [ax, ay, bx, by, x, y] = [cmd[1], cmd[2], cmd[3], cmd[4], cmd[5], cmd[6]];
        add(x, y);
        for (const t of extremaT(cx, ax, bx, x)) add(cubicAt(cx, ax, bx, x, t), cubicAt(cy, ay, by, y, t));
        for (const t of extremaT(cy, ay, by, y)) add(cubicAt(cx, ax, bx, x, t), cubicAt(cy, ay, by, y, t));
        [cx, cy] = [x, y];
        break;
      }
      default:
        break;
    }
  }
  return x0 === Infinity ? null : { xMin: x0, yMin: y0, xMax: x1, yMax: y1 };
}

export function glyphBounds(glyph: GlyphRecord, lookup: GlyphLookup): Box | null {
  return commandsBounds(glyphCommands(glyph, lookup));
}

export interface Sidebearings {
  readonly left: number;
  readonly right: number;
}

export function sidebearings(glyph: GlyphRecord, bounds: Box | null): Sidebearings | null {
  return bounds ? { left: bounds.xMin, right: glyph.width - bounds.xMax } : null;
}

export function shiftGlyph(glyph: GlyphRecord, dx: number, dy = 0): GlyphRecord {
  if (dx === 0 && dy === 0) return glyph;
  return {
    ...glyph,
    contours: glyph.contours.map((c) => ({ ...c, points: c.points.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })) })),
    components: glyph.components.map((c) => ({ ...c, transform: [c.transform[0], c.transform[1], c.transform[2], c.transform[3], c.transform[4] + dx, c.transform[5] + dy] as Transform })),
    anchors: glyph.anchors.map((a) => ({ ...a, x: a.x + dx, y: a.y + dy })),
    guidelines: glyph.guidelines.map((g) => ({ ...g, ...(g.x !== undefined ? { x: g.x + dx } : {}), ...(g.y !== undefined ? { y: g.y + dy } : {}) })),
  };
}

export function withLeftSidebearing(glyph: GlyphRecord, bounds: Box | null, value: number): GlyphRecord {
  if (!bounds) return glyph;
  const dx = Math.round(value - bounds.xMin);
  return dx === 0 ? glyph : { ...shiftGlyph(glyph, dx), width: glyph.width + dx };
}

export function withRightSidebearing(glyph: GlyphRecord, bounds: Box | null, value: number): GlyphRecord {
  if (!bounds) return glyph;
  const width = Math.round(bounds.xMax + value);
  return width === glyph.width ? glyph : { ...glyph, width };
}
