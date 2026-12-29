import type { TxWriter } from "./document/history.ts";
import { keys, type AxisRecord, type DesignspaceRecord, type DocRecord, type InfoRecord, type InstanceRecord, type PlistDict, type PlistValue, type ProjectRecord, type SourceRecord } from "./document/model.ts";
import type { RecordReader } from "./glyphSet.ts";
import { piecewiseMap, type Location } from "./variation.ts";

export interface AxisPreset {
  readonly tag: string;
  readonly name: string;
  readonly minimum: number;
  readonly default: number;
  readonly maximum: number;
}

export const AXIS_PRESETS: readonly AxisPreset[] = [
  { tag: "wght", name: "Weight", minimum: 100, default: 400, maximum: 900 },
  { tag: "wdth", name: "Width", minimum: 75, default: 100, maximum: 125 },
  { tag: "opsz", name: "Optical size", minimum: 8, default: 14, maximum: 72 },
  { tag: "slnt", name: "Slant", minimum: -12, default: 0, maximum: 0 },
  { tag: "ital", name: "Italic", minimum: 0, default: 0, maximum: 1 },
];

const WEIGHTS: readonly (readonly [number, string])[] = [
  [100, "Thin"],
  [200, "ExtraLight"],
  [300, "Light"],
  [400, "Regular"],
  [500, "Medium"],
  [600, "SemiBold"],
  [700, "Bold"],
  [800, "ExtraBold"],
  [900, "Black"],
];

const WIDTHS: readonly (readonly [number, string])[] = [
  [50, "UltraCondensed"],
  [62.5, "ExtraCondensed"],
  [75, "Condensed"],
  [87.5, "SemiCondensed"],
  [100, "Regular"],
  [112.5, "SemiExpanded"],
  [125, "Expanded"],
  [150, "ExtraExpanded"],
  [200, "UltraExpanded"],
];

function nearest(table: readonly (readonly [number, string])[], value: number): string {
  return table.reduce((best, row) => (Math.abs(row[0] - value) < Math.abs(best[0] - value) ? row : best))[1];
}

export function styleAt(tag: string, value: number): string {
  if (tag === "wght") return nearest(WEIGHTS, value);
  if (tag === "wdth") return nearest(WIDTHS, value);
  if (tag === "opsz") return value >= 24 ? "Display" : value <= 10 ? "Caption" : "Text";
  if (tag === "slnt") return value === 0 ? "Regular" : "Oblique";
  if (tag === "ital") return value === 0 ? "Regular" : "Italic";
  return "";
}

const plain = (style: string) => style.toLowerCase().replace(/[^a-z]/g, "");

export function valueOfStyle(tag: string, style: string, weightClass: number | null): number {
  const preset = AXIS_PRESETS.find((p) => p.tag === tag);
  const name = plain(style);
  const table = tag === "wght" ? WEIGHTS : tag === "wdth" ? WIDTHS : [];
  const named = [...table].sort((a, b) => b[1].length - a[1].length).find(([, label]) => name.includes(plain(label)));
  if (named) return named[0];
  if (tag === "wght" && weightClass !== null) return weightClass;
  if (tag === "ital" && name.includes("italic")) return 1;
  if (tag === "slnt" && /italic|oblique/.test(name)) return -12;
  return preset?.default ?? 0;
}

export function partnerValue(tag: string, value: number): number {
  switch (tag) {
    case "wght":
      return value >= 600 ? 400 : 700;
    case "wdth":
      return value >= 100 ? 75 : 100;
    case "opsz":
      return value >= 24 ? 14 : 72;
    case "slnt":
      return value === 0 ? -12 : 0;
    case "ital":
      return value === 0 ? 1 : 0;
    default:
      return value === 100 ? 0 : 100;
  }
}

export function validTag(tag: string): boolean {
  return /^[A-Za-z][A-Za-z0-9]{3}$/.test(tag);
}

export function toDesign(axes: readonly AxisRecord[], user: Location): Record<string, number> {
  return Object.fromEntries(axes.map((a) => [a.name, piecewiseMap(user[a.name] ?? a.default, a.map)]));
}

const same = (a: number, b: number) => Math.abs(a - b) < 1e-6;

