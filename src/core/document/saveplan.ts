import {
  keys,
  parseKey,
  type DesignspaceRecord,
  type FeaturesRecord,
  type GlyphRecord,
  type GroupRecord,
  type InfoRecord,
  type KerningRecord,
  type LayerRecord,
  type LibRecord,
  type PlistDict,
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
  glyphs: GlyphChange[];
  layers: LayerChange[];
  info?: PlistDict;
  lib?: PlistDict;
  features?: string;
  groups?: Record<string, readonly string[]>;
  kerning?: [string, string, number][];
}

export interface DesignspaceEdit {
  readonly axes: readonly { index: number; minimum: number; default: number; maximum: number; hidden: boolean; map: readonly (readonly [number, number])[] }[];
  readonly masters: readonly { index: number; location: Readonly<Record<string, number>> }[];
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

export function designspaceEdit(ds: DesignspaceRecord): DesignspaceEdit {
  return {
    axes: ds.axes.map((a, index) => ({ index, minimum: a.minimum, default: a.default, maximum: a.maximum, hidden: a.hidden, map: a.map })),
    masters: ds.masters.flatMap((m) => (m.index === undefined ? [] : [{ index: m.index, location: m.location }])),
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

  let designspace: DesignspaceEdit | undefined;
  for (const key of dirty) {
    const { kind, parts } = parseKey(key);
    if (kind === "designspace") {
      const ds = store.get<DesignspaceRecord>(key);
      if (ds) {
        designspace = designspaceEdit(ds);
        saved.push(key);
      } else unsupported.push(key);
      continue;
    }
    const sid = parts[0];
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
        entry.layers.push(record.color === undefined ? { name: record.name, lib: record.lib } : { name: record.name, color: record.color, lib: record.lib });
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
