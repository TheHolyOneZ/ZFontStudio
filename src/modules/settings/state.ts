import { createSignal, type StudioApi } from "../../core/api.ts";

interface SettingsState {
  open: boolean;
  tab: string | null;
  readonly signal: ReturnType<typeof createSignal>;
}

const states = new WeakMap<StudioApi, SettingsState>();

export function settingsState(api: StudioApi): SettingsState {
  let s = states.get(api);
  if (!s) {
    s = { open: false, tab: null, signal: createSignal() };
    states.set(api, s);
  }
  return s;
}

export function openSettings(api: StudioApi, open = true, tab: string | null = null) {
  const s = settingsState(api);
  s.open = open;
  s.tab = open ? tab : null;
  s.signal.notify();
}
