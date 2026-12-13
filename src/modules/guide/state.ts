import { createSignal, type StudioApi } from "../../core/api.ts";
import type { PathId } from "./paths.ts";

export const PATH_SETTING = "guide.path";

interface GuideState {
  readonly manual: Map<string, Set<string>>;
  readonly exported: Set<string>;
  readonly signal: ReturnType<typeof createSignal>;
  listening: boolean;
}

const states = new WeakMap<StudioApi, GuideState>();

export function guideState(api: StudioApi): GuideState {
  let s = states.get(api);
  if (!s) {
    s = { manual: new Map(), exported: new Set(), signal: createSignal(), listening: false };
    states.set(api, s);
  }
  if (!s.listening) {
    s.listening = true;
    const state = s;
    api.events.on("export:done", () => {
      const path = api.project.current()?.path;
      if (path) state.exported.add(path);
      state.signal.notify();
    });
  }
  return s;
}

export function currentPath(api: StudioApi): PathId | null {
  const v = api.settings.get<string>(PATH_SETTING);
  return v === "draw" || v === "handwriting" || v === "trace" || v === "icons" || v === "licence" ? v : null;
}

export function choosePath(api: StudioApi, path: PathId | null) {
  api.settings.set(PATH_SETTING, path ?? "");
}

const projectKey = (api: StudioApi) => api.project.current()?.path ?? "";

export function isManualDone(api: StudioApi, step: string): boolean {
  return guideState(api).manual.get(projectKey(api))?.has(step) ?? false;
}

export function toggleManual(api: StudioApi, step: string) {
  const s = guideState(api);
  const key = projectKey(api);
  const set = s.manual.get(key) ?? new Set<string>();
  if (set.has(step)) set.delete(step);
  else set.add(step);
  s.manual.set(key, set);
  s.signal.notify();
}

export function wasExported(api: StudioApi): boolean {
  const path = api.project.current()?.path;
  return !!path && guideState(api).exported.has(path);
}
