import { moveComponent, movePoint, reverseContour, type Anchor, type Box, type Component, type Contour, type GlyphRecord, type Point, type Transform } from "../../core/api.ts";

export interface PointRef {
  readonly contour: number;
  readonly point: number;
}

export type Selection = ReadonlySet<string>;

export const refId = (contour: number, point: number) => `${contour}:${point}`;
export const anchorId = (index: number) => `a:${index}`;
export const componentId = (index: number) => `k:${index}`;

export function itemsOf(selection: Selection, prefix: "a" | "k"): Set<number> {
  const out = new Set<number>();
  for (const id of selection) if (id.startsWith(`${prefix}:`)) out.add(Number(id.slice(2)));
  return out;
}

export function pointCount(selection: Selection): number {
  let n = 0;
  for (const id of selection) if (!id.startsWith("a:") && !id.startsWith("k:")) n++;
  return n;
}

export function parseRef(id: string): PointRef {
  const [c, p] = id.split(":");
  return { contour: Number(c), point: Number(p) };
}

export const isOn = (p: Point) => p.type !== "offcurve";

export function isOpen(c: Contour): boolean {
  return c.points.length > 0 && c.points[0].type === "move";
}

function neighbour(c: Contour, i: number, step: 1 | -1): number | null {
  const n = c.points.length;
  const j = i + step;
  if (isOpen(c) && (j < 0 || j >= n)) return null;
  return ((j % n) + n) % n;
}

export function handlesOf(c: Contour, i: number): number[] {
  const out: number[] = [];
  for (const step of [-1, 1] as const) {
    const j = neighbour(c, i, step);
    if (j !== null && j !== i && c.points[j].type === "offcurve") out.push(j);
  }
  return out;
}

export function anchorOf(c: Contour, i: number): number | null {
  for (const step of [-1, 1] as const) {
    const j = neighbour(c, i, step);
    if (j !== null && isOn(c.points[j])) {
      const back = neighbour(c, j, (step === 1 ? -1 : 1) as 1 | -1);
      if (back === i) return j;
    }
  }
  return null;
}

export function expandSelection(g: GlyphRecord, selection: Selection): Set<string> {
  const moved = new Set(selection);
  for (const id of selection) {
    const { contour, point } = parseRef(id);
    const c = g.contours[contour];
    if (!c || !c.points[point] || !isOn(c.points[point])) continue;
    for (const h of handlesOf(c, point)) moved.add(refId(contour, h));
  }
  return moved;
}

function withPoints(c: Contour, points: Point[]): Contour {
  return { ...c, points };
}

function constrainOpposite(c: Contour, points: Point[], handle: number, moved: Set<number>): void {
  const anchor = anchorOf(c, handle);
  if (anchor === null || !points[anchor].smooth || moved.has(anchor)) return;
  const a = points[anchor];
  const h = points[handle];
  const otherSide = handle === neighbour(c, anchor, -1) ? 1 : -1;
  const other = neighbour(c, anchor, otherSide as 1 | -1);
  if (other === null || other === handle) return;
  const dx = h.x - a.x;
  const dy = h.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return;
  if (points[other].type === "offcurve") {
    if (moved.has(other)) return;
    const o = points[other];
    const keep = Math.hypot(o.x - a.x, o.y - a.y);
    points[other] = { ...o, x: Math.round(a.x - (dx / len) * keep), y: Math.round(a.y - (dy / len) * keep) };
  } else {
    const o = points[other];
    const ux = a.x - o.x;
    const uy = a.y - o.y;
    const ul = Math.hypot(ux, uy);
    if (ul === 0) return;
    const along = (dx * ux + dy * uy) / ul;
    points[handle] = { ...h, x: Math.round(a.x + (ux / ul) * along), y: Math.round(a.y + (uy / ul) * along) };
  }
}

