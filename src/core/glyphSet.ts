import type { TxWriter } from "./document/history.ts";
import { keys, parseKey, type DesignspaceRecord, type DocRecord, type FeaturesRecord, type GlyphRecord, type GroupRecord, type KerningRecord, type LibRecord, type PlistDict, type PlistValue, type ProjectRecord, type SourceRecord } from "./document/model.ts";
import { agl, glyphNameFor, defaultWidth } from "./charsets.ts";
import { decomposeComponents } from "./components.ts";
import { renameInLayers } from "./color.ts";
import { ICONS_KEY } from "./icons.ts";
import { TEMPLATE_KEY } from "./handwriting.ts";

const BACKGROUND = "public.background";
const ORDER = "public.glyphOrder";
const NAME_LISTS = [ORDER, "public.skipExportGlyphs"];
const NAME_DICTS = ["public.postscriptNames", "public.openTypeCategories", ICONS_KEY];

export interface PlannedGlyph {
  readonly name: string;
  readonly unicode: number | null;
}

export type NameProblem = "empty" | "invalid" | "long" | "taken";

export function nameProblem(name: string, taken: ReadonlySet<string>): NameProblem | null {
  if (!name) return "empty";
  if (name !== ".notdef" && !/^[A-Za-z_][A-Za-z0-9._-]*$/.test(name)) return "invalid";
  if (name.length > 63) return "long";
  return taken.has(name) ? "taken" : null;
}

function unicodeForName(name: string): number | null {
  const known = agl(name);
  if (known !== null) return known;
  const m = /^(?:uni([0-9A-F]{4})|u([0-9A-F]{4,6}))$/.exec(name);
  if (!m) return null;
  const cp = parseInt(m[1] ?? m[2], 16);
  return cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? cp : null;
}

export function planGlyphs(text: string, existing: ReadonlySet<string>, encoded: ReadonlySet<number>): { readonly add: PlannedGlyph[]; readonly present: string[]; readonly invalid: string[] } {
  const add: PlannedGlyph[] = [];
  const present: string[] = [];
  const invalid: string[] = [];
  const names = new Set(existing);
  const codes = new Set(encoded);
  const take = (name: string, unicode: number | null, shown: string) => {
    if (names.has(name) || (unicode !== null && codes.has(unicode))) {
      if (!present.includes(shown) && !add.some((a) => a.name === name)) present.push(shown);
      return;
    }
    names.add(name);
    if (unicode !== null) codes.add(unicode);
    add.push({ name, unicode });
  };
  const character = (ch: string) => {
    const cp = ch.codePointAt(0)!;
    if (/[\p{Cc}\p{Cs}\p{Cn}]/u.test(ch)) return;
    take(glyphNameFor(cp), cp, ch);
  };
  for (const token of text.split(/[\s,]+/u).filter(Boolean)) {
    const code = /^U\+([0-9A-F]{4,6})(?:-(?:U\+)?([0-9A-F]{4,6}))?$/i.exec(token);
    if (code) {
      const from = parseInt(code[1], 16);
      const to = code[2] ? parseInt(code[2], 16) : from;
      if (from > 0x10ffff || to > 0x10ffff || to < from || to - from > 0xfff) invalid.push(token);
      else for (let cp = from; cp <= to; cp++) if (cp < 0xd800 || cp > 0xdfff) character(String.fromCodePoint(cp));
      continue;
    }
    const chars = [...token];
    if (chars.length === 1) character(token);
    else if (/^[\x20-\x7e]+$/.test(token)) {
      if (nameProblem(token, new Set()) !== null) invalid.push(token);
      else take(token, unicodeForName(token), token);
    } else chars.forEach(character);
  }
  return { add, present, invalid };
}

export interface RecordReader {
  get<T extends DocRecord = DocRecord>(key: string): T | undefined;
  list(prefix: string): string[];
}

interface Places {
  readonly source: string;
  readonly layers: readonly string[];
}

function places(store: RecordReader): Places[] {
  const project = store.get<ProjectRecord>(keys.project());
  return (project?.sources ?? []).map((source) => {
    const layers = store.get<SourceRecord>(keys.source(source))?.layers ?? [];
    return { source, layers: layers.includes(BACKGROUND) ? layers : [...layers, BACKGROUND] };
  });
}

