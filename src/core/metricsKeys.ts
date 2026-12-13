import type { GlyphRecord, PlistValue } from "./document/model.ts";
import { glyphBounds, sidebearings, withLeftSidebearing, withRightSidebearing, type GlyphLookup } from "./outline.ts";

export type MetricsSide = "left" | "right" | "width";

export const METRICS_LIB_KEYS: Readonly<Record<MetricsSide, string>> = {
  left: "com.schriftgestaltung.Glyphs.glyph.leftMetricsKey",
  right: "com.schriftgestaltung.Glyphs.glyph.rightMetricsKey",
  width: "com.schriftgestaltung.Glyphs.glyph.widthMetricsKey",
};

export type MetricsTerm = { readonly kind: "number"; readonly value: number } | { readonly kind: "glyph"; readonly name: string; readonly opposite: boolean };

export interface MetricsKey {
  readonly term: MetricsTerm;
  readonly op: "+" | "-" | "*" | "/" | null;
  readonly operand: number;
}

const NUMBER = /^-?\d+(?:\.\d+)?$/;
const NAME = /^[A-Za-z0-9_.\-]+$/;

export function parseMetricsKey(text: string, side: MetricsSide): MetricsKey | null {
  let s = text.trim();
  if (s.startsWith("=")) s = s.slice(1).trim();
  if (s === "") return null;
  let op: MetricsKey["op"] = null;
  let operand = 0;
  const m = /^(.*?)\s*([+\-*/])\s*(\d+(?:\.\d+)?)$/.exec(s);
  if (m && m[1] !== "" && !NUMBER.test(s)) {
    s = m[1];
    op = m[2] as MetricsKey["op"];
    operand = Number(m[3]);
    if (op === "/" && operand === 0) return null;
  }
  if (NUMBER.test(s)) return { term: { kind: "number", value: Number(s) }, op, operand };
  const opposite = s.startsWith("|");
  const name = opposite ? s.slice(1).trim() : s;
  if (!NAME.test(name) || (opposite && side === "width")) return null;
  return { term: { kind: "glyph", name, opposite }, op, operand };
}

export function metricsKeysOf(g: GlyphRecord): Partial<Record<MetricsSide, string>> {
  const out: Partial<Record<MetricsSide, string>> = {};
  for (const side of ["left", "right", "width"] as const) {
    const v: PlistValue | undefined = g.lib[METRICS_LIB_KEYS[side]];
    if (v?.t === "string" && v.v.trim() !== "") out[side] = v.v;
  }
  return out;
}

export type MetricsProblemKind = "syntax" | "missing" | "cycle" | "empty";

export interface MetricsProblem {
  readonly glyph: string;
  readonly side: MetricsSide;
  readonly kind: MetricsProblemKind;
}

export interface MetricsResult {
  readonly updates: ReadonlyMap<string, GlyphRecord>;
  readonly problems: readonly MetricsProblem[];
}

function apply(op: MetricsKey["op"], value: number, operand: number): number {
  switch (op) {
    case "+":
      return value + operand;
    case "-":
      return value - operand;
    case "*":
      return value * operand;
    case "/":
      return value / operand;
    default:
      return value;
  }
}

export function applyMetricsKeys(names: readonly string[], lookup: GlyphLookup): MetricsResult {
  const targets = new Set(names.filter((n) => {
    const g = lookup(n);
    return g && Object.keys(metricsKeysOf(g)).length > 0;
  }));
  const problems: MetricsProblem[] = [];
  const parsed = new Map<string, Partial<Record<MetricsSide, MetricsKey>>>();
  for (const name of targets) {
    const keys = metricsKeysOf(lookup(name)!);
    const entry: Partial<Record<MetricsSide, MetricsKey>> = {};
    for (const side of ["left", "right", "width"] as const) {
      const text = keys[side];
      if (text === undefined) continue;
      const key = parseMetricsKey(text, side);
      if (!key) problems.push({ glyph: name, side, kind: "syntax" });
      else if (key.term.kind === "glyph" && !lookup(key.term.name)) problems.push({ glyph: name, side, kind: "missing" });
      else entry[side] = key;
    }
    parsed.set(name, entry);
  }

  const deps = (name: string): string[] => {
    const out = new Set<string>();
    for (const key of Object.values(parsed.get(name) ?? {})) if (key.term.kind === "glyph" && targets.has(key.term.name)) out.add(key.term.name);
    for (const c of lookup(name)?.components ?? []) if (targets.has(c.base)) out.add(c.base);
    out.delete(name);
    return [...out];
  };

  const order: string[] = [];
  const state = new Map<string, "visiting" | "done">();
  const cyclic = new Set<string>();
  const visit = (name: string, path: string[]) => {
    const s = state.get(name);
    if (s === "done") return;
    if (s === "visiting") {
      for (const n of path.slice(path.indexOf(name))) cyclic.add(n);
      return;
    }
    state.set(name, "visiting");
    for (const d of deps(name)) visit(d, [...path, name]);
    state.set(name, "done");
    order.push(name);
  };
  for (const name of targets) visit(name, []);

  const working = new Map<string, GlyphRecord>();
  const current: GlyphLookup = (n) => working.get(n) ?? lookup(n);
  for (const name of order) {
    if (cyclic.has(name)) {
      for (const side of Object.keys(parsed.get(name) ?? {}) as MetricsSide[]) problems.push({ glyph: name, side, kind: "cycle" });
      continue;
    }
    const keys = parsed.get(name)!;
    let g = current(name)!;
    const resolve = (key: MetricsKey, side: MetricsSide): number | null => {
      if (key.term.kind === "number") return apply(key.op, key.term.value, key.operand);
      const ref = current(key.term.name)!;
      if (side === "width") return apply(key.op, ref.width, key.operand);
      const sb = sidebearings(ref, glyphBounds(ref, current));
      if (!sb) return null;
      const from = (side === "left") !== key.term.opposite ? sb.left : sb.right;
      return apply(key.op, from, key.operand);
    };
    for (const side of ["left", "width", "right"] as const) {
      const key = keys[side];
      if (!key || (side === "right" && keys.width)) continue;
      const value = resolve(key, side);
      if (value === null) {
        problems.push({ glyph: name, side, kind: "empty" });
        continue;
      }
      const v = Math.round(value);
      if (side === "width") {
        if (g.width !== v) g = { ...g, width: v };
        continue;
      }
      const bounds = glyphBounds(g, current);
      const sb = sidebearings(g, bounds);
      if (!sb) {
        problems.push({ glyph: name, side, kind: "empty" });
        continue;
      }
      if ((side === "left" ? sb.left : sb.right) === v) continue;
      g = side === "left" ? withLeftSidebearing(g, bounds, v) : withRightSidebearing(g, bounds, v);
    }
    if (g !== lookup(name)) working.set(name, g);
  }
  return { updates: working, problems };
}