function sameSpot(axes: readonly AxisRecord[], a: Location, b: Location): boolean {
  return axes.every((axis) => {
    const fallback = piecewiseMap(axis.default, axis.map);
    return same(a[axis.name] ?? fallback, b[axis.name] ?? fallback);
  });
}

export function masterAt(ds: DesignspaceRecord, user: Location): string | null {
  const at = toDesign(ds.axes, user);
  return ds.masters.find((m) => sameSpot(ds.axes, m.location, at))?.name ?? null;
}

export function widened(axes: readonly AxisRecord[], user: Location): readonly AxisRecord[] {
  return axes.map((a) => {
    const v = user[a.name] ?? a.default;
    return v >= a.minimum && v <= a.maximum ? a : { ...a, minimum: Math.min(a.minimum, v), maximum: Math.max(a.maximum, v) };
  });
}

const STYLE_FIELDS = [
  "styleMapFamilyName",
  "styleMapStyleName",
  "openTypeNamePreferredFamilyName",
  "openTypeNamePreferredSubfamilyName",
  "openTypeNameCompatibleFullName",
  "openTypeNameWWSFamilyName",
  "openTypeNameWWSSubfamilyName",
  "openTypeNameUniqueID",
  "postscriptFontName",
  "postscriptFullName",
  "postscriptWeightName",
  "postscriptUniqueID",
  "macintoshFONDName",
];

export function masterInfo(base: PlistDict, name: string, axes: readonly AxisRecord[], user: Location): PlistDict {
  const out: Record<string, PlistValue> = { ...base, styleName: { t: "string", v: name } };
  for (const key of STYLE_FIELDS) delete out[key];
  const at = (tag: string) => {
    const axis = axes.find((a) => a.tag === tag);
    return axis ? (user[axis.name] ?? axis.default) : null;
  };
  const weight = at("wght");
  const width = at("wdth");
  const slant = at("slnt");
  if (weight !== null) out.openTypeOS2WeightClass = { t: "integer", v: Math.max(1, Math.min(1000, Math.round(weight))) };
  if (width !== null) out.openTypeOS2WidthClass = { t: "integer", v: WIDTHS.findIndex(([, label]) => label === nearest(WIDTHS, width)) + 1 };
  if (slant !== null) out.italicAngle = Number.isInteger(slant) ? { t: "integer", v: slant } : { t: "real", v: slant };
  return out;
}

const single = (sid: string) => [keys.source(sid), keys.info(sid), keys.lib(sid), keys.features(sid)];

function recordKeys(store: RecordReader, sid: string): string[] {
  const layers = store.get<SourceRecord>(keys.source(sid))?.layers ?? [];
  const many = [keys.groupsOf(sid), keys.kernOf(sid), ...layers.map((l) => keys.glyphsOf(sid, l))];
  return [...single(sid), ...layers.map((l) => keys.layer(sid, l)), ...many.flatMap((prefix) => store.list(prefix))].filter((key) => store.get(key) !== undefined);
}

export interface MasterCopy {
  readonly from: string;
  readonly path: string;
  readonly name: string;
  readonly at: Location;
  readonly instance: boolean;
}

export function sourceId(beside: string, path: string): string {
  return beside.replace(/[^\\/]*$/, "") + (path.split(/[\\/]/).pop() ?? path);
}

