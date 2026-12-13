export type PlistValue =
  | { readonly t: "dict"; readonly v: Readonly<Record<string, PlistValue>> }
  | { readonly t: "array"; readonly v: readonly PlistValue[] }
  | { readonly t: "string"; readonly v: string }
  | { readonly t: "integer"; readonly v: number }
  | { readonly t: "real"; readonly v: number }
  | { readonly t: "bool"; readonly v: boolean }
  | { readonly t: "date"; readonly v: string }
  | { readonly t: "data"; readonly v: string };

export type PlistDict = Readonly<Record<string, PlistValue>>;

export type PointType = "move" | "line" | "offcurve" | "curve" | "qcurve";

export interface Point {
  readonly x: number;
  readonly y: number;
  readonly type: PointType;
  readonly smooth: boolean;
  readonly name?: string;
  readonly identifier?: string;
}

export interface Contour {
  readonly points: readonly Point[];
  readonly identifier?: string;
}

export type Transform = readonly [number, number, number, number, number, number];

export interface Component {
  readonly base: string;
  readonly transform: Transform;
  readonly identifier?: string;
}

export interface Anchor {
  readonly x: number;
  readonly y: number;
  readonly name?: string;
  readonly color?: string;
  readonly identifier?: string;
}

export interface Guideline {
  readonly x?: number;
  readonly y?: number;
  readonly angle?: number;
  readonly name?: string;
  readonly color?: string;
  readonly identifier?: string;
  /** Drawn as a dashed line instead of solid; toggled with Alt+double-click in the glyph editor. */
  readonly dashed?: boolean;
}

export interface GlyphImage {
  readonly fileName: string;
  readonly transform: Transform;
  readonly color?: string;
}

export interface GlyphRecord {
  readonly kind: "glyph";
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly unicodes: readonly number[];
  readonly contours: readonly Contour[];
  readonly components: readonly Component[];
  readonly anchors: readonly Anchor[];
  readonly guidelines: readonly Guideline[];
  readonly image?: GlyphImage;
  readonly note?: string;
  readonly lib: PlistDict;
}

export interface LayerRecord {
  readonly kind: "layer";
  readonly name: string;
  readonly isDefault: boolean;
  readonly color?: string;
  readonly lib: PlistDict;
}

export interface SourceRecord {
  readonly kind: "source";
  readonly id: string;
  readonly name: string;
  readonly path: string;
  readonly location: Readonly<Record<string, number>>;
  readonly layers: readonly string[];
}

export interface InfoRecord {
  readonly kind: "info";
  readonly fields: PlistDict;
}

export interface LibRecord {
  readonly kind: "lib";
  readonly value: PlistDict;
}

export interface FeaturesRecord {
  readonly kind: "features";
  readonly text: string;
}

export interface GroupRecord {
  readonly kind: "group";
  readonly name: string;
  readonly members: readonly string[];
}

export interface KerningRecord {
  readonly kind: "kern";
  readonly first: string;
  readonly second: string;
  readonly value: number;
}

export type ProjectWarning =
  | { readonly kind: "missingLayer"; readonly ufo: string; readonly layer: string; readonly folder: string }
  | { readonly kind: "sourceFailed"; readonly source: string; readonly message: string };

export type ProjectFailure =
  | { readonly kind: "notAProject" | "noSources"; readonly path: string }
  | { readonly kind: "designspace" | "ufo" | "interrupted" | "other"; readonly path: string; readonly message: string };

export interface AxisRecord {
  readonly name: string;
  readonly tag: string;
  readonly minimum: number;
  readonly default: number;
  readonly maximum: number;
  readonly map: readonly (readonly [number, number])[];
  readonly hidden: boolean;
  readonly values?: readonly number[];
}

export interface InstanceRecord {
  readonly index?: number;
  readonly name: string;
  readonly familyName?: string;
  readonly styleName?: string;
  readonly filename?: string;
  readonly postscriptName?: string;
  readonly location: Readonly<Record<string, number>>;
}

export interface MasterRecord {
  readonly index?: number;
  readonly source: string;
  readonly layer?: string;
  readonly name: string;
  readonly location: Readonly<Record<string, number>>;
}

export interface ConditionRecord {
  readonly name: string;
  readonly minimum?: number;
  readonly maximum?: number;
}

export interface RuleRecord {
  readonly name: string;
  readonly conditionSets: readonly (readonly ConditionRecord[])[];
  readonly substitutions: readonly (readonly [string, string])[];
}

export interface DesignspaceRecord {
  readonly kind: "designspace";
  readonly axes: readonly AxisRecord[];
  readonly instances: readonly InstanceRecord[];
  readonly masters: readonly MasterRecord[];
  readonly rules?: readonly RuleRecord[];
}

export interface ProjectRecord {
  readonly kind: "project";
  readonly name: string;
  readonly path: string;
  readonly format: "ufo" | "designspace";
  readonly sources: readonly string[];
  readonly warnings: readonly ProjectWarning[];
}

export type DocRecord =
  | GlyphRecord
  | LayerRecord
  | SourceRecord
  | InfoRecord
  | LibRecord
  | FeaturesRecord
  | GroupRecord
  | KerningRecord
  | DesignspaceRecord
  | ProjectRecord;

const enc = encodeURIComponent;

export const keys = {
  project: () => "project",
  designspace: () => "designspace",
  source: (sid: string) => `source:${enc(sid)}`,
  info: (sid: string) => `info:${enc(sid)}`,
  lib: (sid: string) => `lib:${enc(sid)}`,
  features: (sid: string) => `features:${enc(sid)}`,
  layer: (sid: string, layer: string) => `layer:${enc(sid)}/${enc(layer)}`,
  glyph: (sid: string, layer: string, glyph: string) => `glyph:${enc(sid)}/${enc(layer)}/${enc(glyph)}`,
  glyphsOf: (sid: string, layer: string) => `glyph:${enc(sid)}/${enc(layer)}/`,
  group: (sid: string, group: string) => `group:${enc(sid)}/${enc(group)}`,
  groupsOf: (sid: string) => `group:${enc(sid)}/`,
  kern: (sid: string, first: string, second: string) => `kern:${enc(sid)}/${enc(first)}/${enc(second)}`,
  kernOf: (sid: string) => `kern:${enc(sid)}/`,
};

export interface ParsedKey {
  kind: string;
  parts: string[];
}

export function parseKey(key: string): ParsedKey {
  const colon = key.indexOf(":");
  if (colon < 0) return { kind: key, parts: [] };
  return { kind: key.slice(0, colon), parts: key.slice(colon + 1).split("/").map(decodeURIComponent) };
}

export const FONT_SCOPE = "font";

export function scopeOf(key: string): string {
  if (!key.startsWith("glyph:")) return FONT_SCOPE;
  const parts = key.slice(6).split("/");
  return parts.length === 3 ? `glyph:${parts[0]}/${parts[2]}` : key;
}
