import { keys, type AxisRecord, type DocRecord, type GlyphRecord, type InstanceRecord, type MasterRecord, type PlistDict, type ProjectRecord, type ProjectWarning, type RuleRecord } from "./model.ts";
import { applyDashed } from "./guidedash.ts";

export interface LayerSnapshot {
  readonly name: string;
  readonly isDefault: boolean;
  readonly color?: string;
  readonly lib: PlistDict;
  readonly glyphs: readonly Omit<GlyphRecord, "kind">[];
}

export interface SourceSnapshot {
  readonly id: string;
  readonly name: string;
  readonly path: string;
  readonly location: Readonly<Record<string, number>>;
  readonly info: PlistDict;
  readonly lib: PlistDict;
  readonly features: string;
  readonly groups: Readonly<Record<string, readonly string[]>>;
  readonly kerning: readonly (readonly [string, string, number])[];
  readonly layers: readonly LayerSnapshot[];
}

export interface ProjectSnapshot {
  readonly name: string;
  readonly path: string;
  readonly format: "ufo" | "designspace";
  readonly warnings: readonly ProjectWarning[];
  readonly sources: readonly SourceSnapshot[];
  readonly axes?: readonly AxisRecord[];
  readonly instances?: readonly InstanceRecord[];
  readonly masters?: readonly MasterRecord[];
  readonly rules?: readonly RuleRecord[];
}

export function* snapshotRecords(snap: ProjectSnapshot): Generator<readonly [string, DocRecord]> {
  const project: ProjectRecord = {
    kind: "project",
    name: snap.name,
    path: snap.path,
    format: snap.format,
    sources: snap.sources.map((s) => s.id),
    warnings: snap.warnings,
  };
  yield [keys.project(), project];
  if (snap.format === "designspace") {
    const masters = snap.masters ?? snap.sources.map((s, index) => ({ index, source: s.id, name: s.name, location: s.location }));
    const record = { kind: "designspace" as const, axes: snap.axes ?? [], instances: snap.instances ?? [], masters };
    yield [keys.designspace(), snap.rules && snap.rules.length > 0 ? { ...record, rules: snap.rules } : record];
  }
  for (const s of snap.sources) {
    yield [keys.source(s.id), { kind: "source", id: s.id, name: s.name, path: s.path, location: s.location, layers: s.layers.map((l) => l.name) }];
    yield [keys.info(s.id), { kind: "info", fields: s.info }];
    yield [keys.lib(s.id), { kind: "lib", value: s.lib }];
    yield [keys.features(s.id), { kind: "features", text: s.features }];
    for (const [name, members] of Object.entries(s.groups)) yield [keys.group(s.id, name), { kind: "group", name, members }];
    for (const [first, second, value] of s.kerning) yield [keys.kern(s.id, first, second), { kind: "kern", first, second, value }];
    for (const layer of s.layers) {
      const layerRecord: DocRecord = layer.color === undefined
        ? { kind: "layer", name: layer.name, isDefault: layer.isDefault, lib: layer.lib }
        : { kind: "layer", name: layer.name, isDefault: layer.isDefault, color: layer.color, lib: layer.lib };
      yield [keys.layer(s.id, layer.name), layerRecord];
      for (const g of layer.glyphs) yield [keys.glyph(s.id, layer.name, g.name), { ...g, kind: "glyph", guidelines: applyDashed(g.guidelines, g.lib) }];
    }
  }
}
