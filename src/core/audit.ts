import { glyphBounds } from "./outline.ts";
import type { InterpolationAccess } from "./designspace.ts";
import { colorProblems } from "./color.ts";
import { ligatureChars, readIcons } from "./icons.ts";
import type { DesignspaceRecord, GlyphRecord, GroupRecord, InfoRecord, KerningRecord, LayerRecord, LibRecord, ProjectRecord, SourceRecord } from "./document/model.ts";
import { keys } from "./document/model.ts";
import type { DocumentStore } from "./document/store.ts";
import { isBlocking, isNote } from "./interpolate.ts";
import { outlineIssues, type Issue } from "./quality.ts";

export type Severity = "error" | "warning" | "note";

export type AuditCode =
  | "noFamily"
  | "badUpm"
  | "duplicateUnicode"
  | "missingComponent"
  | "componentCycle"
  | "openContour"
  | "axisRange"
  | "axisPositive"
  | "axisTag"
  | "noDefaultMaster"
  | "duplicateMaster"
  | "duplicateInstance"
  | "incompatible"
  | "noNotdef"
  | "noSpace"
  | "noStyle"
  | "badVertical"
  | "clipped"
  | "badName"
  | "wrongDirection"
  | "emptyEncoded"
  | "markWidth"
  | "kernMissing"
  | "noRegular"
  | "defaultName"
  | "compatWarning"
  | "outlineNotes"
  | "colorMissing"
  | "colorIndex"
  | "colorNoPalette";

export const SEVERITY: Readonly<Record<AuditCode, Severity>> = {
  noFamily: "error",
  badUpm: "error",
  duplicateUnicode: "error",
  missingComponent: "error",
  componentCycle: "error",
  openContour: "error",
  axisRange: "error",
  axisPositive: "error",
  axisTag: "error",
  noDefaultMaster: "error",
  duplicateMaster: "error",
  duplicateInstance: "error",
  incompatible: "error",
  noNotdef: "warning",
  noSpace: "warning",
  noStyle: "warning",
  badVertical: "warning",
  clipped: "warning",
  badName: "warning",
  wrongDirection: "warning",
  emptyEncoded: "warning",
  markWidth: "warning",
  kernMissing: "warning",
  noRegular: "warning",
  defaultName: "warning",
  compatWarning: "warning",
  outlineNotes: "note",
  colorMissing: "error",
  colorIndex: "error",
  colorNoPalette: "error",
};

export interface AuditFinding {
  readonly code: AuditCode;
  readonly severity: Severity;
  readonly source?: string;
  readonly glyphs?: readonly string[];
  readonly vars: Readonly<Record<string, string | number>>;
}

export interface AuditReport {
  readonly findings: readonly AuditFinding[];
  readonly errors: number;
  readonly warnings: number;
  readonly notes: number;
  readonly glyphs: number;
}

const MARK_RANGES: readonly (readonly [number, number])[] = [
  [0x0300, 0x036f],
  [0x0483, 0x0489],
  [0x0591, 0x05bd],
  [0x0610, 0x061a],
  [0x064b, 0x065f],
  [0x1ab0, 0x1aff],
  [0x1dc0, 0x1dff],
  [0x20d0, 0x20ff],
  [0xfe20, 0xfe2f],
];

const BLANK = new Set([0x0000, 0x0009, 0x000a, 0x000d, 0x0020, 0x00a0, 0x00ad, 0x034f, 0x061c, 0x115f, 0x1160, 0x1680, 0x180e, 0x200b, 0x200c, 0x200d, 0x200e, 0x200f, 0x2028, 0x2029, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x202f, 0x205f, 0x2060, 0x2061, 0x2062, 0x2063, 0x2064, 0x206a, 0x206b, 0x206c, 0x206d, 0x206e, 0x206f, 0x3000, 0x3164, 0xfeff, 0xffa0]);

export const isMark = (u: number) => MARK_RANGES.some(([a, b]) => u >= a && u <= b);
export const isBlank = (u: number) => BLANK.has(u) || (u >= 0x2000 && u <= 0x200a) || (u >= 0xfe00 && u <= 0xfe0f) || (u >= 0xe0100 && u <= 0xe01ef);

const NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
export const validGlyphName = (name: string) => name === ".notdef" || name === ".null" || (name.length <= 63 && NAME_PATTERN.test(name));

const AXIS_LIMITS: Readonly<Record<string, readonly [number, number]>> = {
  wght: [1, 1000],
  slnt: [-90, 90],
  ital: [0, 1],
};
const POSITIVE_AXES = new Set(["wdth", "opsz"]);

function num(info: InfoRecord | undefined, key: string): number | null {
  const v = info?.fields[key];
  return v && (v.t === "integer" || v.t === "real") ? v.v : null;
}

function str(info: InfoRecord | undefined, key: string): string | null {
  const v = info?.fields[key];
  return v && v.t === "string" ? v.v : null;
}

const issueCache = new WeakMap<GlyphRecord, readonly Issue[]>();

function issuesOf(g: GlyphRecord): readonly Issue[] {
  let v = issueCache.get(g);
  if (!v) {
    v = outlineIssues(g);
    issueCache.set(g, v);
  }
  return v;
}

function defaultLayer(store: DocumentStore, sid: string): string | null {
  const source = store.get<SourceRecord>(keys.source(sid));
  if (!source) return null;
  return source.layers.find((l) => store.get<LayerRecord>(keys.layer(sid, l))?.isDefault) ?? source.layers[0] ?? null;
}

function glyphsOf(store: DocumentStore, sid: string, layer: string): GlyphRecord[] {
  const out: GlyphRecord[] = [];
  for (const key of store.list(keys.glyphsOf(sid, layer))) {
    const g = store.get<GlyphRecord>(key);
    if (g) out.push(g);
  }
  return out;
}

function cycles(byName: ReadonlyMap<string, GlyphRecord>): string[] {
  const state = new Map<string, 1 | 2>();
  const bad = new Set<string>();
  const visit = (name: string, stack: string[]) => {
    const s = state.get(name);
    if (s === 2) return;
    if (s === 1) {
      for (const n of stack.slice(stack.indexOf(name))) bad.add(n);
      return;
    }
    state.set(name, 1);
    const g = byName.get(name);
    if (g) for (const c of g.components) if (byName.has(c.base)) visit(c.base, [...stack, c.base]);
    state.set(name, 2);
  };
  for (const name of byName.keys()) visit(name, [name]);
  return [...bad].sort();
}