export function moveSelection(g: GlyphRecord, selection: Selection, dx: number, dy: number): GlyphRecord {
  if (selection.size === 0 || (dx === 0 && dy === 0)) return g;
  const moved = expandSelection(g, selection);
  const byContour = new Map<number, Set<number>>();
  for (const id of moved) {
    const { contour, point } = parseRef(id);
    if (!g.contours[contour]?.points[point]) continue;
    let set = byContour.get(contour);
    if (!set) byContour.set(contour, (set = new Set()));
    set.add(point);
  }
  const contours = byContour.size === 0 ? g.contours : g.contours.map((c, ci) => {
    const set = byContour.get(ci);
    if (!set) return c;
    const points = c.points.map((p, pi) => (set.has(pi) ? { ...p, x: p.x + dx, y: p.y + dy } : p));
    for (const pi of set) if (!isOn(c.points[pi])) constrainOpposite(c, points, pi, set);
    return withPoints(c, points);
  });
  const anchors = itemsOf(selection, "a");
  const comps = itemsOf(selection, "k");
  return {
    ...g,
    contours,
    anchors: anchors.size === 0 ? g.anchors : g.anchors.map((a, i) => (anchors.has(i) ? { ...a, x: a.x + dx, y: a.y + dy } : a)),
    components:
      comps.size === 0
        ? g.components
        : g.components.map((c, i) => (comps.has(i) ? { ...c, transform: [c.transform[0], c.transform[1], c.transform[2], c.transform[3], c.transform[4] + dx, c.transform[5] + dy] as const } : c)),
  };
}

export function transformSelection(g: GlyphRecord, selection: Selection, m: Transform): GlyphRecord {
  const moved = expandSelection(g, selection);
  const byContour = new Map<number, Set<number>>();
  for (const id of moved) {
    const { contour, point } = parseRef(id);
    if (!g.contours[contour]?.points[point]) continue;
    let set = byContour.get(contour);
    if (!set) byContour.set(contour, (set = new Set()));
    set.add(point);
  }
  const at = (px: number, py: number) => {
    const [x, y] = movePoint(m, px, py);
    return { x, y };
  };
  const flips = m[0] * m[3] - m[1] * m[2] < 0;
  const contours = g.contours.map((c, ci) => {
    const set = byContour.get(ci);
    if (!set) return c;
    const next = withPoints(c, c.points.map((p, pi) => (set.has(pi) ? { ...p, ...at(p.x, p.y) } : p)));
    return flips && set.size === c.points.length ? reverseContour(next) : next;
  });
  const anchors = itemsOf(selection, "a");
  const comps = itemsOf(selection, "k");
  return {
    ...g,
    contours,
    anchors: anchors.size === 0 ? g.anchors : g.anchors.map((a, i) => (anchors.has(i) ? { ...a, ...at(a.x, a.y) } : a)),
    components: comps.size === 0 ? g.components : g.components.map((c, i) => (comps.has(i) ? { ...c, transform: moveComponent(m, c.transform) } : c)),
  };
}

export function deleteSelection(g: GlyphRecord, selection: Selection): GlyphRecord {
  if (selection.size === 0) return g;
  const drop = new Map<number, Set<number>>();
  for (const id of selection) {
    const { contour, point } = parseRef(id);
    const c = g.contours[contour];
    if (!c?.points[point]) continue;
    let set = drop.get(contour);
    if (!set) drop.set(contour, (set = new Set()));
    set.add(point);
    if (isOn(c.points[point])) for (const h of handlesOf(c, point)) set.add(h);
  }
  const contours: Contour[] = [];
  g.contours.forEach((c, ci) => {
    const set = drop.get(ci);
    if (!set) return void contours.push(c);
    const kept = c.points.filter((_, pi) => !set.has(pi));
    if (kept.filter(isOn).length < 2) return;
    const fixed = normalizeContour(withPoints(c, kept), isOpen(c));
    contours.push(fixed);
  });
  const anchors = itemsOf(selection, "a");
  const comps = itemsOf(selection, "k");
  return {
    ...g,
    contours: drop.size === 0 ? g.contours : contours,
    anchors: anchors.size === 0 ? g.anchors : g.anchors.filter((_, i) => !anchors.has(i)),
    components: comps.size === 0 ? g.components : g.components.filter((_, i) => !comps.has(i)),
  };
}

function offsBefore(pts: readonly Point[], i: number, open: boolean): number {
  const n = pts.length;
  let count = 0;
  for (let k = 1; k < n; k++) {
    const j = i - k;
    if (j < 0 && open) break;
    const p = pts[(j + n) % n];
    if (p.type !== "offcurve") break;
    count++;
  }
  return count;
}

