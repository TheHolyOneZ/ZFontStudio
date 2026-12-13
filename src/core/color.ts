import type { PlistDict, PlistValue } from "./document/model.ts";

export const PALETTES_KEY = "com.github.googlei18n.ufo2ft.colorPalettes";
export const LAYERS_KEY = "com.github.googlei18n.ufo2ft.colorLayers";
export const FOREGROUND = 0xffff;

export type Rgba = readonly [number, number, number, number];

export interface ColorLayer {
  readonly glyph: string;
  readonly color: number;
}

export type ColorGlyph = { readonly kind: "layers"; readonly layers: readonly ColorLayer[] } | { readonly kind: "paint" };

const num = (v: PlistValue | undefined): number | null => (v && (v.t === "integer" || v.t === "real") ? v.v : null);

export function readPalettes(lib: PlistDict): Rgba[][] {
  const raw = lib[PALETTES_KEY];
  if (raw?.t !== "array") return [];
  return raw.v.flatMap((palette) => {
    if (palette.t !== "array") return [];
    const colors = palette.v.flatMap((c): Rgba[] => {
      if (c.t !== "array" || c.v.length !== 4) return [];
      const parts = c.v.map(num);
      if (parts.some((p) => p === null)) return [];
      return [parts.map((p) => Math.min(1, Math.max(0, p!))) as unknown as Rgba];
    });
    return [colors];
  });
}

export function readColorGlyphs(lib: PlistDict): Map<string, ColorGlyph> {
  const out = new Map<string, ColorGlyph>();
  const raw = lib[LAYERS_KEY];
  if (raw?.t !== "dict") return out;
  for (const [name, value] of Object.entries(raw.v)) {
    if (value.t === "array" && value.v.every((l) => l.t === "array" && l.v[0]?.t === "string")) {
      const layers = value.v.flatMap((l): ColorLayer[] => {
        if (l.t !== "array" || l.v.length !== 2 || l.v[0].t !== "string") return [];
        const color = num(l.v[1]);
        return color === null ? [] : [{ glyph: l.v[0].v, color: Math.round(color) }];
      });
      out.set(name, { kind: "layers", layers });
    } else out.set(name, { kind: "paint" });
  }
  return out;
}

const real = (v: number): PlistValue => (Number.isInteger(v) ? { t: "integer", v } : { t: "real", v: Math.round(v * 10000) / 10000 });

export function writePalettes(lib: PlistDict, palettes: readonly (readonly Rgba[])[]): PlistDict {
  const next = { ...lib };
  if (palettes.length === 0) delete next[PALETTES_KEY];
  else next[PALETTES_KEY] = { t: "array", v: palettes.map((p) => ({ t: "array", v: p.map((c) => ({ t: "array", v: c.map(real) })) })) };
  return next;
}

export function writeLayers(lib: PlistDict, glyph: string, layers: readonly ColorLayer[] | null): PlistDict {
  const raw = lib[LAYERS_KEY];
  const dict: Record<string, PlistValue> = raw?.t === "dict" ? { ...raw.v } : {};
  if (layers === null || layers.length === 0) delete dict[glyph];
  else dict[glyph] = { t: "array", v: layers.map((l) => ({ t: "array", v: [{ t: "string", v: l.glyph }, { t: "integer", v: l.color }] })) };
  const next = { ...lib };
  if (Object.keys(dict).length === 0) delete next[LAYERS_KEY];
  else next[LAYERS_KEY] = { t: "dict", v: dict };
  return next;
}

export function renameInLayers(lib: PlistDict, from: string, to: string): PlistDict {
  const raw = lib[LAYERS_KEY];
  if (raw?.t !== "dict") return lib;
  const dict: Record<string, PlistValue> = {};
  for (const [name, value] of Object.entries(raw.v)) {
    const key = name === from ? to : name;
    dict[key] = value.t === "array" ? { t: "array", v: value.v.map((l) => (l.t === "array" && l.v[0]?.t === "string" && l.v[0].v === from ? { t: "array", v: [{ t: "string", v: to }, ...l.v.slice(1)] } : l)) } : value;
  }
  return { ...lib, [LAYERS_KEY]: { t: "dict", v: dict } };
}

export function colorCss(c: Rgba | undefined, fallback: string): string {
  if (!c) return fallback;
  const [r, g, b, a] = c;
  return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${Math.round(a * 1000) / 1000})`;
}

export function toHex(c: Rgba): string {
  return `#${c
    .slice(0, 3)
    .map((v) => Math.round(v * 255).toString(16).padStart(2, "0"))
    .join("")}`;
}

export function fromHex(hex: string, alpha: number): Rgba {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!m) return [0, 0, 0, alpha];
  return [parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255, alpha];
}

export interface ColorProblem {
  readonly glyph: string;
  readonly kind: "missingGlyph" | "badIndex" | "noPalette";
}

export function colorProblems(lib: PlistDict, exists: (name: string) => boolean): ColorProblem[] {
  const glyphs = readColorGlyphs(lib);
  if (glyphs.size === 0) return [];
  const palettes = readPalettes(lib);
  const size = palettes[0]?.length ?? 0;
  const out: ColorProblem[] = [];
  for (const [name, g] of glyphs) {
    if (palettes.length === 0) {
      out.push({ glyph: name, kind: "noPalette" });
      continue;
    }
    if (!exists(name)) out.push({ glyph: name, kind: "missingGlyph" });
    if (g.kind !== "layers") continue;
    if (g.layers.some((l) => !exists(l.glyph))) out.push({ glyph: name, kind: "missingGlyph" });
    if (g.layers.some((l) => l.color !== FOREGROUND && (l.color < 0 || l.color >= size))) out.push({ glyph: name, kind: "badIndex" });
  }
  return out;
}

export const DEFAULT_PALETTE: readonly Rgba[] = [
  [0.86, 0.27, 0.22, 1],
  [0.98, 0.69, 0.18, 1],
  [0.2, 0.55, 0.85, 1],
  [0.12, 0.12, 0.14, 1],
];
