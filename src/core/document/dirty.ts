import type { DocRecord } from "./model.ts";
import type { DocumentStore } from "./store.ts";
import { createSignal } from "../events.ts";

export interface DirtySnapshot {
  readonly saved: ReadonlyMap<string, DocRecord>;
  readonly dirty: readonly string[];
}

export interface DirtyTracker {
  keys(): string[];
  count(): number;
  has(key: string): boolean;
  markSaved(keys: Iterable<string>): void;
  reset(): void;
  capture(): DirtySnapshot;
  hydrate(saved: ReadonlyMap<string, DocRecord>, dirtyKeys: Iterable<string>): void;
  subscribe(listener: () => void): () => void;
  version(): number;
}

export function createDirtyTracker(store: DocumentStore): DirtyTracker {
  let saved = new Map<string, DocRecord>();
  const dirty = new Set<string>();
  const signal = createSignal();

  store.subscribe((changed) => {
    let touched = false;
    for (const key of changed) {
      const clean = store.get(key) === saved.get(key);
      if (clean) {
        if (dirty.delete(key)) touched = true;
      } else if (!dirty.has(key)) {
        dirty.add(key);
        touched = true;
      }
    }
    if (touched) signal.notify();
  });

  return {
    keys: () => [...dirty].sort(),
    count: () => dirty.size,
    has: (key) => dirty.has(key),
    markSaved(keys) {
      for (const key of keys) {
        const current = store.get(key);
        if (current === undefined) saved.delete(key);
        else saved.set(key, current);
        dirty.delete(key);
      }
      signal.notify();
    },
    reset() {
      saved = new Map();
      for (const key of store.list("")) saved.set(key, store.get(key)!);
      dirty.clear();
      signal.notify();
    },
    capture() {
      return { saved: new Map(saved), dirty: [...dirty].sort() };
    },
    hydrate(nextSaved, keys) {
      saved = new Map(nextSaved);
      dirty.clear();
      for (const key of keys) dirty.add(key);
      signal.notify();
    },
    subscribe: signal.subscribe,
    version: signal.version,
  };
}