function normalizeContour(c: Contour, open: boolean): Contour {
  const pts = [...c.points];
  if (open) {
    while (pts.length > 0 && pts[0].type === "offcurve") pts.shift();
    while (pts.length > 0 && pts[pts.length - 1].type === "offcurve") pts.pop();
    if (pts.length > 0) pts[0] = { ...pts[0], type: "move", smooth: false };
  }
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (!isOn(p) || p.type === "move") continue;
    const before = offsBefore(pts, i, open);
    if (before === 0 && (p.type === "curve" || p.type === "qcurve")) pts[i] = { ...p, type: "line" };
    else if (before > 0 && p.type === "line") pts[i] = { ...p, type: "curve" };
    else if (before > 2 && p.type === "curve") pts[i] = { ...p, type: "qcurve" };
  }
  const fixed = { ...c, points: pts };
  for (let i = 0; i < pts.length; i++) {
    if (isOn(pts[i]) && pts[i].smooth && handlesOf(fixed, i).length === 0) pts[i] = { ...pts[i], smooth: false };
  }
  return { ...c, points: pts };
}

export function pointsInRect(g: GlyphRecord, x0: number, y0: number, x1: number, y1: number, componentBoxes: readonly (Box | null)[] = []): string[] {
  const [lx, hx] = x0 < x1 ? [x0, x1] : [x1, x0];
  const [ly, hy] = y0 < y1 ? [y0, y1] : [y1, y0];
  const within = (x: number, y: number) => x >= lx && x <= hx && y >= ly && y <= hy;
  const out: string[] = [];
  g.contours.forEach((c, ci) =>
    c.points.forEach((p, pi) => {
      if (within(p.x, p.y)) out.push(refId(ci, pi));
    }),
  );
  g.anchors.forEach((a, i) => {
    if (within(a.x, a.y)) out.push(anchorId(i));
  });
  componentBoxes.forEach((b, i) => {
    if (b && within(b.xMin, b.yMin) && within(b.xMax, b.yMax)) out.push(componentId(i));
  });
  return out;
}

