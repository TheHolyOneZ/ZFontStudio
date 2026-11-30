import { createSignal, SvgError, type Contour, type GlyphRecord, type InfoRecord, type StudioApi, type SvgImport } from "../../core/api.ts";

type Outcome = { readonly kind: "done"; readonly glyph: string; readonly result: SvgImport } | { readonly kind: "failed"; readonly message: string };

interface SvgState {
  outcome: Outcome | null;
  readonly signal: ReturnType<typeof createSignal>;
}

const states = new WeakMap<StudioApi, SvgState>();

export function svgState(api: StudioApi): SvgState {
  let s = states.get(api);
  if (!s) {
    s = { outcome: null, signal: createSignal() };
    states.set(api, s);
  }
  return s;
}

function number(fields: InfoRecord["fields"] | undefined, key: string): number | null {
  const v = fields?.[key];
  return v && (v.t === "integer" || v.t === "real") ? v.v : null;
}

export async function placeSvg(api: StudioApi, text: string): Promise<boolean> {
  const ref = api.glyph.get();
  const state = svgState(api);
  if (!ref) return false;
  const key = api.keys.glyph(ref.source, ref.layer, ref.glyph);
  const glyph = api.document.get<GlyphRecord>(key);
  if (!glyph) return false;
  const fields = api.document.get<InfoRecord>(api.keys.info(ref.source))?.fields;
  const upm = number(fields, "unitsPerEm") ?? 1000;
  const target = { bottom: number(fields, "descender") ?? Math.round(-upm * 0.2), top: number(fields, "ascender") ?? Math.round(upm * 0.8) };
  let result: SvgImport;
  try {
    result = await api.outlines.importSvg(text, target);
  } catch (e) {
    state.outcome = { kind: "failed", message: e instanceof SvgError ? api.t("svg.notSvg") : String(e) };
    state.signal.notify();
    return false;
  }
  if (result.contours.length > 0) {
    const empty = glyph.contours.length === 0 && glyph.components.length === 0;
    api.transact({ key: "edit.importSvg", vars: { glyph: ref.glyph } }, (tx) => {
      const current = tx.get<GlyphRecord>(key);
      if (!current) return;
      const contours: Contour[] = [...current.contours, ...result.contours];
      tx.set(key, { ...current, contours, width: empty && result.width > 0 ? result.width : current.width });
    });
  }
  state.outcome = { kind: "done", glyph: ref.glyph, result };
  state.signal.notify();
  return result.contours.length > 0;
}
