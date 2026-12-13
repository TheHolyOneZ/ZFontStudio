import type { GlyphRecord, StudioApi } from "../../core/api.ts";
import { createSignal } from "../../core/api.ts";
import type { PenState, PointRef } from "./geometry.ts";
import type { Viewport } from "./view.ts";

export const SELECT_TOOL = "glyphs.select";
export const PEN_TOOL = "glyphs.pen";
export const GLYPH_VIEW = "glyphs.editor";

export interface GuideRef {
  readonly scope: "glyph" | "font";
  readonly index: number;
}

export interface EditorSession {
  selection: ReadonlySet<string>;
  guide: GuideRef | null;
  snapLines: { readonly x: number | null; readonly y: number | null } | null;
  view: Viewport | null;
  viewFor: string | null;
  sketching: string | null;
  pen: PenState | null;
  penKey: string | null;
  hover: PointRef | null;
  cursor: readonly [number, number] | null;
  mounted: number;
  fitRequests: number;
  masks: ReadonlySet<string>;
  clipboard: string | null;
  naming: ReadonlySet<number> | null;
  size: readonly [number, number];
  readonly subscribe: (listener: () => void) => () => void;
  readonly version: () => number;
  readonly notify: () => void;
}

const sessions = new WeakMap<StudioApi, EditorSession>();

export function sessionFor(api: StudioApi): EditorSession {
  let s = sessions.get(api);
  if (!s) {
    const signal = createSignal();
    s = {
      selection: new Set(),
      guide: null,
      snapLines: null,
      view: null,
      viewFor: null,
      sketching: null,
      pen: null,
      penKey: null,
      hover: null,
      cursor: null,
      mounted: 0,
      fitRequests: 0,
      masks: new Set(),
      clipboard: null,
      naming: null,
      size: [0, 0],
      subscribe: signal.subscribe,
      version: signal.version,
      notify: signal.notify,
    };
    sessions.set(api, s);
  }
  return s;
}

export function glyphKey(api: StudioApi): string | null {
  const ref = api.glyph.get();
  return ref ? api.keys.glyph(ref.source, ref.layer, ref.glyph) : null;
}

export function currentGlyph(api: StudioApi): GlyphRecord | undefined {
  const key = glyphKey(api);
  return key ? api.document.get<GlyphRecord>(key) : undefined;
}

export function editorActive(api: StudioApi): boolean {
  return sessionFor(api).mounted > 0 && currentGlyph(api) !== undefined;
}
