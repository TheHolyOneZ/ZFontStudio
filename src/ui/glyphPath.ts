import { glyphCommands, MAX_COMPONENT_DEPTH, type GlyphLookup, type GlyphRecord, type PathCommand } from "../core/api.ts";

export function pathFromCommands(commands: readonly PathCommand[]): Path2D {
  const path = new Path2D();
  for (const c of commands) {
    switch (c[0]) {
      case "M":
        path.moveTo(c[1], c[2]);
        break;
      case "L":
        path.lineTo(c[1], c[2]);
        break;
      case "Q":
        path.quadraticCurveTo(c[1], c[2], c[3], c[4]);
        break;
      case "C":
        path.bezierCurveTo(c[1], c[2], c[3], c[4], c[5], c[6]);
        break;
      default:
        path.closePath();
    }
  }
  return path;
}

interface Cached {
  readonly names: string[];
  readonly deps: (GlyphRecord | undefined)[];
  readonly path: Path2D;
  readonly empty: boolean;
}

const cache = new WeakMap<GlyphRecord, Cached>();

function dependencies(g: GlyphRecord, lookup: GlyphLookup, out: Set<string>, depth: number) {
  if (depth >= MAX_COMPONENT_DEPTH) return;
  for (const c of g.components) {
    if (out.has(c.base)) continue;
    out.add(c.base);
    const base = lookup(c.base);
    if (base) dependencies(base, lookup, out, depth + 1);
  }
}

export function glyphPath(glyph: GlyphRecord, lookup: GlyphLookup): { path: Path2D; empty: boolean } {
  const hit = cache.get(glyph);
  if (hit && hit.names.every((n, i) => lookup(n) === hit.deps[i])) return hit;
  const names = new Set<string>();
  dependencies(glyph, lookup, names, 0);
  const list = [...names];
  const commands = glyphCommands(glyph, lookup);
  const entry: Cached = { names: list, deps: list.map(lookup), path: pathFromCommands(commands), empty: commands.length === 0 };
  cache.set(glyph, entry);
  return entry;
}

export function parseMarkColor(value: string | undefined): [number, number, number, number] | null {
  if (!value) return null;
  const parts = value.split(",").map((p) => Number(p.trim()));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n) || n < 0 || n > 1)) return null;
  return [parts[0], parts[1], parts[2], parts[3]];
}

export function cssColor(rgba: readonly [number, number, number, number], alpha = rgba[3]): string {
  return `rgba(${Math.round(rgba[0] * 255)}, ${Math.round(rgba[1] * 255)}, ${Math.round(rgba[2] * 255)}, ${alpha})`;
}

export function inkOf(el: Element): string {
  const css = getComputedStyle(el);
  return css.getPropertyValue("--text-primary").trim() || css.color;
}