export function nearestAnchor(g: GlyphRecord, x: number, y: number, radius: number): number | null {
  let best: number | null = null;
  let bestD = radius;
  g.anchors.forEach((a, i) => {
    const d = Math.hypot(a.x - x, a.y - y);
    if (d <= bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

export function nearestPoint(g: GlyphRecord, x: number, y: number, radius: number): PointRef | null {
  let best: PointRef | null = null;
  let bestD = radius;
  g.contours.forEach((c, ci) =>
    c.points.forEach((p, pi) => {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestD || (d === bestD && best && isOn(p))) {
        bestD = d;
        best = { contour: ci, point: pi };
      }
    }),
  );
  return best;
}

export function selectContour(g: GlyphRecord, contour: number): string[] {
  return g.contours[contour]?.points.map((_, pi) => refId(contour, pi)) ?? [];
}

export function selectAll(g: GlyphRecord): string[] {
  return [...g.contours.flatMap((c, ci) => c.points.map((_, pi) => refId(ci, pi))), ...g.anchors.map((_, i) => anchorId(i)), ...g.components.map((_, i) => componentId(i))];
}

const on = (x: number, y: number, type: Point["type"], smooth = false): Point => ({ x, y, type, smooth });

export interface PenState {
  readonly contour: number;
  readonly outHandle: { x: number; y: number } | null;
  readonly firstOut: { x: number; y: number } | null;
}

export function penStart(g: GlyphRecord, x: number, y: number): { glyph: GlyphRecord; pen: PenState } {
  const contours = [...g.contours, { points: [on(x, y, "move")] }];
  return { glyph: { ...g, contours }, pen: { contour: contours.length - 1, outHandle: null, firstOut: null } };
}

export function penAdd(g: GlyphRecord, pen: PenState, x: number, y: number): { glyph: GlyphRecord; pen: PenState } {
  const c = g.contours[pen.contour];
  if (!c) return { glyph: g, pen };
  const points = [...c.points];
  if (pen.outHandle) points.push(on(pen.outHandle.x, pen.outHandle.y, "offcurve"), on(x, y, "offcurve"), on(x, y, "curve"));
  else points.push(on(x, y, "line"));
  return { glyph: replaceContour(g, pen.contour, withPoints(c, points)), pen: { ...pen, outHandle: null } };
}

export function penDrag(g: GlyphRecord, pen: PenState, hx: number, hy: number): { glyph: GlyphRecord; pen: PenState } {
  const c = g.contours[pen.contour];
  if (!c) return { glyph: g, pen };
  const handle = { x: hx, y: hy };
  const points = [...c.points];
  const i = points.length - 1;
  if (i === 0) return { glyph: g, pen: { ...pen, outHandle: handle, firstOut: handle } };
  const p = points[i];
  const inX = 2 * p.x - hx;
  const inY = 2 * p.y - hy;
  if (points[i - 1].type === "offcurve") {
    points[i - 1] = { ...points[i - 1], x: inX, y: inY };
  } else {
    const prev = points[i - 1];
    points.splice(i, 0, on(prev.x, prev.y, "offcurve"), on(inX, inY, "offcurve"));
  }
  const j = points.length - 1;
  points[j] = { ...points[j], type: "curve", smooth: true };
  return { glyph: replaceContour(g, pen.contour, withPoints(c, points)), pen: { ...pen, outHandle: handle } };
}

export function penClose(g: GlyphRecord, pen: PenState): GlyphRecord {
  const c = g.contours[pen.contour];
  if (!c || c.points.filter(isOn).length < 2) return g;
  const points = [...c.points];
  const first = points[0];
  if (pen.outHandle || pen.firstOut) {
    const out = pen.outHandle ?? { x: points[points.length - 1].x, y: points[points.length - 1].y };
    const inc = pen.firstOut ? { x: 2 * first.x - pen.firstOut.x, y: 2 * first.y - pen.firstOut.y } : { x: first.x, y: first.y };
    points.push(on(out.x, out.y, "offcurve"), on(inc.x, inc.y, "offcurve"));
    points[0] = { ...first, type: "curve", smooth: pen.firstOut !== null };
  } else {
    points[0] = { ...first, type: "line" };
  }
  return replaceContour(g, pen.contour, normalizeContour(withPoints(c, points), false));
}

export function penFinish(g: GlyphRecord, pen: PenState): GlyphRecord {
  const c = g.contours[pen.contour];
  if (!c || c.points.filter(isOn).length >= 2) return g;
  return { ...g, contours: g.contours.filter((_, i) => i !== pen.contour) };
}

function replaceContour(g: GlyphRecord, index: number, c: Contour): GlyphRecord {
  const contours = g.contours.slice();
  contours[index] = c;
  return { ...g, contours };
}

export function startsContour(g: GlyphRecord, pen: PenState, x: number, y: number, radius: number): boolean {
  const c = g.contours[pen.contour];
  if (!c || c.points.length < 2) return false;
  const first = c.points[0];
  return Math.hypot(first.x - x, first.y - y) <= radius;
}

export function backgroundWith(back: GlyphRecord | undefined, g: GlyphRecord): GlyphRecord {
  const base: GlyphRecord = back ?? { kind: "glyph", name: g.name, width: g.width, height: g.height, unicodes: [], contours: [], components: [], anchors: [], guidelines: [], lib: {} };
  return { ...base, width: g.width, contours: g.contours, components: g.components };
}

export type AlignMode = "left" | "centerX" | "right" | "bottom" | "centerY" | "top";

interface Unit {
  readonly ids: readonly string[];
  readonly box: Box4;
}

type Box4 = readonly [number, number, number, number];

function unitsOf(g: GlyphRecord, selection: Selection): Unit[] {
  const points = new Map<number, Set<number>>();
  const units: Unit[] = [];
  for (const id of selection) {
    if (id.startsWith("a:")) {
      const a = g.anchors[Number(id.slice(2))];
      if (a) units.push({ ids: [id], box: [a.x, a.y, a.x, a.y] });
      continue;
    }
    const { contour, point } = parseRef(id);
    const p = g.contours[contour]?.points[point];
    if (!p) continue;
    let set = points.get(contour);
    if (!set) points.set(contour, (set = new Set()));
    set.add(point);
  }
  const whole = [...points].filter(([c, set]) => g.contours[c].points.every((p, i) => !isOn(p) || set.has(i)));
  const asContours = whole.length === points.size && points.size + units.length > 1;
  for (const [c, set] of points) {
    const pts = g.contours[c].points;
    if (asContours) {
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      units.push({ ids: pts.map((_, i) => refId(c, i)), box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
    } else for (const i of set) if (isOn(pts[i])) units.push({ ids: [refId(c, i)], box: [pts[i].x, pts[i].y, pts[i].x, pts[i].y] });
  }
  return units;
}

export const alignCount = (g: GlyphRecord, selection: Selection) => unitsOf(g, selection).length;

export function alignSelection(g: GlyphRecord, selection: Selection, mode: AlignMode): GlyphRecord {
  const units = unitsOf(g, selection);
  if (units.length < 2) return g;
  const box = units.reduce<[number, number, number, number]>((b, u) => [Math.min(b[0], u.box[0]), Math.min(b[1], u.box[1]), Math.max(b[2], u.box[2]), Math.max(b[3], u.box[3])], [Infinity, Infinity, -Infinity, -Infinity]);
  return units.reduce((out, u) => {
    const dx = mode === "left" ? box[0] - u.box[0] : mode === "right" ? box[2] - u.box[2] : mode === "centerX" ? Math.round((box[0] + box[2] - u.box[0] - u.box[2]) / 2) : 0;
    const dy = mode === "bottom" ? box[1] - u.box[1] : mode === "top" ? box[3] - u.box[3] : mode === "centerY" ? Math.round((box[1] + box[3] - u.box[1] - u.box[3]) / 2) : 0;
    return moveSelection(out, new Set(u.ids), dx, dy);
  }, g);
}

export function distributeSelection(g: GlyphRecord, selection: Selection, axis: "x" | "y"): GlyphRecord {
  const lo = axis === "x" ? 0 : 1;
  const units = unitsOf(g, selection).sort((a, b) => a.box[lo] + a.box[lo + 2] - b.box[lo] - b.box[lo + 2]);
  if (units.length < 3) return g;
  const size = units.reduce((sum, u) => sum + u.box[lo + 2] - u.box[lo], 0);
  const gap = (units[units.length - 1].box[lo + 2] - units[0].box[lo] - size) / (units.length - 1);
  let at = units[0].box[lo];
  return units.reduce((out, u, i) => {
    const shift = i === 0 || i === units.length - 1 ? 0 : Math.round(at - u.box[lo]);
    at += u.box[lo + 2] - u.box[lo] + gap;
    return moveSelection(out, new Set(u.ids), axis === "x" ? shift : 0, axis === "y" ? shift : 0);
  }, g);
}

export interface Fragment {
  readonly contours: readonly Contour[];
  readonly components: readonly Component[];
  readonly anchors: readonly Anchor[];
}

export function selectedContourSet(selection: Selection): Set<number> {
  const out = new Set<number>();
  for (const id of selection) {
    const c = Number(id.split(":")[0]);
    if (Number.isInteger(c)) out.add(c);
  }
  return out;
}

export function copyFragment(g: GlyphRecord, selection: Selection): Fragment | null {
  const contours = selectedContourSet(selection);
  const components = itemsOf(selection, "k");
  const anchors = itemsOf(selection, "a");
  const out: Fragment = {
    contours: g.contours.filter((_, i) => contours.has(i)),
    components: g.components.filter((_, i) => components.has(i)),
    anchors: g.anchors.filter((_, i) => anchors.has(i)),
  };
  return out.contours.length + out.components.length + out.anchors.length > 0 ? out : null;
}

const withoutIds = (c: Contour): Contour => {
  const { identifier: _, ...rest } = c;
  return { ...rest, points: c.points.map(({ identifier: __, ...p }) => p) };
};

export function pasteFragment(g: GlyphRecord, f: Fragment, dx = 0, dy = 0): { readonly glyph: GlyphRecord; readonly selection: Set<string> } {
  const names = new Set(g.anchors.map((a) => a.name));
  const contours = f.contours.map(withoutIds).map((c): Contour => (dx === 0 && dy === 0 ? c : { ...c, points: c.points.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })) }));
  const components = f.components.map(({ identifier: _, ...c }): Component => ({ ...c, transform: [c.transform[0], c.transform[1], c.transform[2], c.transform[3], c.transform[4] + dx, c.transform[5] + dy] }));
  const anchors = f.anchors.filter((a) => !names.has(a.name)).map(({ identifier: _, ...a }): Anchor => ({ ...a, x: a.x + dx, y: a.y + dy }));
  const selection = new Set<string>();
  contours.forEach((c, i) => c.points.forEach((_, j) => selection.add(refId(g.contours.length + i, j))));
  components.forEach((_, i) => selection.add(componentId(g.components.length + i)));
  anchors.forEach((_, i) => selection.add(anchorId(g.anchors.length + i)));
  return { glyph: { ...g, contours: [...g.contours, ...contours], components: [...g.components, ...components], anchors: [...g.anchors, ...anchors] }, selection };
}

const MARK = "zfontstudio-outlines";

export const fragmentText = (f: Fragment) => JSON.stringify({ format: MARK, version: 1, contours: f.contours, components: f.components, anchors: f.anchors });

const POINT_TYPES: ReadonlySet<unknown> = new Set(["move", "line", "curve", "qcurve", "offcurve"]);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export function parseFragment(text: string): Fragment | null {
  if (!text.startsWith("{") || !text.includes(MARK)) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object" || (raw as { format?: unknown }).format !== MARK) return null;
  const list = (key: string): Record<string, unknown>[] => {
    const v = (raw as Record<string, unknown>)[key];
    return Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : [];
  };
  const contours = list("contours").flatMap((c): Contour[] => {
    const points = Array.isArray(c.points) ? c.points : [];
    const clean = points.flatMap((p: Record<string, unknown>): Point[] => (p && finite(p.x) && finite(p.y) && POINT_TYPES.has(p.type) ? [{ x: p.x, y: p.y, type: p.type as Point["type"], smooth: p.smooth === true, ...(typeof p.name === "string" ? { name: p.name } : {}) }] : []));
    return clean.length === points.length && clean.length > 0 ? [{ points: clean }] : [];
  });
  const components = list("components").flatMap((c): Component[] =>
    typeof c.base === "string" && Array.isArray(c.transform) && c.transform.length === 6 && c.transform.every(finite) ? [{ base: c.base, transform: c.transform as unknown as Component["transform"] }] : [],
  );
  const anchors = list("anchors").flatMap((a): Anchor[] => (finite(a.x) && finite(a.y) ? [{ x: a.x, y: a.y, ...(typeof a.name === "string" ? { name: a.name } : {}) }] : []));
  return contours.length + components.length + anchors.length > 0 ? { contours, components, anchors } : null;
}

export function constrainAngle(ax: number, ay: number, x: number, y: number): [number, number] {
  const dx = x - ax;
  const dy = y - ay;
  const step = Math.PI / 4;
  const angle = Math.round(Math.atan2(dy, dx) / step) * step;
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const len = dx * ux + dy * uy;
  return [Math.round(ax + ux * len), Math.round(ay + uy * len)];
}

export function alignedWith(g: GlyphRecord, ref: PointRef): { readonly xs: number[]; readonly ys: number[] } {
  const c = g.contours[ref.contour];
  const p = c?.points[ref.point];
  if (!c || !p) return { xs: [], ys: [] };
  const near: Point[] = [];
  if (!isOn(p)) {
    const a = anchorOf(c, ref.point);
    if (a !== null) near.push(c.points[a]);
  } else {
    for (const step of [-1, 1] as const) {
      let i = neighbour(c, ref.point, step);
      let guard = c.points.length;
      while (i !== null && i !== ref.point && !isOn(c.points[i]) && guard-- > 0) i = neighbour(c, i, step);
      if (i !== null && i !== ref.point && isOn(c.points[i])) near.push(c.points[i]);
    }
  }
  return { xs: near.map((q) => q.x), ys: near.map((q) => q.y) };
}

export function penContinue(g: GlyphRecord, ref: PointRef): { readonly glyph: GlyphRecord; readonly pen: PenState } | null {
  const c = g.contours[ref.contour];
  if (!c || !isOpen(c) || !isOn(c.points[ref.point])) return null;
  if (ref.point === c.points.length - 1) return { glyph: g, pen: { contour: ref.contour, outHandle: null, firstOut: null } };
  if (ref.point !== 0) return null;
  return { glyph: replaceContour(g, ref.contour, reverseContour(c)), pen: { contour: ref.contour, outHandle: null, firstOut: null } };
}