function withOrder(lib: PlistDict, change: (names: string[]) => string[]): PlistDict {
  const order = lib[ORDER];
  if (order?.t !== "array") return lib;
  const names = order.v.flatMap((v) => (v.t === "string" ? [v.v] : []));
  const next = change(names);
  return next.length === names.length && next.every((n, i) => n === names[i]) ? lib : { ...lib, [ORDER]: { t: "array", v: next.map((v): PlistValue => ({ t: "string", v })) } };
}

function editLib(store: RecordReader, tx: TxWriter, source: string, change: (lib: PlistDict) => PlistDict) {
  const key = keys.lib(source);
  const record = tx.get<LibRecord>(key) ?? store.get<LibRecord>(key);
  if (!record) return;
  const value = change(record.value);
  if (value !== record.value) tx.set(key, { ...record, value });
}

const emptyGlyph = (g: PlannedGlyph, width: number): GlyphRecord => ({ kind: "glyph", name: g.name, width, height: 0, unicodes: g.unicode === null ? [] : [g.unicode], contours: [], components: [], anchors: [], guidelines: [], lib: {} });

export function addGlyphs(store: RecordReader, tx: TxWriter, plan: readonly PlannedGlyph[], layerOf: (source: string) => string | null, upmOf: (source: string) => number) {
  for (const { source } of places(store)) {
    const layer = layerOf(source);
    if (!layer) continue;
    for (const g of plan) {
      const key = keys.glyph(source, layer, g.name);
      if (!tx.get(key)) tx.set(key, emptyGlyph(g, defaultWidth(g.unicode, upmOf(source))));
    }
    editLib(store, tx, source, (lib) => withOrder(lib, (names) => [...names, ...plan.map((g) => g.name).filter((n) => !names.includes(n))]));
  }
}

export function freeName(base: string, taken: ReadonlySet<string>): string {
  const stem = base.replace(/\.\d{3}$/, "");
  for (let n = 1; ; n++) {
    const name = `${stem}.${String(n).padStart(3, "0")}`;
    if (!taken.has(name)) return name;
  }
}

export function duplicateGlyphs(store: RecordReader, tx: TxWriter, names: readonly string[], taken: ReadonlySet<string>): string[] {
  const used = new Set(taken);
  const pairs = names.map((name) => {
    const copy = freeName(name, used);
    used.add(copy);
    return [name, copy] as const;
  });
  for (const { source, layers } of places(store)) {
    for (const layer of layers) {
      for (const [name, copy] of pairs) {
        const g = tx.get<GlyphRecord>(keys.glyph(source, layer, name));
        if (g) tx.set(keys.glyph(source, layer, copy), { ...g, name: copy, unicodes: [] });
      }
    }
    editLib(store, tx, source, (lib) =>
      withOrder(lib, (order) => order.flatMap((n) => {
        const hit = pairs.find(([from]) => from === n);
        return hit && !order.includes(hit[1]) ? [n, hit[1]] : [n];
      })),
    );
  }
  return pairs.map(([, copy]) => copy);
}

const KEYWORD_BEFORE = /\b(?:feature|script|language|languagesystem|lookup|table|include|featureNames|nameid)\s+(?:[\w.-]+\s+)?$/;

export function renameInFeatures(text: string, from: string, to: string): { readonly text: string; readonly count: number } {
  let count = 0;
  const escaped = from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`(#[^\\n]*)|("[^"]*")|(\\binclude\\s*\\([^)]*\\))|(?<![\\w.@-])(\\\\?)${escaped}(?![\\w.-])`, "g");
  const out = text.replace(pattern, (whole: string, comment?: string, quoted?: string, include?: string, slash?: string, ...rest: unknown[]) => {
    if (comment !== undefined || quoted !== undefined || include !== undefined) return whole;
    const at = rest.find((r) => typeof r === "number") as number;
    const line = text.slice(text.lastIndexOf("\n", at - 1) + 1, at);
    if (KEYWORD_BEFORE.test(line) || /\}\s*$/.test(line)) return whole;
    count++;
    return `${slash ?? ""}${to}`;
  });
  return { text: out, count };
}

