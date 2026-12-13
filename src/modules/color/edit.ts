import { DEFAULT_PALETTE, readColorGlyphs, readPalettes, writeLayers, writePalettes, type ColorLayer, type GlyphRecord, type LibRecord, type PlistValue, type Rgba, type StudioApi, type TxWriter } from "../../core/api.ts";

export function libOf(tx: TxWriter, api: StudioApi, sid: string): LibRecord {
  return tx.get<LibRecord>(api.keys.lib(sid)) ?? { kind: "lib", value: {} };
}

function everyLib(api: StudioApi, tx: TxWriter, fn: (lib: LibRecord) => LibRecord) {
  for (const sid of api.project.current()?.sources ?? []) {
    const key = api.keys.lib(sid);
    tx.set(key, fn(libOf(tx, api, sid)));
  }
}

export function makeColorFont(api: StudioApi) {
  api.transact({ key: "edit.makeColor" }, (tx) => everyLib(api, tx, (lib) => (readPalettes(lib.value).length > 0 ? lib : { ...lib, value: writePalettes(lib.value, [DEFAULT_PALETTE]) })));
}

export function setPalettes(api: StudioApi, palettes: readonly (readonly Rgba[])[], label: "edit.colorPalette" | "edit.colorAdd" | "edit.colorRemove" | "edit.paletteAdd" | "edit.paletteRemove") {
  api.transact({ key: label }, (tx) => everyLib(api, tx, (lib) => ({ ...lib, value: writePalettes(lib.value, palettes) })));
}

export function removeColor(api: StudioApi, palettes: readonly (readonly Rgba[])[], index: number) {
  const next = palettes.map((p) => p.filter((_, i) => i !== index));
  api.transact({ key: "edit.colorRemove" }, (tx) =>
    everyLib(api, tx, (lib) => {
      let value = writePalettes(lib.value, next);
      for (const [name, g] of readColorGlyphs(value)) {
        if (g.kind !== "layers") continue;
        value = writeLayers(value, name, g.layers.map((l) => (l.color > index && l.color !== 0xffff ? { ...l, color: l.color - 1 } : l)));
      }
      return { ...lib, value };
    }),
  );
}

export function setLayers(api: StudioApi, glyph: string, layers: readonly ColorLayer[]) {
  api.transact({ key: "edit.colorLayers", vars: { glyph } }, (tx) => everyLib(api, tx, (lib) => ({ ...lib, value: writeLayers(lib.value, glyph, layers) })));
}

function uniqueName(api: StudioApi, sid: string, layer: string, base: string): string {
  for (let i = 0; ; i++) {
    const name = `${base}.color${i}`;
    if (!api.document.get(api.keys.glyph(sid, layer, name))) return name;
  }
}

export function addLayerGlyph(api: StudioApi, glyph: string, layers: readonly ColorLayer[], color: number): string | null {
  const project = api.project.current();
  const first = project?.sources[0];
  const firstLayer = first ? api.glyphs.defaultLayer(first) : null;
  if (!project || !first || !firstLayer) return null;
  const name = uniqueName(api, first, firstLayer, glyph);
  api.transact({ key: "edit.colorLayerAdd", vars: { glyph, layer: name } }, (tx) => {
    for (const sid of project.sources) {
      const layer = api.glyphs.defaultLayer(sid);
      if (!layer) continue;
      const base = tx.get<GlyphRecord>(api.keys.glyph(sid, layer, glyph));
      const record: GlyphRecord = { kind: "glyph", name, width: base?.width ?? 500, height: base?.height ?? 0, unicodes: [], contours: layers.length === 0 && base ? base.contours : [], components: layers.length === 0 && base ? base.components : [], anchors: [], guidelines: [], lib: {} };
      tx.set(api.keys.glyph(sid, layer, name), record);
      const lib = libOf(tx, api, sid);
      const order = lib.value["public.glyphOrder"];
      let value = writeLayers(lib.value, glyph, [...layers, { glyph: name, color }]);
      if (order?.t === "array" && !order.v.some((v) => v.t === "string" && v.v === name)) value = { ...value, "public.glyphOrder": { t: "array", v: [...order.v, { t: "string", v: name } as PlistValue] } };
      tx.set(api.keys.lib(sid), { ...lib, value });
    }
  });
  return name;
}
