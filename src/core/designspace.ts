import { compatibility, interpolateGlyph, isBlocking, type CompatProblem } from "./interpolate.ts";
import { kernLookup, type KerningTable } from "./kerning.ts";
import { keys, type AxisRecord, type DesignspaceRecord, type GlyphRecord, type LayerRecord, type ProjectRecord, type SourceRecord } from "./document/model.ts";
import type { DocumentStore } from "./document/store.ts";
import type { GlyphLookup } from "./outline.ts";
import { ruleSwaps } from "./rules.ts";
import { normalizeLocation, piecewiseMap, VariationModel, VariationModelError, type Location, type Triple } from "./variation.ts";

export interface MasterSpace {
  readonly axes: readonly AxisRecord[];
  readonly sources: readonly string[];
  readonly layers: readonly string[];
  readonly names: readonly string[];
  readonly normalized: readonly Location[];
  readonly defaultIndex: number;
  readonly model: VariationModel;
}

export type SpaceProblem = "single" | "noDefault" | "duplicate";

export interface InterpolationAccess {
  space(): MasterSpace | SpaceProblem;
  problems(name: string): readonly CompatProblem[];
  glyph(name: string, location: Location): GlyphRecord | undefined;
  lookup(location: Location): GlyphLookup;
  ruled(location: Location): GlyphLookup;
  kern(left: string, right: string, location: Location, table: (source: string) => KerningTable): number;
  fullMasterWeights(location: Location): readonly { readonly source: string; readonly weight: number }[];
  userToDesign(axis: AxisRecord, value: number): number;
  designToUser(axis: AxisRecord, value: number): number;
}

export function designTriple(axis: AxisRecord): Triple {
  return [piecewiseMap(axis.minimum, axis.map), piecewiseMap(axis.default, axis.map), piecewiseMap(axis.maximum, axis.map)];
}

