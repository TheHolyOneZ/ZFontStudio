import {
  keys,
  parseKey,
  type DesignspaceRecord,
  type DocRecord,
  type FeaturesRecord,
  type GlyphRecord,
  type GroupRecord,
  type InfoRecord,
  type KerningRecord,
  type LayerRecord,
  type LibRecord,
  type PlistDict,
  type ProjectRecord,
  type SourceRecord,
} from "./model.ts";
import type { DocumentStore } from "./store.ts";

export type GlyphData = Omit<GlyphRecord, "kind">;

export interface GlyphChange {
  readonly layer: string;
  readonly name: string;
  readonly glyph: GlyphData | null;
}

export interface LayerChange {
  readonly name: string;
  readonly color?: string;
  readonly lib: PlistDict;
}

export interface SourceChanges {
  path: string;
  createFrom?: string;
  glyphs: GlyphChange[];
  layers: LayerChange[];
  info?: PlistDict;
  lib?: PlistDict;
  features?: string;
  groups?: Record<string, readonly string[]>;
  kerning?: [string, string, number][];
}

export interface DesignspaceEdit {
  readonly base?: string;
  readonly keep: readonly string[];
  readonly axes: readonly { index?: number; name: string; tag: string; minimum: number; default: number; maximum: number; hidden: boolean; map: readonly (readonly [number, number])[] }[];
  readonly masters: readonly { index?: number; filename: string; styleName: string; location: Readonly<Record<string, number>> }[];
  readonly instances: readonly {
    index?: number;
    name: string;
    familyName?: string;
    styleName?: string;
    filename?: string;
    postscriptName?: string;
    location: Readonly<Record<string, number>>;
  }[];
}

export interface SaveRequest {
  readonly project: string;
  readonly sources: SourceChanges[];
  readonly designspace?: DesignspaceEdit;
}

export function designspaceEdit(ds: DesignspaceRecord, project?: ProjectRecord): DesignspaceEdit {
  const byPosition = ds.base === undefined && ds.axes.every((a) => a.index === undefined);
  return {
    base: ds.base,
    keep: (project?.warnings ?? []).flatMap((w) => (w.kind === "sourceFailed" ? [w.source] : [])),
    axes: ds.axes.map((a, i) => ({ index: byPosition ? i : a.index, name: a.name, tag: a.tag, minimum: a.minimum, default: a.default, maximum: a.maximum, hidden: a.hidden, map: a.map })),
    masters: ds.masters.map((m) => ({ index: m.index, filename: m.source, styleName: m.name, location: m.location })),
    instances: ds.instances.map((i) => ({
      index: i.index,
      name: i.name,
      familyName: i.familyName,
      styleName: i.styleName,
      filename: i.filename,
      postscriptName: i.postscriptName,
      location: i.location,
    })),
  };
}

export interface SavePlan {
  readonly request: SaveRequest;
  readonly keys: readonly string[];
  readonly unsupported: readonly string[];
}

function glyphData(record: GlyphRecord): GlyphData {
  const { kind: _kind, ...data } = record;
  return data;
}

function wholeSource(store: DocumentStore, sid: string, source: SourceRecord, createFrom: string): SourceChanges {
  const records = <T extends DocRecord>(prefix: string) => store.list(prefix).flatMap((key) => store.get<T>(key) ?? []);
  return {
    path: source.path,
    createFrom,
    glyphs: source.layers.flatMap((layer) => records<GlyphRecord>(keys.glyphsOf(sid, layer)).map((g) => ({ layer, name: g.name, glyph: glyphData(g) }))),
    layers: source.layers.flatMap((layer) => store.get<LayerRecord>(keys.layer(sid, layer)) ?? []).map(layerChange),
    info: store.get<InfoRecord>(keys.info(sid))?.fields ?? {},
    lib: store.get<LibRecord>(keys.lib(sid))?.value ?? {},
    features: store.get<FeaturesRecord>(keys.features(sid))?.text ?? "",
    groups: Object.fromEntries(records<GroupRecord>(keys.groupsOf(sid)).map((g) => [g.name, g.members])),
    kerning: records<KerningRecord>(keys.kernOf(sid)).map((k) => [k.first, k.second, k.value]),
  };
}

function layerChange({ name, color, lib }: LayerRecord): LayerChange {
  return color === undefined ? { name, lib } : { name, color, lib };
}

export function planSave(store: DocumentStore, project: string, dirty: readonly string[]): SavePlan {
  const bySource = new Map<string, SourceChanges>();
  const unsupported: string[] = [];
  const saved: string[] = [];
  const sourceFor = (sid: string): SourceChanges | null => {
    let entry = bySource.get(sid);
    if (!entry) {
      const source = store.get<SourceRecord>(keys.source(sid));
      if (!source) return null;
      entry = { path: source.path, glyphs: [], layers: [] };
      bySource.set(sid, entry);
    }
    return entry;
  };

  const created = new Set<string>();
  for (const key of dirty) {
    const source = key.startsWith("source:") ? store.get<SourceRecord>(key) : undefined;
    if (!source?.origin) continue;
    created.add(source.id);
    bySource.set(source.id, wholeSource(store, source.id, source, source.origin));
  }

  let designspace: DesignspaceEdit | undefined;
  for (const key of dirty) {
    const { kind, parts } = parseKey(key);
    if (kind === "designspace") {
      const ds = store.get<DesignspaceRecord>(key);
      if (ds) {
        designspace = designspaceEdit(ds, store.get<ProjectRecord>(keys.project()));
        saved.push(key);
      } else unsupported.push(key);
      continue;
    }
    const sid = parts[0];
    const removed = sid !== undefined && !store.has(keys.source(sid));
    if (kind === "project" ? store.has(keys.designspace()) : removed || created.has(sid)) {
      saved.push(key);
      continue;
    }
    const entry = sid === undefined ? null : sourceFor(sid);
    if (!entry || kind === "source" || kind === "project") {
      unsupported.push(key);
      continue;
    }
    switch (kind) {
      case "glyph": {
        const record = store.get<GlyphRecord>(key);
        entry.glyphs.push({ layer: parts[1], name: parts[2], glyph: record ? glyphData(record) : null });
        break;
      }
      case "layer": {
        const record = store.get<LayerRecord>(key);
        if (!record) {
          unsupported.push(key);
          continue;
        }
        entry.layers.push(layerChange(record));
        break;
      }
      case "info":
        entry.info = store.get<InfoRecord>(key)?.fields ?? {};
        break;
      case "lib":
        entry.lib = store.get<LibRecord>(key)?.value ?? {};
        break;
      case "features":
        entry.features = store.get<FeaturesRecord>(key)?.text ?? "";
        break;
      case "group": {
        if (entry.groups !== undefined) break;
        const groups: Record<string, readonly string[]> = {};
        for (const k of store.list(keys.groupsOf(sid))) {
          const g = store.get<GroupRecord>(k);
          if (g) groups[g.name] = g.members;
        }
        entry.groups = groups;
        break;
      }
      case "kern": {
        if (entry.kerning !== undefined) break;
        const pairs: [string, string, number][] = [];
        for (const k of store.list(keys.kernOf(sid))) {
          const p = store.get<KerningRecord>(k);
          if (p) pairs.push([p.first, p.second, p.value]);
        }
        entry.kerning = pairs;
        break;
      }
      default:
        unsupported.push(key);
        continue;
    }
    saved.push(key);
  }
  const request: SaveRequest = designspace ? { project, sources: [...bySource.values()], designspace } : { project, sources: [...bySource.values()] };
  return { request, keys: saved, unsupported };
}