function auditSource(store: DocumentStore, sid: string, out: AuditFinding[]): number {
  const add = (code: AuditCode, vars: Record<string, string | number> = {}, glyphs?: readonly string[]) => out.push({ code, severity: SEVERITY[code], source: sid, vars, ...(glyphs ? { glyphs } : {}) });
  const info = store.get<InfoRecord>(keys.info(sid));
  const layer = defaultLayer(store, sid);
  const glyphs = layer ? glyphsOf(store, sid, layer) : [];
  const byName = new Map(glyphs.map((g) => [g.name, g] as const));
  const family = str(info, "familyName");
  if (!family || !family.trim()) add("noFamily");
  const style = str(info, "styleName");
  if (!style || !style.trim()) add("noStyle");
  const upm = num(info, "unitsPerEm");
  if (upm === null || upm < 16 || upm > 16384) add("badUpm", { value: upm ?? "" });
  const ascender = num(info, "ascender");
  const descender = num(info, "descender");
  if ((ascender !== null && ascender <= 0) || (descender !== null && descender > 0)) add("badVertical", { ascender: ascender ?? "", descender: descender ?? "" });
  if (!byName.has(".notdef")) add("noNotdef");
  const unicodes = new Map<number, string[]>();
  for (const g of glyphs) for (const u of g.unicodes) unicodes.set(u, [...(unicodes.get(u) ?? []), g.name]);
  if (!unicodes.has(0x20)) add("noSpace");
  const dup = [...unicodes.entries()].filter(([, names]) => names.length > 1).sort((a, b) => a[0] - b[0]);
  if (dup.length > 0) add("duplicateUnicode", { count: dup.length, list: dup.slice(0, 6).map(([u, names]) => `U+${u.toString(16).toUpperCase().padStart(4, "0")} ${names.join(", ")}`).join("; ") }, dup.flatMap(([, names]) => names));
  const badNames = glyphs.filter((g) => !validGlyphName(g.name)).map((g) => g.name);
  if (badNames.length > 0) add("badName", { count: badNames.length }, badNames);
  const missing = glyphs.filter((g) => g.components.some((c) => !byName.has(c.base))).map((g) => g.name);
  if (missing.length > 0) add("missingComponent", { count: missing.length }, missing);
  const cyc = cycles(byName);
  if (cyc.length > 0) add("componentCycle", { count: cyc.length }, cyc);
  const open: string[] = [];
  const direction: string[] = [];
  const other: string[] = [];
  for (const g of glyphs) {
    const issues = issuesOf(g);
    if (issues.length === 0) continue;
    if (issues.some((i) => i.kind === "open")) open.push(g.name);
    if (issues.some((i) => i.kind === "direction")) direction.push(g.name);
    if (issues.some((i) => i.kind !== "open" && i.kind !== "direction")) other.push(g.name);
  }
  if (open.length > 0) add("openContour", { count: open.length }, open);
  if (direction.length > 0) add("wrongDirection", { count: direction.length }, direction);
  const typed = new Set(ligatureChars(readIcons(store.get<LibRecord>(keys.lib(sid))?.value ?? {}).values()));
  const empty = glyphs.filter((g) => g.unicodes.length > 0 && g.contours.length === 0 && g.components.length === 0 && !g.unicodes.some(isBlank) && !(g.width === 0 && g.unicodes.every((u) => typed.has(u)))).map((g) => g.name);
  if (empty.length > 0) add("emptyEncoded", { count: empty.length }, empty);
  const marks = glyphs.filter((g) => g.width !== 0 && g.unicodes.length > 0 && g.unicodes.every(isMark)).map((g) => g.name);
  if (marks.length > 0) add("markWidth", { count: marks.length }, marks);
  const winAscent = num(info, "openTypeOS2WinAscent");
  const winDescent = num(info, "openTypeOS2WinDescent");
  if (winAscent !== null || winDescent !== null) {
    const lookup = (n: string) => byName.get(n);
    const clipped: string[] = [];
    for (const g of glyphs) {
      if (g.contours.length === 0 && g.components.length === 0) continue;
      const box = glyphBounds(g, lookup);
      if (!box) continue;
      if ((winAscent !== null && box.yMax > winAscent) || (winDescent !== null && box.yMin < -winDescent)) clipped.push(g.name);
    }
    if (clipped.length > 0) add("clipped", { count: clipped.length, ascent: winAscent ?? "", descent: winDescent ?? "" }, clipped);
  }
  const groups = new Set<string>();
  for (const key of store.list(keys.groupsOf(sid))) {
    const g = store.get<GroupRecord>(key);
    if (g) groups.add(g.name);
  }
  const badPairs: string[] = [];
  for (const key of store.list(keys.kernOf(sid))) {
    const k = store.get<KerningRecord>(key);
    if (!k) continue;
    const known = (side: string) => (side.startsWith("public.kern") ? groups.has(side) : byName.has(side));
    if (!known(k.first) || !known(k.second)) badPairs.push(`${k.first} ${k.second}`);
  }
  if (badPairs.length > 0) add("kernMissing", { count: badPairs.length, list: badPairs.slice(0, 4).join(", ") });
  const lib = store.get<LibRecord>(keys.lib(sid));
  if (lib) {
    const problems = colorProblems(lib.value, (n) => byName.has(n));
    const by = (kind: string) => [...new Set(problems.filter((p) => p.kind === kind).map((p) => p.glyph))].sort();
    const missingColor = by("missingGlyph");
    const badIndex = by("badIndex");
    const noPalette = by("noPalette");
    if (missingColor.length > 0) add("colorMissing", { count: missingColor.length }, missingColor);
    if (badIndex.length > 0) add("colorIndex", { count: badIndex.length }, badIndex);
    if (noPalette.length > 0) add("colorNoPalette", { count: noPalette.length }, noPalette);
  }
  if (other.length > 0) add("outlineNotes", { count: other.length }, other);
  return glyphs.length;
}

