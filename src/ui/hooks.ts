import { useSyncExternalStore } from "react";
import type { DocRecord, StudioApi } from "../core/api.ts";
import type { SettingValue } from "../core/settings.ts";

export function useRevision(api: StudioApi): number {
  return useSyncExternalStore(api.document.subscribe, api.document.revision, api.document.revision);
}

export function useStructure(api: StudioApi): number {
  return useSyncExternalStore(api.document.subscribe, api.document.structure, api.document.structure);
}

export function useUnsaved(api: StudioApi): number {
  useSyncExternalStore(api.project.unsaved.subscribe, api.project.unsaved.version, api.project.unsaved.version);
  return api.project.unsaved.count();
}

export function useRecord<T extends DocRecord>(api: StudioApi, key: string | null): T | undefined {
  return useSyncExternalStore(
    (listener) => (key ? api.document.subscribeKey(key, listener) : () => {}),
    () => (key ? api.document.get<T>(key) : undefined),
  );
}

export function useObservable<T>(source: { subscribe: (l: () => void) => () => void; get: () => T }): T {
  return useSyncExternalStore(source.subscribe, source.get, source.get);
}

export function useSetting<T extends SettingValue>(api: StudioApi, id: string): T {
  useSyncExternalStore(api.settings.subscribe, api.settings.version, api.settings.version);
  return api.settings.get<T>(id);
}
