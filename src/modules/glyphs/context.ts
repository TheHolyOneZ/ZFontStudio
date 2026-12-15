import { kernLookup, type GlyphRecord, type InfoRecord, type PlistValue, type StudioApi } from "../../core/api.ts";

const cmaps = new WeakMap<StudioApi, { readonly key: string; readonly map: Map<number, string> }>();

export function cmapOf(api: StudioApi, source: string, layer: string): Map<number, string> {
  const key = `${api.document.structure()}|${source}|${layer}`;
  const hit = cmaps.get(api);
  if (hit?.key === key) return hit.map;
  const map = new Map<number, string>();
  for (const row of api.glyphs.ordered(source, layer)) {
    const g = api.document.get<GlyphRecord>(api.keys.glyph(source, layer, row.name));
    for (const u of g?.unicodes ?? []) if (!map.has(u)) map.set(u, row.name);
  }
  cmaps.set(api, { key, map });
  return map;
}

export function namesIn(text: string, cmap: ReadonlyMap<number, string>, exists: (name: string) => boolean): string[] {
  const out: string[] = [];
  const pattern = /\/([A-Za-z_.][\w.-]*) ?|([\s\S])/gu;
  for (const m of text.matchAll(pattern)) {
    if (m[1] !== undefined) {
      if (exists(m[1])) out.push(m[1]);
      continue;
    }
    const name = cmap.get(m[2].codePointAt(0)!);
    if (name) out.push(name);
  }
  return out;
}

export interface Neighbour {
  readonly name: string;
  readonly x: number;
}

export function neighboursOf(api: StudioApi, g: GlyphRecord, before: string, after: string): Neighbour[] {
  const ref = api.glyph.get();
  const layer = ref ? api.glyphs.defaultLayer(ref.source) : null;
  if (!ref || !layer || (!before && !after)) return [];
  const cmap = cmapOf(api, ref.source, layer);
  const lookup = api.glyphs.lookup(ref.source, layer);
  const exists = (n: string) => lookup(n) !== undefined;
  const table = api.glyphs.kerning(ref.source);
  const kern = (a: string, b: string) => kernLookup(table, a, b)?.value ?? 0;
  const out: Neighbour[] = [];
  let x = 0;
  let next = g.name;
  for (const name of namesIn(before, cmap, exists).reverse()) {
    x -= (name === g.name ? g.width : (lookup(name)?.width ?? 0)) + kern(name, next);
    out.push({ name, x });
    next = name;
  }
  x = g.width;
  let prev = g.name;
  for (const name of namesIn(after, cmap, exists)) {
    x += kern(prev, name);
    out.push({ name, x });
    x += name === g.name ? g.width : (lookup(name)?.width ?? 0);
    prev = name;
  }
  return out;
}

const number = (v: PlistValue) => (v.t === "integer" || v.t === "real" ? v.v : null);

export function zonesOf(api: StudioApi, source: string): [number, number][] {
  const fields = api.document.get<InfoRecord>(api.keys.info(source))?.fields;
  const out: [number, number][] = [];
  for (const key of ["postscriptBlueValues", "postscriptOtherBlues"]) {
    const list = fields?.[key];
    if (list?.t !== "array") continue;
    const values = list.v.map(number);
    for (let i = 0; i + 1 < values.length; i += 2) {
      const [a, b] = [values[i], values[i + 1]];
      if (a !== null && b !== null) out.push(a < b ? [a, b] : [b, a]);
    }
  }
  return out;
}

export interface ContextText {
  readonly before: string;
  readonly after: string;
}

export const CONTEXT_SETTING = "glyphs.context-map";

const NO_CONTEXT: ContextText = Object.freeze({ before: "", after: "" });

export function parseContextMap(raw: string): ReadonlyMap<string, ContextText> {
  const out = new Map<string, ContextText>();
  try {
    const value: unknown = JSON.parse(raw);
    if (value === null || typeof value !== "object" || Array.isArray(value)) return out;
    for (const [path, entry] of Object.entries(value)) {
      if (!path || entry === null || typeof entry !== "object") continue;
      const { before, after } = entry as Record<string, unknown>;
      const text = { before: typeof before === "string" ? before : "", after: typeof after === "string" ? after : "" };
      if (text.before || text.after) out.set(path, text);
    }
  } catch {
    return out;
  }
  return out;
}

export function withContext(map: ReadonlyMap<string, ContextText>, path: string, text: ContextText): string {
  const next = new Map(map);
  if (text.before || text.after) next.set(path, { before: text.before, after: text.after });
  else next.delete(path);
  return JSON.stringify(Object.fromEntries(next));
}

const parsed = new WeakMap<StudioApi, { readonly raw: string; readonly map: ReadonlyMap<string, ContextText> }>();

function contextMap(api: StudioApi): ReadonlyMap<string, ContextText> {
  const raw = api.settings.get<string>(CONTEXT_SETTING) ?? "";
  const hit = parsed.get(api);
  if (hit?.raw === raw) return hit.map;
  const map = parseContextMap(raw);
  parsed.set(api, { raw, map });
  return map;
}

const projectPath = (api: StudioApi): string => api.project.current()?.path ?? "";

export function savedContext(api: StudioApi): ContextText {
  return contextMap(api).get(projectPath(api)) ?? NO_CONTEXT;
}

export function setContext(api: StudioApi, text: Partial<ContextText>): void {
  const path = projectPath(api);
  if (!path) return;
  const map = contextMap(api);
  api.settings.set(CONTEXT_SETTING, withContext(map, path, { ...(map.get(path) ?? NO_CONTEXT), ...text }));
}
