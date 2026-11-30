export type TokenKind = "comment" | "string" | "keyword" | "class" | "number" | "name" | "punct" | "space";

export interface Token {
  readonly kind: TokenKind;
  readonly start: number;
  readonly end: number;
}

export const KEYWORDS = new Set([
  "anchor",
  "anchorDef",
  "anon",
  "anonymous",
  "by",
  "contour",
  "cursive",
  "device",
  "enum",
  "enumerate",
  "exclude_dflt",
  "excludeDFLT",
  "feature",
  "featureNames",
  "from",
  "ignore",
  "IgnoreBaseGlyphs",
  "IgnoreLigatures",
  "IgnoreMarks",
  "include",
  "include_dflt",
  "includeDFLT",
  "language",
  "languagesystem",
  "lookup",
  "lookupflag",
  "mark",
  "MarkAttachmentType",
  "markClass",
  "nameid",
  "NULL",
  "parameters",
  "pos",
  "position",
  "required",
  "reversesub",
  "RightToLeft",
  "rsub",
  "script",
  "sizemenuname",
  "sub",
  "substitute",
  "subtable",
  "table",
  "useExtension",
  "UseMarkFilteringSet",
  "valueRecordDef",
  "cvParameters",
  "conditionset",
  "variation",
]);

const NAME_START = /[A-Za-z_.\\]/;
const NAME_CHAR = /[A-Za-z0-9_.\-+*:^`~\\]/;

const TAG_AFTER = new Set(["feature", "lookup", "script", "language", "table", "variation", "}"]);

export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  let previous = "";
  let inInclude = false;
  const push = (kind: TokenKind, end: number) => {
    const word = text.slice(i, end);
    const named = kind === "keyword" && TAG_AFTER.has(previous) ? "name" : kind;
    out.push({ kind: named, start: i, end });
    if (kind !== "space" && kind !== "comment") previous = named === "keyword" || word === "}" ? word : "";
    i = end;
  };
  while (i < text.length) {
    const c = text[i];
    if (c === "#") {
      const nl = text.indexOf("\n", i);
      push("comment", nl < 0 ? text.length : nl);
    } else if (c === '"') {
      const close = text.indexOf('"', i + 1);
      push("string", close < 0 ? text.length : close + 1);
    } else if (inInclude && c === "(") {
      push("punct", i + 1);
      const close = text.indexOf(")", i);
      const end = close < 0 ? text.length : close;
      let from = i;
      while (from < end && /\s/.test(text[from])) from++;
      let to = end;
      while (to > from && /\s/.test(text[to - 1])) to--;
      if (from > i) push("space", from);
      if (to > from) push("string", to);
      if (end > to) push("space", end);
      inInclude = false;
    } else if (/\s/.test(c)) {
      let j = i + 1;
      while (j < text.length && /\s/.test(text[j])) j++;
      push("space", j);
    } else if (c === "@") {
      let j = i + 1;
      while (j < text.length && NAME_CHAR.test(text[j])) j++;
      push("class", j);
    } else if (/[0-9-]/.test(c) && (c !== "-" || /[0-9]/.test(text[i + 1] ?? ""))) {
      let j = i + 1;
      while (j < text.length && /[0-9.]/.test(text[j])) j++;
      push("number", j);
    } else if (NAME_START.test(c)) {
      let j = i + 1;
      while (j < text.length && NAME_CHAR.test(text[j])) j++;
      const word = text.slice(i, j);
      inInclude = word === "include";
      push(KEYWORDS.has(word) ? "keyword" : "name", j);
    } else {
      push("punct", i + 1);
    }
  }
  return out;
}

export function definedClasses(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/(?:^|[\s;])(@[A-Za-z0-9_.\-]+)\s*=/g)) out.add(m[1]);
  for (const m of text.matchAll(/markClass\s+[^;]*?(@[A-Za-z0-9_.\-]+)\s*;/g)) out.add(m[1]);
  return [...out].sort();
}

export interface Completion {
  readonly from: number;
  readonly prefix: string;
  readonly items: readonly string[];
}

export function completions(text: string, caret: number, glyphs: readonly string[], limit = 8): Completion | null {
  let from = caret;
  while (from > 0 && /[A-Za-z0-9_.\-@]/.test(text[from - 1])) from--;
  const prefix = text.slice(from, caret);
  const before = text.slice(0, from);
  if (/#[^\n]*$/.test(before) || (before.split('"').length - 1) % 2 === 1) return null;
  if (prefix.startsWith("@")) {
    if (prefix.length < 1) return null;
    const items = definedClasses(text).filter((c) => c.startsWith(prefix) && c !== prefix);
    return items.length ? { from, prefix, items: items.slice(0, limit) } : null;
  }
  if (prefix.length < 2) return null;
  const lower = prefix.toLowerCase();
  const starts = glyphs.filter((g) => g.startsWith(prefix) && g !== prefix);
  const loose = glyphs.filter((g) => !g.startsWith(prefix) && g.toLowerCase().startsWith(lower));
  const words = [...KEYWORDS].filter((k) => k.startsWith(prefix) && k !== prefix);
  const items = [...new Set([...words, ...starts, ...loose])];
  return items.length ? { from, prefix, items: items.slice(0, limit) } : null;
}

export function changedEnd(before: string, after: string): number {
  let start = 0;
  const max = Math.min(before.length, after.length);
  while (start < max && before[start] === after[start]) start++;
  let tail = 0;
  while (tail < max - start && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  return after.length - tail;
}

export function sentence(message: string): string {
  return message.charAt(0).toUpperCase() + message.slice(1);
}

export function lineCol(text: string, offset: number): [number, number] {
  const before = text.slice(0, offset);
  const line = before.split("\n").length;
  const col = offset - before.lastIndexOf("\n");
  return [line, col];
}
