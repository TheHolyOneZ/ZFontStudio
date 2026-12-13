import { languageChars, matchesFilter, scriptOf, type GlyphFacts, type GlyphRecord, type GlyphRow, type SmartFilter } from "../../core/api.ts";

export type Category = "upper" | "lower" | "letter" | "figure" | "punctuation" | "symbol" | "mark" | "space" | "other";

export const CATEGORY_FILTERS = ["upper", "lower", "letter", "figure", "punctuation", "symbol", "mark", "space", "other"] as const;

export type Filter = "all" | Category | "unencoded" | "unsaved" | "interpolation" | `color:${string}` | `smart:${string}` | `script:${string}` | `lang:${string}`;

export function categoryOf(unicode: number): Category {
  const c = String.fromCodePoint(unicode);
  if (/\p{Lu}|\p{Lt}/u.test(c)) return "upper";
  if (/\p{Ll}/u.test(c)) return "lower";
  if (/\p{L}/u.test(c)) return "letter";
  if (/\p{N}/u.test(c)) return "figure";
  if (/\p{M}/u.test(c)) return "mark";
  if (/\p{P}/u.test(c)) return "punctuation";
  if (/\p{S}/u.test(c)) return "symbol";
  if (/\p{Z}/u.test(c)) return "space";
  return "other";
}

export function baseName(name: string): string {
  const dot = name.indexOf(".", 1);
  return dot > 0 ? name.slice(0, dot) : name;
}

export function rowCategory(row: GlyphRow, unicodeOf: (name: string) => number | null): Category {
  if (row.unicode !== null) return categoryOf(row.unicode);
  const base = baseName(row.name);
  if (base !== row.name) {
    const u = unicodeOf(base);
    if (u !== null) return categoryOf(u);
  }
  const parts = base.split("_");
  if (parts.length > 1) {
    const first = unicodeOf(parts[0]);
    if (first !== null) return categoryOf(first);
  }
  return "other";
}

export function rowScript(row: GlyphRow, unicodeOf: (name: string) => number | null): string | null {
  if (row.unicode !== null) return scriptOf(row.unicode);
  const base = baseName(row.name);
  const own = base !== row.name ? unicodeOf(base) : null;
  if (own !== null) return scriptOf(own);
  const first = base.includes("_") ? unicodeOf(base.split("_")[0]) : null;
  return first !== null ? scriptOf(first) : null;
}

const languageSetCache = new Map<string, ReadonlySet<number>>();

function languageSet(code: string): ReadonlySet<number> {
  let set = languageSetCache.get(code);
  if (!set) languageSetCache.set(code, (set = languageChars(code)));
  return set;
}

export function markColor(g: GlyphRecord | undefined): string | null {
  const v = g?.lib["public.markColor"];
  return v?.t === "string" ? v.v : null;
}

export interface FilterContext {
  readonly glyph: (name: string) => GlyphRecord | undefined;
  readonly unicodeOf: (name: string) => number | null;
  readonly unsaved: (name: string) => boolean;
  readonly interpolates: (name: string) => boolean;
  readonly smart?: (name: string) => SmartFilter | undefined;
}

export function factsOf(row: GlyphRow, ctx: FilterContext): GlyphFacts {
  const g = ctx.glyph(row.name);
  return {
    name: row.name,
    unicode: row.unicode,
    category: rowCategory(row, ctx.unicodeOf),
    width: g?.width ?? 0,
    contours: g?.contours.length ?? 0,
    components: g?.components.length ?? 0,
    anchors: g?.anchors.length ?? 0,
    mark: markColor(g),
  };
}

export function passes(filter: Filter, row: GlyphRow, ctx: FilterContext): boolean {
  if (filter === "all") return true;
  if (filter === "unencoded") return row.unicode === null;
  if (filter === "unsaved") return ctx.unsaved(row.name);
  if (filter === "interpolation") return !ctx.interpolates(row.name);
  if (filter.startsWith("color:")) return markColor(ctx.glyph(row.name)) === filter.slice(6);
  if (filter.startsWith("smart:")) {
    const smart = ctx.smart?.(filter.slice(6));
    return smart ? matchesFilter(smart, factsOf(row, ctx)) : false;
  }
  if (filter.startsWith("script:")) return rowScript(row, ctx.unicodeOf) === filter.slice(7);
  if (filter.startsWith("lang:")) return row.unicode !== null && languageSet(filter.slice(5)).has(row.unicode);
  return rowCategory(row, ctx.unicodeOf) === filter;
}

export function colorsIn(rows: readonly GlyphRow[], glyph: (name: string) => GlyphRecord | undefined): string[] {
  const seen = new Set<string>();
  for (const r of rows) {
    const c = markColor(glyph(r.name));
    if (c) seen.add(c);
  }
  return [...seen].sort();
}

export function gridMove(index: number, count: number, columns: number, key: string, page: number): number | null {
  if (count === 0) return null;
  const at = index < 0 ? 0 : index;
  switch (key) {
    case "ArrowRight":
      return Math.min(count - 1, at + (index < 0 ? 0 : 1));
    case "ArrowLeft":
      return Math.max(0, at - (index < 0 ? 0 : 1));
    case "ArrowDown":
      return Math.min(count - 1, at + (index < 0 ? 0 : columns));
    case "ArrowUp":
      return Math.max(0, at - (index < 0 ? 0 : columns));
    case "Home":
      return 0;
    case "End":
      return count - 1;
    case "PageDown":
      return Math.min(count - 1, at + columns * page);
    case "PageUp":
      return Math.max(0, at - columns * page);
    default:
      return null;
  }
}

export function rangeSelect(names: readonly string[], anchor: string | null, target: string): string[] {
  const a = anchor ? names.indexOf(anchor) : -1;
  const b = names.indexOf(target);
  if (b < 0) return [];
  if (a < 0) return [target];
  const [lo, hi] = a < b ? [a, b] : [b, a];
  return names.slice(lo, hi + 1);
}
