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

const stashCache = new WeakMap<StudioApi, { readonly raw: string; readonly map: Map<string, ContextText> }>();

const currentPath = (api: StudioApi): string => api.project.current()?.path ?? "";

/**
 * The JSON stash of context text the user typed, keyed by project path, so
 * every open font remembers its own Before/After test text.
 */
function stash(api: StudioApi): Map<string, ContextText> {
  const raw = api.settings.get<string>("glyphs.context-map");
  const hit = stashCache.get(api);
  if (hit?.raw === raw) return hit.map;
  const map = new Map<string, ContextText>();
  try {
    for (const entry of JSON.parse(raw) as [string, ContextText][]) map.set(entry[0], entry[1]);
  } catch {
    // A corrupt or legacy value simply starts over empty.
  }
  stashCache.set(api, { raw, map });
  return map;
}

/** The before/after text saved for the current font ("" when never set). */
export function savedContext(api: StudioApi): ContextText {
  return stash(api).get(currentPath(api)) ?? { before: "", after: "" };
}

/** Remembers the before/after text for the current font, per open tab. */
export function setContext(api: StudioApi, side: keyof ContextText, value: string): void {
  const path = currentPath(api);
  if (!path) return;
  const map = stash(api);
  const current = map.get(path) ?? { before: "", after: "" };
  map.set(path, { ...current, [side]: value });
  api.settings.set("glyphs.context-map", JSON.stringify([...map]));
}