export function createInterpolation(store: DocumentStore): InterpolationAccess {
  let spaceCache: { deps: unknown[]; value: MasterSpace | SpaceProblem } | null = null;
  const problemCache = new Map<string, { deps: (GlyphRecord | undefined)[]; value: readonly CompatProblem[] }>();
  const subModels = new Map<string, VariationModel | null>();
  let glyphCache: { key: string; space: MasterSpace; entries: Map<string, { deps: (GlyphRecord | undefined)[]; value: GlyphRecord | undefined }> } | null = null;

  const defaultLayer = (sid: string): string | null => {
    const source = store.get<SourceRecord>(keys.source(sid));
    if (!source) return null;
    return source.layers.find((l) => store.get<LayerRecord>(keys.layer(sid, l))?.isDefault) ?? source.layers[0] ?? null;
  };

  function space(): MasterSpace | SpaceProblem {
    const project = store.get<ProjectRecord>(keys.project());
    const ds = store.get<DesignspaceRecord>(keys.designspace());
    const sources = project?.sources ?? [];
    const records = sources.map((sid) => store.get<SourceRecord>(keys.source(sid)));
    const deps = [project, ds, ...records];
    if (spaceCache && spaceCache.deps.length === deps.length && spaceCache.deps.every((d, i) => d === deps[i])) return spaceCache.value;
    let value: MasterSpace | SpaceProblem;
    const usable = (ds?.masters ?? []).filter((m) => sources.includes(m.source) && store.get<SourceRecord>(keys.source(m.source)));
    if (!ds || usable.length < 2 || ds.axes.length === 0) value = "single";
    else {
      const triples = Object.fromEntries(ds.axes.map((a) => [a.name, designTriple(a)]));
      const normalized = usable.map((m) => normalizeLocation(m.location, triples));
      const defaultIndex = normalized.findIndex((loc) => Object.values(loc).every((v) => v === 0));
      if (defaultIndex < 0) value = "noDefault";
      else {
        try {
          const model = new VariationModel(normalized, ds.axes.map((a) => a.name));
          value = {
            axes: ds.axes,
            sources: usable.map((m) => m.source),
            layers: usable.map((m) => m.layer ?? defaultLayer(m.source) ?? ""),
            names: usable.map((m) => m.name),
            normalized,
            defaultIndex,
            model,
          };
        } catch (e) {
          if (!(e instanceof VariationModelError)) throw e;
          value = "duplicate";
        }
      }
    }
    spaceCache = { deps, value };
    subModels.clear();
    glyphCache = null;
    return value;
  }

  const mastersOf = (s: MasterSpace, name: string) => s.sources.map((sid, i) => store.get<GlyphRecord>(keys.glyph(sid, s.layers[i], name)));

  function problems(name: string): readonly CompatProblem[] {
    const s = space();
    if (typeof s === "string") return [];
    const deps = mastersOf(s, name);
    const hit = problemCache.get(name);
    if (hit && hit.deps.length === deps.length && hit.deps.every((d, i) => d === deps[i])) return hit.value;
    const value = compatibility(deps, s.defaultIndex);
    problemCache.set(name, { deps, value });
    return value;
  }

  function subModel(s: MasterSpace, present: readonly boolean[]): VariationModel | null {
    if (present.every(Boolean)) return s.model;
    const key = present.map((p) => (p ? "1" : "0")).join("");
    if (subModels.has(key)) return subModels.get(key)!;
    let model: VariationModel | null = null;
    if (present[s.defaultIndex]) {
      try {
        model = new VariationModel(
          s.normalized.filter((_l, i) => present[i]),
          s.axes.map((a) => a.name),
        );
      } catch (e) {
        if (!(e instanceof VariationModelError)) throw e;
      }
    }
    subModels.set(key, model);
    return model;
  }

  function normalizedAt(s: MasterSpace, location: Location): Location {
    return normalizeLocation(location, Object.fromEntries(s.axes.map((a) => [a.name, designTriple(a)])));
  }

  function glyph(name: string, location: Location): GlyphRecord | undefined {
    const s = space();
    if (typeof s === "string") {
      const project = store.get<ProjectRecord>(keys.project());
      const sid = project?.sources[0];
      const layer = sid ? defaultLayer(sid) : null;
      return sid && layer ? store.get<GlyphRecord>(keys.glyph(sid, layer, name)) : undefined;
    }
    const key = JSON.stringify(Object.entries(location).sort());
    if (!glyphCache || glyphCache.key !== key || glyphCache.space !== s) glyphCache = { key, space: s, entries: new Map() };
    const deps = mastersOf(s, name);
    const hit = glyphCache.entries.get(name);
    if (hit && hit.deps.every((d, i) => d === deps[i])) return hit.value;
    let value: GlyphRecord | undefined = deps[s.defaultIndex];
    const present = deps.map((g) => g !== undefined);
    const model = value ? subModel(s, present) : null;
    if (model && !problems(name).some(isBlocking)) {
      const weights = model.masterWeights(normalizedAt(s, location));
      const glyphs = deps.filter((g): g is GlyphRecord => g !== undefined);
      const reference = present.slice(0, s.defaultIndex).filter(Boolean).length;
      value = interpolateGlyph(glyphs, weights, reference) ?? value;
    }
    glyphCache.entries.set(name, { deps, value });
    return value;
  }

  function fullMasterWeights(location: Location): { source: string; weight: number }[] {
    const s = space();
    if (typeof s === "string") {
      const sid = store.get<ProjectRecord>(keys.project())?.sources[0];
      return sid ? [{ source: sid, weight: 1 }] : [];
    }
    const full = s.sources.map((sid, i) => s.layers[i] === defaultLayer(sid) && s.sources.indexOf(sid) === i);
    const model = subModel(s, full);
    if (!model) return [{ source: s.sources[s.defaultIndex], weight: 1 }];
    const weights = model.masterWeights(normalizedAt(s, location));
    const sources = s.sources.filter((_sid, i) => full[i]);
    return sources.map((source, i) => ({ source, weight: weights[i] }));
  }

  function kern(left: string, right: string, location: Location, table: (source: string) => KerningTable): number {
    let v = 0;
    for (const { source, weight } of fullMasterWeights(location)) if (weight) v += weight * (kernLookup(table(source), left, right)?.value ?? 0);
    return v;
  }

  function ruled(location: Location): GlyphLookup {
    const rules = store.get<DesignspaceRecord>(keys.designspace())?.rules;
    if (!rules || rules.length === 0) return (name) => glyph(name, location);
    const swaps = ruleSwaps(rules, location, (n) => glyph(n, location) !== undefined);
    return (name) => {
      const own = glyph(name, location);
      const other = swaps.get(name);
      if (!own || !other) return own;
      const drawn = glyph(other, location);
      return drawn ? { ...drawn, name, unicodes: own.unicodes } : own;
    };
  }

  return {
    space,
    problems,
    glyph,
    lookup: (location) => (name) => glyph(name, location),
    ruled,
    kern,
    fullMasterWeights,
    userToDesign: (axis, value) => piecewiseMap(value, axis.map),
    designToUser: (axis, value) =>
      piecewiseMap(
        value,
        axis.map.map(([a, b]) => [b, a] as const),
      ),
  };
}
