import type { PlistDict, PlistValue } from "../../core/api.ts";

export type NumberKind = "integer" | "number" | "unsigned";

export interface NumberSpec {
  readonly key: string;
  readonly kind: NumberKind;
  readonly min?: number;
  readonly max?: number;
}

export const FAMILY_TEXT = ["familyName", "openTypeNameDesigner", "openTypeNameDesignerURL", "openTypeNameManufacturer", "openTypeNameManufacturerURL", "copyright", "trademark", "openTypeNameLicense", "openTypeNameLicenseURL"] as const;
export const FAMILY_NUMBERS: readonly NumberSpec[] = [
  { key: "unitsPerEm", kind: "unsigned", min: 16, max: 16384 },
  { key: "versionMajor", kind: "integer", min: 0, max: 65535 },
  { key: "versionMinor", kind: "unsigned", min: 0, max: 999 },
];
export const MASTER_TEXT = ["styleName"] as const;
export const MASTER_NUMBERS: readonly NumberSpec[] = [
  { key: "ascender", kind: "number" },
  { key: "capHeight", kind: "number" },
  { key: "xHeight", kind: "number" },
  { key: "descender", kind: "number" },
  { key: "italicAngle", kind: "number", min: -90, max: 90 },
];

export function readText(fields: PlistDict | undefined, key: string): string {
  const v = fields?.[key];
  return v?.t === "string" ? v.v : "";
}

export function readNumber(fields: PlistDict | undefined, key: string): number | null {
  const v = fields?.[key];
  return v && (v.t === "integer" || v.t === "real") ? v.v : null;
}

export function withText(fields: PlistDict, key: string, text: string): PlistDict {
  const { [key]: _old, ...rest } = fields;
  return text === "" ? rest : { ...fields, [key]: { t: "string", v: text } };
}

export function numberProblem(spec: NumberSpec, n: number): "range" | "whole" | null {
  if ((spec.kind === "integer" || spec.kind === "unsigned") && !Number.isInteger(n)) return "whole";
  if (spec.min !== undefined && n < spec.min) return "range";
  if (spec.max !== undefined && n > spec.max) return "range";
  return null;
}

export function withNumber(fields: PlistDict, spec: NumberSpec, n: number | null): PlistDict {
  const { [spec.key]: old, ...rest } = fields;
  if (n === null) return rest;
  const real = spec.kind === "number" && (old?.t === "real" || !Number.isInteger(n));
  const value: PlistValue = real ? { t: "real", v: n } : { t: "integer", v: Math.round(n) };
  return { ...fields, [spec.key]: value };
}

export function differs(all: readonly (PlistDict | undefined)[], key: string): boolean {
  const seen = new Set(all.map((f) => JSON.stringify(f?.[key] ?? null)));
  return seen.size > 1;
}
