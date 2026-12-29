import { createSignal, type StudioApi } from "../../core/api.ts";

export type MastersDialog = "master" | "axis";

interface State {
  dialog: MastersDialog | null;
  readonly signal: ReturnType<typeof createSignal>;
}

const states = new WeakMap<StudioApi, State>();

export function mastersState(api: StudioApi): State {
  let s = states.get(api);
  if (!s) {
    s = { dialog: null, signal: createSignal() };
    states.set(api, s);
  }
  return s;
}

export function show(api: StudioApi, dialog: MastersDialog | null) {
  const s = mastersState(api);
  if (s.dialog === dialog) return;
  s.dialog = dialog;
  s.signal.notify();
}