function auditDesignspace(store: DocumentStore, interpolation: InterpolationAccess, out: AuditFinding[]) {
  const ds = store.get<DesignspaceRecord>(keys.designspace());
  if (!ds) return;
  const add = (code: AuditCode, vars: Record<string, string | number> = {}, glyphs?: readonly string[]) => out.push({ code, severity: SEVERITY[code], vars, ...(glyphs ? { glyphs } : {}) });
  for (const axis of ds.axes) {
    if (!/^[\x20-\x7e]{4}$/.test(axis.tag) || /^ /.test(axis.tag)) add("axisTag", { axis: axis.name, tag: axis.tag });
    const limit = AXIS_LIMITS[axis.tag];
    if (limit && (axis.minimum < limit[0] || axis.maximum > limit[1])) add("axisRange", { axis: axis.name, tag: axis.tag, minimum: axis.minimum, maximum: axis.maximum, low: limit[0], high: limit[1] });
    if (POSITIVE_AXES.has(axis.tag) && axis.minimum <= 0) add("axisPositive", { axis: axis.name, tag: axis.tag, minimum: axis.minimum });
  }
  const space = interpolation.space();
  if (space === "noDefault") add("noDefaultMaster");
  else if (space === "duplicate") add("duplicateMaster");
  const seen = new Map<string, number>();
  for (const inst of ds.instances) {
    const name = `${inst.familyName ?? ""}\u0000${inst.styleName ?? inst.name}`;
    seen.set(name, (seen.get(name) ?? 0) + 1);
  }
  const dupes = [...seen.entries()].filter(([, n]) => n > 1).map(([k]) => k.split("\u0000")[1]);
  if (dupes.length > 0) add("duplicateInstance", { count: dupes.length, list: dupes.join(", ") });
  if (ds.instances.length > 0 && ds.axes.some((a) => a.tag === "wght") && !ds.instances.some((i) => (i.styleName ?? i.name).trim().toLowerCase() === "regular" || /(^|\s)regular$/i.test(i.styleName ?? i.name))) add("noRegular");
  const atDefault = ds.instances.find((i) => ds.axes.every((a) => (i.location[a.name] ?? a.default) === a.default));
  const defaultMaster = typeof space === "string" ? null : space.sources[space.defaultIndex];
  if (atDefault && defaultMaster) {
    const masterStyle = str(store.get<InfoRecord>(keys.info(defaultMaster)), "styleName");
    const instanceStyle = atDefault.styleName ?? atDefault.name;
    if (masterStyle && instanceStyle && masterStyle.trim() !== instanceStyle.trim()) add("defaultName", { instance: instanceStyle, master: masterStyle });
  }
  if (typeof space === "string") return;
  const names = new Set<string>();
  space.sources.forEach((sid, i) => {
    for (const g of glyphsOf(store, sid, space.layers[i])) names.add(g.name);
  });
  const blocking: string[] = [];
  const warnings: string[] = [];
  for (const name of [...names].sort()) {
    const problems = interpolation.problems(name).filter((p) => !isNote(p));
    if (problems.length === 0) continue;
    if (problems.some(isBlocking)) blocking.push(name);
    else warnings.push(name);
  }
  if (blocking.length > 0) add("incompatible", { count: blocking.length }, blocking);
  if (warnings.length > 0) add("compatWarning", { count: warnings.length }, warnings);
}

const ORDER: Readonly<Record<Severity, number>> = { error: 0, warning: 1, note: 2 };

export function auditFont(store: DocumentStore, interpolation: InterpolationAccess): AuditReport {
  const project = store.get<ProjectRecord>(keys.project());
  const out: AuditFinding[] = [];
  let glyphs = 0;
  for (const sid of project?.sources ?? []) glyphs += auditSource(store, sid, out);
  auditDesignspace(store, interpolation, out);
  out.sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
  return {
    findings: out,
    errors: out.filter((f) => f.severity === "error").length,
    warnings: out.filter((f) => f.severity === "warning").length,
    notes: out.filter((f) => f.severity === "note").length,
    glyphs,
  };
}
