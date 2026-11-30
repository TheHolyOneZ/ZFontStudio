import type { PlistDict, PlistValue } from "./document/model.ts";

export type RuleField = "name" | "category" | "codepoint" | "width" | "components" | "contours" | "anchors" | "encoded" | "mark";
export type RuleOp = "contains" | "starts" | "ends" | "is" | "isNot" | "between" | "less" | "more" | "yes" | "no";

export const RULE_FIELDS: readonly RuleField[] = ["name", "category", "codepoint", "width", "contours", "components", "anchors", "encoded", "mark"];

export const FIELD_OPS: Readonly<Record<RuleField, readonly RuleOp[]>> = {
  name: ["contains", "starts", "ends", "is"],
  category: ["is", "isNot"],
  codepoint: ["between"],
  width: ["less", "more", "is"],
  contours: ["yes", "no"],
  components: ["yes", "no"],
  anchors: ["yes", "no"],
  encoded: ["yes", "no"],
  mark: ["is", "isNot"],
};

export interface SmartRule {
  readonly field: RuleField;
  readonly op: RuleOp;
  readonly value: string;
}

export interface SmartFilter {
  readonly name: string;
  readonly match: "all" | "any";
  readonly rules: readonly SmartRule[];
}

export interface GlyphFacts {
  readonly name: string;
  readonly unicode: number | null;
  readonly category: string;
  readonly width: number;
  readonly contours: number;
  readonly components: number;
  readonly anchors: number;
  readonly mark: string | null;
}

export const SMART_FILTERS_KEY = "com.zfontstudio.smartFilters";

export function parseRange(text: string): [number, number] | null {
  const m = /^\s*(?:U\+)?([0-9a-f]{1,6})\s*(?:[-–]\s*(?:U\+)?([0-9a-f]{1,6}))?\s*$/i.exec(text);
  if (!m) return null;
  const a = parseInt(m[1], 16);
  const b = m[2] ? parseInt(m[2], 16) : a;
  return [Math.min(a, b), Math.max(a, b)];
}

function number(text: string): number | null {
  const n = Number(text.trim().replace(",", "."));
  return text.trim() !== "" && Number.isFinite(n) ? n : null;
}

export function matchesRule(rule: SmartRule, g: GlyphFacts): boolean {
  const v = rule.value;
  switch (rule.field) {
    case "name": {
      const name = g.name.toLowerCase();
      const want = v.trim().toLowerCase();
      if (!want) return true;
      if (rule.op === "starts") return name.startsWith(want);
      if (rule.op === "ends") return name.endsWith(want);
      if (rule.op === "is") return name === want;
      return name.includes(want);
    }
    case "category":
      return rule.op === "isNot" ? g.category !== v : g.category === v;
    case "codepoint": {
      const range = parseRange(v);
      return range !== null && g.unicode !== null && g.unicode >= range[0] && g.unicode <= range[1];
    }
    case "width": {
      const n = number(v);
      if (n === null) return true;
      if (rule.op === "less") return g.width < n;
      if (rule.op === "more") return g.width > n;
      return g.width === n;
    }
    case "contours":
      return rule.op === "no" ? g.contours === 0 : g.contours > 0;
    case "components":
      return rule.op === "no" ? g.components === 0 : g.components > 0;
    case "anchors":
      return rule.op === "no" ? g.anchors === 0 : g.anchors > 0;
    case "encoded":
      return rule.op === "no" ? g.unicode === null : g.unicode !== null;
    case "mark":
      return rule.op === "isNot" ? g.mark !== v : g.mark === v;
  }
}

export function matchesFilter(filter: SmartFilter, g: GlyphFacts): boolean {
  if (filter.rules.length === 0) return true;
  return filter.match === "any" ? filter.rules.some((r) => matchesRule(r, g)) : filter.rules.every((r) => matchesRule(r, g));
}

const isField = (v: string): v is RuleField => (RULE_FIELDS as readonly string[]).includes(v);

export function readSmartFilters(lib: PlistDict): SmartFilter[] {
  const raw = lib[SMART_FILTERS_KEY];
  if (raw?.t !== "array") return [];
  const out: SmartFilter[] = [];
  for (const item of raw.v) {
    if (item.t !== "dict") continue;
    const name = item.v.name?.t === "string" ? item.v.name.v.trim() : "";
    if (!name || out.some((f) => f.name === name)) continue;
    const match = item.v.match?.t === "string" && item.v.match.v === "any" ? "any" : "all";
    const rules: SmartRule[] = [];
    if (item.v.rules?.t === "array") {
      for (const r of item.v.rules.v) {
        if (r.t !== "dict") continue;
        const field = r.v.field?.t === "string" ? r.v.field.v : "";
        const op = r.v.op?.t === "string" ? r.v.op.v : "";
        if (!isField(field) || !(FIELD_OPS[field] as readonly string[]).includes(op)) continue;
        rules.push({ field, op: op as RuleOp, value: r.v.value?.t === "string" ? r.v.value.v : "" });
      }
    }
    out.push({ name, match, rules });
  }
  return out;
}

export function writeSmartFilters(lib: PlistDict, filters: readonly SmartFilter[]): PlistDict {
  const next: Record<string, PlistValue> = { ...lib };
  if (filters.length === 0) {
    delete next[SMART_FILTERS_KEY];
    return next;
  }
  next[SMART_FILTERS_KEY] = {
    t: "array",
    v: filters.map((f) => ({
      t: "dict",
      v: {
        name: { t: "string", v: f.name },
        match: { t: "string", v: f.match },
        rules: {
          t: "array",
          v: f.rules.map((r) => ({ t: "dict", v: { field: { t: "string", v: r.field }, op: { t: "string", v: r.op }, value: { t: "string", v: r.value } } })),
        },
      },
    })),
  };
  return next;
}
