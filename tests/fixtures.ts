import type { GlyphRecord, KerningRecord } from "../src/core/document/model.ts";
import { keys } from "../src/core/document/model.ts";

export function glyph(name: string, width = 500, x = 0): GlyphRecord {
  return {
    kind: "glyph",
    name,
    width,
    height: 0,
    unicodes: [],
    contours: [{ points: [{ x, y: 0, type: "line", smooth: false }, { x: x + 100, y: 0, type: "line", smooth: false }, { x: x + 100, y: 100, type: "line", smooth: false }] }],
    components: [],
    anchors: [],
    guidelines: [],
    lib: {},
  };
}

export function moved(g: GlyphRecord, dx: number): GlyphRecord {
  return { ...g, contours: g.contours.map((c) => ({ ...c, points: c.points.map((p) => ({ ...p, x: p.x + dx })) })) };
}

export function kern(first: string, second: string, value: number): KerningRecord {
  return { kind: "kern", first, second, value };
}

export const A = keys.glyph("s0", "public.default", "A");
export const B = keys.glyph("s0", "public.default", "B");
export const AV = keys.kern("s0", "A", "V");
