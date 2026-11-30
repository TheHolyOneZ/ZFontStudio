import type { InterpolationAccess } from "./designspace.ts";
import { keys, type DesignspaceRecord, type FeaturesRecord, type GlyphRecord, type GroupRecord, type InfoRecord, type InstanceRecord, type KerningRecord, type PlistDict, type PlistValue, type SourceRecord } from "./document/model.ts";
import type { GlyphChange, SourceChanges } from "./document/saveplan.ts";
import type { DocumentStore } from "./document/store.ts";
import { isBlocking } from "./interpolate.ts";

export interface InstanceBuild {
  readonly stem: string;
  readonly changes: SourceChanges;
}

export interface InstanceBuilds {
  readonly builds: readonly InstanceBuild[];
  readonly fallbacks: readonly string[];
}

const KEEP_AS_IS = new Set(["unitsPerEm", "versionMajor", "versionMinor", "openTypeOS2WeightClass", "openTypeOS2WidthClass", "openTypeHeadLowestRecPPEM", "postscriptUniqueID", "year"]);
const DROP = [
  "styleMapFamilyName",
  "styleMapStyleName",
  "openTypeNamePreferredFamilyName",
  "openTypeNamePreferredSubfamilyName",
  "openTypeNameCompatibleFullName",
  "openTypeNameWWSFamilyName",
  "openTypeNameWWSSubfamilyName",
  "openTypeNameUniqueID",
  "postscriptFullName",
  "macintoshFONDName",
];

export function postscriptName(family: string, style: string): string {
  const clean = (s: string) => s.replace(/[\s[\](){}<>/%]/g, "").replace(/[^\x21-\x7e]/g, "");
  return `${clean(family)}-${clean(style)}`.slice(0, 63);
}

function textField(fields: PlistDict, key: string): string | undefined {
  const v = fields[key];
  return v?.t === "string" ? v.v : undefined;
}

export function instanceInfo(base: PlistDict, masters: readonly { fields: PlistDict; weight: number }[], instance: InstanceRecord, weightClass: number | null): PlistDict {
  const out: Record<string, PlistValue> = { ...base };
  for (const key of DROP) delete out[key];
  for (const [key, value] of Object.entries(base)) {
    if (KEEP_AS_IS.has(key) || (value.t !== "integer" && value.t !== "real")) continue;
    const all = masters.map((m) => m.fields[key]);
    if (!all.every((v) => v && (v.t === "integer" || v.t === "real"))) continue;
    const mixed = masters.reduce((sum, m, i) => sum + m.weight * (all[i] as { v: number }).v, 0);
    out[key] = value.t === "integer" ? { t: "integer", v: Math.round(mixed) } : { t: "real", v: Math.round(mixed * 1000) / 1000 };
  }
  const family = instance.familyName ?? textField(base, "familyName") ?? "Untitled";
  const style = instance.styleName ?? instance.name;
  out.familyName = { t: "string", v: family };
  out.styleName = { t: "string", v: style };
  out.postscriptFontName = { t: "string", v: instance.postscriptName ?? postscriptName(family, style) };
  if (weightClass !== null) out.openTypeOS2WeightClass = { t: "integer", v: Math.max(1, Math.min(1000, Math.round(weightClass))) };
  return out;
}

export function buildInstances(
  store: DocumentStore,
  interpolation: InterpolationAccess,
  ordered: (source: string, layer: string) => readonly { readonly name: string }[],
  features: (source: string, code: string) => string,
): InstanceBuilds {
  const space = interpolation.space();
  const ds = store.get<DesignspaceRecord>(keys.designspace());
  if (typeof space === "string" || !ds) return { builds: [], fallbacks: [] };
  const sid = space.sources[space.defaultIndex];
  const layer = space.layers[space.defaultIndex];
  const source = store.get<SourceRecord>(keys.source(sid));
  if (!source) return { builds: [], fallbacks: [] };
  const names = ordered(sid, layer).map((r) => r.name);
  const fallbacks = names.filter((n) => interpolation.problems(n).some(isBlocking));
  const info = store.get<InfoRecord>(keys.info(sid))?.fields ?? {};
  const groups: Record<string, readonly string[]> = {};
  for (const k of store.list(keys.groupsOf(sid))) {
    const g = store.get<GroupRecord>(k);
    if (g) groups[g.name] = g.members;
  }
  const code = store.get<FeaturesRecord>(keys.features(sid))?.text ?? "";
  const generated = features(sid, code).trim();
  const featureText = generated ? `${code.trimEnd()}${code.trim() ? "\n\n" : ""}${generated}\n` : code;
  const wght = space.axes.find((a) => a.tag === "wght");

  const builds = ds.instances.map((instance): InstanceBuild => {
    const at = interpolation.ruled(instance.location);
    const glyphs: GlyphChange[] = names.flatMap((name) => {
      const g = at(name);
      if (!g) return [];
      const { kind: _kind, ...data } = { ...g, width: Math.round(g.width) } as GlyphRecord;
      return [{ layer, name, glyph: data }];
    });
    const weights = interpolation.fullMasterWeights(instance.location);
    const pairs = new Map<string, [string, string, number]>();
    for (const { source: master, weight } of weights) {
      if (!weight) continue;
      for (const k of store.list(keys.kernOf(master))) {
        const r = store.get<KerningRecord>(k);
        if (!r) continue;
        const id = `${r.first}\u0000${r.second}`;
        const entry = pairs.get(id) ?? [r.first, r.second, 0];
        entry[2] += weight * r.value;
        pairs.set(id, entry);
      }
    }
    const kerning = [...pairs.values()].map(([a, b, v]) => [a, b, Math.round(v)] as [string, string, number]).filter(([, , v]) => v !== 0);
    const masters = weights.map((w) => ({ fields: store.get<InfoRecord>(keys.info(w.source))?.fields ?? {}, weight: w.weight }));
    const weightClass = wght ? interpolation.designToUser(wght, instance.location[wght.name] ?? interpolation.userToDesign(wght, wght.default)) : null;
    const fields = instanceInfo(info, masters, instance, weightClass);
    const stem = textField(fields, "postscriptFontName") ?? instance.name;
    return {
      stem,
      changes: { path: source.path, glyphs, layers: [], info: fields, groups, kerning, features: featureText },
    };
  });
  return { builds, fallbacks };
}
