import { createSignal, type StudioApi } from "../../core/api.ts";

export type Dialog = { readonly kind: "add"; readonly text: string } | { readonly kind: "rename"; readonly glyph: string };

export type Result =
  | { readonly kind: "deleted"; readonly names: readonly string[]; readonly decomposed: number; readonly rules: readonly string[] }
  | { readonly kind: "renamed"; readonly from: string; readonly to: string; readonly components: number; readonly features: number; readonly rule: boolean };

interface State {
  dialog: Dialog | null;
  result: Result | null;
  readonly signal: ReturnType<typeof createSignal>;
}

const states = new WeakMap<StudioApi, State>();

export function glyphsetState(api: StudioApi): State {
  let s = states.get(api);
  if (!s) {
    s = { dialog: null, result: null, signal: createSignal() };
    states.set(api, s);
  }
  return s;
}

export function show(api: StudioApi, dialog: Dialog | null) {
  const s = glyphsetState(api);
  s.dialog = dialog;
  s.signal.notify();
}

export function report(api: StudioApi, result: Result | null) {
  const s = glyphsetState(api);
  s.result = result;
  s.signal.notify();
}