export function ruleUses(store: RecordReader, name: string): boolean {
  const ds = store.get<DesignspaceRecord>(keys.designspace());
  return (ds?.rules ?? []).some((r) => r.substitutions.some(([a, b]) => a === name || b === name));
}

function renameLib(lib: PlistDict, from: string, to: string): PlistDict {
  let next: Record<string, PlistValue> = { ...lib };
  let changed = false;
  for (const key of NAME_LISTS) {
    const list = next[key];
    if (list?.t !== "array" || !list.v.some((v) => v.t === "string" && v.v === from)) continue;
    next[key] = { t: "array", v: list.v.map((v): PlistValue => (v.t === "string" && v.v === from ? { t: "string", v: to } : v)) };
    changed = true;
  }
  for (const key of NAME_DICTS) {
    const dict = next[key];
    if (dict?.t !== "dict" || !(from in dict.v)) continue;
    next[key] = { t: "dict", v: Object.fromEntries(Object.entries(dict.v).map(([k, v]) => [k === from ? to : k, v])) };
    changed = true;
  }
  const template = next[TEMPLATE_KEY];
  if (template?.t === "dict" && template.v.extras?.t === "array") {
    const extras = template.v.extras.v;
    if (extras.some((e) => e.t === "dict" && e.v.name?.t === "string" && e.v.name.v === from)) {
      next[TEMPLATE_KEY] = { t: "dict", v: { ...template.v, extras: { t: "array", v: extras.map((e): PlistValue => (e.t === "dict" && e.v.name?.t === "string" && e.v.name.v === from ? { t: "dict", v: { ...e.v, name: { t: "string", v: to } } } : e)) } } };
      changed = true;
    }
  }
  const layered = renameInLayers(next, from, to);
  if (JSON.stringify(layered) !== JSON.stringify(next)) {
    next = { ...layered };
    changed = true;
  }
  return changed ? next : lib;
}

export interface RenameResult {
  readonly components: number;
  readonly features: number;
}

export function renameGlyph(store: RecordReader, tx: TxWriter, from: string, to: string): RenameResult {
  let components = 0;
  let features = 0;
  for (const { source, layers } of places(store)) {
    for (const layer of layers) {
      for (const key of store.list(keys.glyphsOf(source, layer))) {
        const g = tx.get<GlyphRecord>(key);
        if (!g) continue;
        const uses = g.components.some((c) => c.base === from);
        if (!uses && g.name !== from) continue;
        const next: GlyphRecord = { ...g, name: g.name === from ? to : g.name, components: uses ? g.components.map((c) => (c.base === from ? { ...c, base: to } : c)) : g.components };
        if (uses) components++;
        if (g.name === from) {
          tx.delete(key);
          tx.set(keys.glyph(source, layer, to), next);
        } else tx.set(key, next);
      }
    }
    for (const key of store.list(keys.groupsOf(source))) {
      const g = store.get<GroupRecord>(key);
      if (g?.members.includes(from)) tx.set(key, { ...g, members: g.members.map((m) => (m === from ? to : m)) });
    }
    for (const key of store.list(keys.kernOf(source))) {
      const k = store.get<KerningRecord>(key);
      if (!k || (k.first !== from && k.second !== from)) continue;
      const next = { ...k, first: k.first === from ? to : k.first, second: k.second === from ? to : k.second };
      tx.delete(key);
      tx.set(keys.kern(source, next.first, next.second), next);
    }
    const fkey = keys.features(source);
    const f = store.get<FeaturesRecord>(fkey);
    if (f) {
      const renamed = renameInFeatures(f.text, from, to);
      if (renamed.count > 0) {
        features += renamed.count;
        tx.set(fkey, { ...f, text: renamed.text });
      }
    }
    editLib(store, tx, source, (lib) => renameLib(lib, from, to));
  }
  return { components, features };
}

