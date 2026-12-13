import type { GlyphRecord, LibRecord, PlistDict, PlistValue, SourceRecord, StudioApi } from "../../core/api.ts";
import { BACKGROUND } from "./extras.ts";
import { sessionFor } from "./session.ts";

export const MASK = "mask";
const LOCK_KEY = "com.zfontstudio.lockedLayers";

function lockedIn(lib: PlistDict | undefined): string[] {
  const list = lib?.[LOCK_KEY];
  return list?.t === "array" ? list.v.flatMap((v) => (v.t === "string" ? [v.v] : [])) : [];
}

export function lockedLayers(api: StudioApi, source: string): ReadonlySet<string> {
  return new Set(lockedIn(api.document.get<LibRecord>(api.keys.lib(source))?.value));
}

export function isLocked(api: StudioApi): boolean {
  const ref = api.glyph.get();
  return !!ref && lockedIn(api.document.get<LibRecord>(api.keys.lib(ref.source))?.value).includes(ref.layer);
}

export function toggleLock(api: StudioApi, source: string, layer: string) {
  const key = api.keys.lib(source);
  const record = api.document.get<LibRecord>(key) ?? { kind: "lib", value: {} };
  const locked = lockedIn(record.value);
  const next = locked.includes(layer) ? locked.filter((l) => l !== layer) : [...locked, layer];
  const value: Record<string, PlistValue> = { ...record.value };
  if (next.length === 0) delete value[LOCK_KEY];
  else value[LOCK_KEY] = { t: "array", v: next.map((v): PlistValue => ({ t: "string", v })) };
  api.transact({ key: locked.includes(layer) ? "edit.unlockLayer" : "edit.lockLayer" }, (tx) => tx.set(key, { ...record, value }));
}

export function layersOf(api: StudioApi, source: string): string[] {
  const base = api.glyphs.defaultLayer(source);
  const own = api.document.get<SourceRecord>(api.keys.source(source))?.layers ?? [];
  const rest = own.filter((l) => l !== base && l !== BACKGROUND && l !== MASK);
  return [...(base ? [base] : []), ...rest, BACKGROUND, MASK];
}

export function layerShown(api: StudioApi, layer: string): boolean {
  return layer === BACKGROUND ? api.settings.get<boolean>("glyphs.background") : sessionFor(api).masks.has(layer);
}

export function toggleShown(api: StudioApi, layer: string) {
  if (layer === BACKGROUND) {
    api.settings.set("glyphs.background", !api.settings.get<boolean>("glyphs.background"));
    return;
  }
  const s = sessionFor(api);
  const next = new Set(s.masks);
  if (next.has(layer)) next.delete(layer);
  else next.add(layer);
  s.masks = next;
  s.notify();
}

export function masksOf(api: StudioApi): GlyphRecord[] {
  const ref = api.glyph.get();
  if (!ref) return [];
  return layersOf(api, ref.source).flatMap((layer) => {
    if (layer === ref.layer || !layerShown(api, layer)) return [];
    const g = api.document.get<GlyphRecord>(api.keys.glyph(ref.source, layer, ref.glyph));
    return g && (g.contours.length > 0 || g.components.length > 0) ? [g] : [];
  });
}

export function editLayer(api: StudioApi, layer: string) {
  const ref = api.glyph.get();
  if (!ref || ref.layer === layer) return;
  const key = api.keys.glyph(ref.source, layer, ref.glyph);
  if (!api.document.has(key)) {
    const g = api.document.get<GlyphRecord>(api.keys.glyph(ref.source, ref.layer, ref.glyph));
    if (!g) return;
    api.transact({ key: "edit.addLayerGlyph", vars: { glyph: g.name } }, (tx) => tx.set(key, { ...g, unicodes: [], contours: [], components: [], anchors: [], guidelines: [], note: undefined, lib: {} }));
  }
  api.glyph.set({ ...ref, layer });
}
