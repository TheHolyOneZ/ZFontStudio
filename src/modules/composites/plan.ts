import type { GlyphRecord, LibRecord, PlistValue, StudioApi, TxWriter } from "../../core/api.ts";
import { buildComposite, compositeName, decompose, findParts, type Master, type Problem } from "./build.ts";

export type ItemStatus = "add" | "update" | "exists" | "drawn" | "problem";

export interface PlanItem {
  readonly char: number;
  readonly name: string;
  readonly status: ItemStatus;
  readonly problem?: Problem;
}

export interface CompositePlan {
  readonly items: readonly PlanItem[];
  readonly writes: ReadonlyMap<string, GlyphRecord>;
  readonly added: ReadonlyMap<string, readonly string[]>;
}

interface MasterRef {
  readonly source: string;
  readonly layer: string;
  readonly master: Master;
}

export function mastersOf(api: StudioApi): MasterRef[] {
  const project = api.project.current();
  if (!project) return [];
  return project.sources.flatMap((source) => {
    const layer = api.glyphs.defaultLayer(source);
    if (!layer) return [];
    const lookup = api.glyphs.lookup(source, layer);
    const byUnicode = new Map<number, string>();
    for (const row of api.glyphs.ordered(source, layer)) {
      for (const u of lookup(row.name)?.unicodes ?? []) if (!byUnicode.has(u)) byUnicode.set(u, row.name);
    }
    const m = api.glyphs.metrics(source);
    const cap = m.capHeight ?? m.ascender;
    return [{ source, layer, master: { lookup, byUnicode, xHeight: m.xHeight ?? Math.round(cap * 0.7), capHeight: cap, unitsPerEm: m.unitsPerEm } }];
  });
}

export function planComposites(api: StudioApi, chars: readonly number[], mode: "add" | "rebuild"): CompositePlan {
  const masters = mastersOf(api);
  const items: PlanItem[] = [];
  const writes = new Map<string, GlyphRecord>();
  const added = new Map<string, string[]>();
  if (masters.length === 0) return { items, writes, added };
  const first = masters[0].master;
  for (const char of chars) {
    const d = decompose(char);
    const existing = first.byUnicode.get(char);
    if (!d) {
      items.push({ char, name: existing ?? "", status: "problem", problem: { kind: "notComposite" } });
      continue;
    }
    if (mode === "rebuild" && !existing) continue;
    if (mode === "add" && existing) {
      items.push({ char, name: existing, status: "exists" });
      continue;
    }
    if (existing && masters.some(({ master }) => (master.lookup(existing)?.contours.length ?? 0) > 0)) {
      items.push({ char, name: existing, status: "drawn" });
      continue;
    }
    const firstParts = findParts(d, first);
    if ("kind" in firstParts) {
      items.push({ char, name: existing ?? "", status: "problem", problem: firstParts });
      continue;
    }
    const name = existing ?? compositeName(char, firstParts, d.base);
    let problem: Problem | null = null;
    let drawn = false;
    const built: [string, string, GlyphRecord][] = [];
    for (const { source, layer, master } of masters) {
      const parts = findParts(d, master);
      if ("kind" in parts) {
        problem = parts;
        break;
      }
      const current = master.lookup(name);
      if (current && current.contours.length > 0) {
        drawn = true;
        break;
      }
      const glyph = buildComposite(name, char, d, parts, master);
      built.push([source, layer, current ? { ...glyph, anchors: current.anchors, guidelines: current.guidelines, lib: current.lib, note: current.note } : glyph]);
    }
    if (problem) {
      items.push({ char, name, status: "problem", problem });
      continue;
    }
    if (drawn) {
      items.push({ char, name, status: "drawn" });
      continue;
    }
    items.push({ char, name, status: existing ? "update" : "add" });
    for (const [source, layer, glyph] of built) {
      writes.set(api.keys.glyph(source, layer, name), glyph.note === undefined ? withoutNote(glyph) : glyph);
      if (!existing) added.set(source, [...(added.get(source) ?? []), name]);
    }
  }
  return { items, writes, added };
}

function withoutNote(g: GlyphRecord): GlyphRecord {
  if (!("note" in g)) return g;
  const { note: _n, ...rest } = g;
  return rest as GlyphRecord;
}

export function applyPlan(api: StudioApi, plan: CompositePlan, tx: TxWriter) {
  for (const [key, glyph] of plan.writes) tx.set(key, glyph);
  for (const [source, names] of plan.added) {
    const libKey = api.keys.lib(source);
    const lib = tx.get<LibRecord>(libKey);
    const order = lib?.value["public.glyphOrder"];
    if (!lib || order?.t !== "array") continue;
    const present = new Set(order.v.flatMap((v) => (v.t === "string" ? [v.v] : [])));
    const extra: PlistValue[] = names.filter((n) => !present.has(n)).map((n) => ({ t: "string", v: n }));
    if (extra.length === 0) continue;
    tx.set(libKey, { ...lib, value: { ...lib.value, "public.glyphOrder": { t: "array", v: [...order.v, ...extra] } } });
  }
}