export function deleteGlyphs(store: RecordReader, tx: TxWriter, names: readonly string[]): { readonly decomposed: number } {
  const gone = new Set(names);
  const decomposed = new Set<string>();
  for (const { source, layers } of places(store)) {
    for (const layer of layers) {
      const lookup = (name: string) => store.get<GlyphRecord>(keys.glyph(source, layer, name));
      for (const key of store.list(keys.glyphsOf(source, layer))) {
        const g = store.get<GlyphRecord>(key);
        if (!g) continue;
        if (gone.has(g.name)) {
          tx.delete(key);
          continue;
        }
        const which = new Set(g.components.flatMap((c, i) => (gone.has(c.base) && lookup(c.base) ? [i] : [])));
        if (which.size === 0) continue;
        decomposed.add(g.name);
        tx.set(key, decomposeComponents(g, lookup, which));
      }
    }
    for (const key of store.list(keys.groupsOf(source))) {
      const g = store.get<GroupRecord>(key);
      if (g?.members.some((m) => gone.has(m))) tx.set(key, { ...g, members: g.members.filter((m) => !gone.has(m)) });
    }
    for (const key of store.list(keys.kernOf(source))) {
      const k = store.get<KerningRecord>(key);
      if (k && (gone.has(k.first) || gone.has(k.second))) tx.delete(key);
    }
    editLib(store, tx, source, (lib) => {
      let next: PlistDict = lib;
      for (const name of NAME_LISTS) {
        const list = next[name];
        if (list?.t === "array" && list.v.some((v) => v.t === "string" && gone.has(v.v))) next = { ...next, [name]: { t: "array", v: list.v.filter((v) => !(v.t === "string" && gone.has(v.v))) } };
      }
      for (const name of NAME_DICTS) {
        const dict = next[name];
        if (dict?.t === "dict" && Object.keys(dict.v).some((k) => gone.has(k))) next = { ...next, [name]: { t: "dict", v: Object.fromEntries(Object.entries(dict.v).filter(([k]) => !gone.has(k))) } };
      }
      return next;
    });
  }
  return { decomposed: decomposed.size };
}

export function glyphNames(store: RecordReader): Set<string> {
  const names = new Set<string>();
  for (const { source, layers } of places(store)) for (const layer of layers) for (const key of store.list(keys.glyphsOf(source, layer))) names.add(parseKey(key).parts[2]);
  return names;
}

export type ComponentProblem = "nothing" | "mismatch";

export function makeComponent(store: RecordReader, tx: TxWriter, glyph: string, which: ReadonlySet<number>, name: string, layerOf: (source: string) => string | null): ComponentProblem | null {
  const masters = new Set<string>();
  for (const { source } of places(store)) {
    const layer = layerOf(source);
    if (layer) masters.add(keys.glyph(source, layer, glyph));
  }
  for (const m of store.get<DesignspaceRecord>(keys.designspace())?.masters ?? []) {
    const layer = m.layer ?? layerOf(m.source);
    if (layer) masters.add(keys.glyph(m.source, layer, glyph));
  }
  const found = [...masters].flatMap((key) => {
    const g = store.get<GlyphRecord>(key);
    return g ? [{ key, g, at: parseKey(key).parts }] : [];
  });
  if (found.length === 0 || which.size === 0) return "nothing";
  const count = found[0].g.contours.length;
  if (found.some((f) => f.g.contours.length !== count) || [...which].some((i) => i >= count)) return "mismatch";
  const touched = new Set<string>();
  for (const { key, g, at } of found) {
    const [source, layer] = at;
    touched.add(source);
    tx.set(keys.glyph(source, layer, name), { kind: "glyph", name, width: g.width, height: 0, unicodes: [], contours: g.contours.filter((_, i) => which.has(i)), components: [], anchors: [], guidelines: [], lib: {} });
    tx.set(key, { ...g, contours: g.contours.filter((_, i) => !which.has(i)), components: [...g.components, { base: name, transform: [1, 0, 0, 1, 0, 0] }] });
  }
  for (const source of touched) editLib(store, tx, source, (lib) => withOrder(lib, (names) => (names.includes(name) ? names : [...names, name])));
  return null;
}
