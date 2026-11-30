import { createSignal, type SmartFilter, type StudioApi } from "../../core/api.ts";
import type { Filter } from "./filters.ts";

export const FONT_VIEW = "fontview.grid";

export interface FontViewState {
  filter: Filter;
  query: string;
  anchor: string | null;
  editing: { original: string | null; draft: SmartFilter } | null;
  readonly subscribe: (listener: () => void) => () => void;
  readonly version: () => number;
  readonly notify: () => void;
}

const states = new WeakMap<StudioApi, FontViewState>();

export function stateFor(api: StudioApi): FontViewState {
  let s = states.get(api);
  if (!s) {
    const signal = createSignal();
    s = { filter: "all", query: "", anchor: null, editing: null, subscribe: signal.subscribe, version: signal.version, notify: signal.notify };
    states.set(api, s);
  }
  return s;
}

export function currentMaster(api: StudioApi): { source: string; layer: string } | null {
  const project = api.project.current();
  if (!project || project.sources.length === 0) return null;
  const chosen = api.master.get();
  const source = chosen && project.sources.includes(chosen) ? chosen : project.sources[0];
  const layer = api.glyphs.defaultLayer(source);
  return layer ? { source, layer } : null;
}