export function writeMaster(store: RecordReader, tx: TxWriter, copy: MasterCopy): string | null {
  const project = tx.get<ProjectRecord>(keys.project());
  const ds = tx.get<DesignspaceRecord>(keys.designspace());
  const source = store.get<SourceRecord>(keys.source(copy.from));
  if (!project || !ds || !source) return null;
  const id = sourceId(source.id, copy.path);
  if (project.sources.includes(id)) return null;
  const axes = widened(ds.axes, copy.at);
  const location = toDesign(axes, copy.at);
  const [fromTail, toTail] = [encodeURIComponent(copy.from), encodeURIComponent(id)];
  for (const key of recordKeys(store, copy.from)) {
    const record = store.get<DocRecord>(key)!;
    const colon = key.indexOf(":") + 1;
    tx.set(key.slice(0, colon) + toTail + key.slice(colon + fromTail.length), record);
  }
  tx.set(keys.source(id), { kind: "source", id, name: copy.name, path: copy.path, location, layers: source.layers, origin: source.origin ?? source.path });
  tx.set(keys.info(id), { kind: "info", fields: masterInfo(store.get<InfoRecord>(keys.info(copy.from))?.fields ?? {}, copy.name, axes, copy.at) });
  tx.set(keys.project(), { ...project, sources: [...project.sources, id] });
  const masters = [...ds.masters, { source: id, name: copy.name, location }];
  const styles: InstanceRecord[] = [];
  if (copy.instance) {
    for (const m of ds.instances.length === 0 ? masters.filter((m) => !m.layer) : masters.slice(-1)) {
      if ([...ds.instances, ...styles].some((i) => sameSpot(axes, i.location, m.location))) continue;
      styles.push({ name: m.name, styleName: m.name, location: m.location });
    }
  }
  tx.set(keys.designspace(), { ...ds, axes, masters, instances: [...ds.instances, ...styles] });
  return id;
}

export function defaultMaster(ds: DesignspaceRecord): string | null {
  const at = toDesign(ds.axes, {});
  return ds.masters.find((m) => !m.layer && sameSpot(ds.axes, m.location, at))?.source ?? null;
}

export function canRemoveMaster(project: ProjectRecord, ds: DesignspaceRecord, sid: string): boolean {
  return project.sources.length > 1 && project.sources.includes(sid) && defaultMaster(ds) !== sid;
}

export function removeMaster(store: RecordReader, tx: TxWriter, sid: string): boolean {
  const project = tx.get<ProjectRecord>(keys.project());
  const ds = tx.get<DesignspaceRecord>(keys.designspace());
  if (!project || !ds || !canRemoveMaster(project, ds, sid)) return false;
  for (const key of recordKeys(store, sid)) tx.delete(key);
  tx.set(keys.project(), { ...project, sources: project.sources.filter((s) => s !== sid) });
  tx.set(keys.designspace(), { ...ds, masters: ds.masters.filter((m) => m.source !== sid) });
  return true;
}

export type AxisProblem = "tag" | "used" | "range";

export function axisProblem(axes: readonly AxisRecord[], axis: AxisPreset): AxisProblem | null {
  if (!validTag(axis.tag)) return "tag";
  if (axes.some((a) => a.tag === axis.tag || a.name.toLowerCase() === axis.name.trim().toLowerCase())) return "used";
  return axis.minimum <= axis.default && axis.default <= axis.maximum && axis.minimum < axis.maximum ? null : "range";
}

export function addAxis(ds: DesignspaceRecord, axis: AxisPreset): DesignspaceRecord {
  const name = axis.name.trim();
  const place = <T extends { readonly location: Location }>(items: readonly T[]) => items.map((m) => ({ ...m, location: { ...m.location, [name]: axis.default } }));
  return { ...ds, axes: [...ds.axes, { ...axis, name, map: [], hidden: false }], masters: place(ds.masters), instances: place(ds.instances) };
}

export function canRemoveAxis(ds: DesignspaceRecord, name: string): boolean {
  const axis = ds.axes.find((a) => a.name === name);
  if (!axis || ds.axes.length < 2) return false;
  const fallback = piecewiseMap(axis.default, axis.map);
  const moved = ds.masters.some((m) => !same(m.location[name] ?? fallback, fallback));
  const ruled = (ds.rules ?? []).some((r) => r.conditionSets.some((set) => set.some((c) => c.name === name)));
  return !moved && !ruled;
}

export function removeAxis(ds: DesignspaceRecord, name: string): DesignspaceRecord {
  if (!canRemoveAxis(ds, name)) return ds;
  const without = <T extends { readonly location: Location }>(items: readonly T[]) =>
    items.map((m) => ({ ...m, location: Object.fromEntries(Object.entries(m.location).filter(([key]) => key !== name)) }));
  const axes = ds.axes.filter((a) => a.name !== name);
  const instances = without(ds.instances).filter((inst, i, all) => all.findIndex((other) => sameSpot(axes, other.location, inst.location)) === i);
  return { ...ds, axes, masters: without(ds.masters), instances };
}
