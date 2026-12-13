import type { Component, Contour, GlyphRecord, Point, Transform } from "./document/model.ts";
import { applyTransform, compose, glyphBounds, IDENTITY, MAX_COMPONENT_DEPTH, type Box, type GlyphLookup } from "./outline.ts";

const clean = (v: number) => Math.round(v * 100) / 100;

export function reverseContour(c: Contour): Contour {
  const pts = c.points;
  if (pts.length < 2) return c;
  const open = pts[0].type === "move";
  const quadratic = pts.some((p) => p.type === "qcurve");
  const reversed = [...pts].reverse();
  const n = reversed.length;
  if (!open) {
    const firstOn = reversed.findIndex((p) => p.type !== "offcurve");
    if (firstOn > 0) reversed.push(...reversed.splice(0, firstOn));
  }
  const out: Point[] = reversed.map((p, i) => {
    if (p.type === "offcurve") return p;
    if (open && i === 0) return { ...p, type: "move" };
    let before = 0;
    for (let k = 1; k < n; k++) {
      const j = i - k;
      if (j < 0 && open) break;
      if (reversed[(j + n) % n].type !== "offcurve") break;
      before++;
    }
    const type: Point["type"] = before === 0 ? "line" : quadratic ? "qcurve" : "curve";
    return { ...p, type };
  });
  return { ...c, points: out };
}

function flatten(base: GlyphRecord, lookup: GlyphLookup, transform: Transform, depth: number, out: Contour[]) {
  const flip = transform[0] * transform[3] - transform[1] * transform[2] < 0;
  for (const c of base.contours) {
    const points = c.points.map((p) => {
      const [x, y] = applyTransform(transform, p.x, p.y);
      const { identifier: _id, ...rest } = p;
      return { ...rest, x: clean(x), y: clean(y) };
    });
    const moved: Contour = { points };
    out.push(flip ? reverseContour(moved) : moved);
  }
  if (depth >= MAX_COMPONENT_DEPTH) return;
  for (const comp of base.components) {
    const inner = lookup(comp.base);
    if (inner) flatten(inner, lookup, compose(transform, comp.transform), depth + 1, out);
  }
}

export function decomposeComponents(glyph: GlyphRecord, lookup: GlyphLookup, which?: ReadonlySet<number>): GlyphRecord {
  const keep: Component[] = [];
  const added: Contour[] = [];
  glyph.components.forEach((comp, i) => {
    if (which && !which.has(i)) return void keep.push(comp);
    const base = lookup(comp.base);
    if (base) flatten(base, lookup, comp.transform, 1, added);
  });
  if (keep.length === glyph.components.length) return glyph;
  return { ...glyph, contours: [...glyph.contours, ...added], components: keep };
}

export function componentBounds(comp: Component, lookup: GlyphLookup): Box | null {
  const base = lookup(comp.base);
  if (!base) return null;
  const box = glyphBounds({ ...base, contours: [], components: [{ ...comp, transform: IDENTITY }] }, lookup);
  if (!box) return null;
  const corners = [
    applyTransform(comp.transform, box.xMin, box.yMin),
    applyTransform(comp.transform, box.xMax, box.yMin),
    applyTransform(comp.transform, box.xMin, box.yMax),
    applyTransform(comp.transform, box.xMax, box.yMax),
  ];
  return {
    xMin: Math.min(...corners.map((c) => c[0])),
    yMin: Math.min(...corners.map((c) => c[1])),
    xMax: Math.max(...corners.map((c) => c[0])),
    yMax: Math.max(...corners.map((c) => c[1])),
  };
}

export function referencesGlyph(start: string, target: string, lookup: GlyphLookup, depth = 0): boolean {
  if (start === target) return true;
  if (depth >= MAX_COMPONENT_DEPTH) return true;
  const g = lookup(start);
  return !!g && g.components.some((c) => referencesGlyph(c.base, target, lookup, depth + 1));
}

export const ANCHOR_NAMES = ["top", "bottom", "center", "ogonek", "topright", "_top", "_bottom"] as const;

export function nextAnchorName(glyph: GlyphRecord): string {
  const taken = new Set(glyph.anchors.map((a) => a.name));
  const free = ANCHOR_NAMES.find((n) => !taken.has(n));
  if (free) return free;
  let i = 1;
  while (taken.has(`anchor${i}`)) i++;
  return `anchor${i}`;
}

export interface AnchorMetrics {
  readonly xHeight: number | null;
  readonly capHeight: number | null;
  readonly ascender: number;
}

export function placeAnchor(glyph: GlyphRecord, name: string, metrics: AnchorMetrics): GlyphRecord {
  const upper = glyph.unicodes.some((u) => /\p{Lu}|\p{Lt}/u.test(String.fromCodePoint(u)));
  const cap = metrics.capHeight ?? metrics.ascender;
  const x = Math.round(glyph.width / 2);
  const base = name.replace(/^_/, "");
  const y =
    base === "top" ? (upper ? cap : (metrics.xHeight ?? cap)) : base === "topright" ? cap : base === "center" ? Math.round((upper ? cap : (metrics.xHeight ?? cap)) / 2) : 0;
  return { ...glyph, anchors: [...glyph.anchors, { x, y, name }] };
}
