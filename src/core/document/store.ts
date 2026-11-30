import type { DocRecord } from "./model.ts";

export interface Change {
  readonly key: string;
  readonly before: DocRecord | undefined;
  readonly after: DocRecord | undefined;
}

export type StoreListener = (changed: readonly string[]) => void;

export interface DocumentStore {
  get<T extends DocRecord = DocRecord>(key: string): T | undefined;
  has(key: string): boolean;
  list(prefix: string): string[];
  size(): number;
  version(key: string): number;
  revision(): number;
  structure(): number;
  subscribe(listener: StoreListener): () => void;
  subscribeKey(key: string, listener: () => void): () => void;
  write(changes: readonly Change[], direction: "forward" | "backward"): void;
  replaceAll(records: Iterable<readonly [string, DocRecord]>): void;
}

export function createStore(): DocumentStore {
  const records = new Map<string, DocRecord>();
  const versions = new Map<string, number>();
  const listeners = new Set<StoreListener>();
  const keyListeners = new Map<string, Set<() => void>>();
  let revision = 0;
  let structure = 0;

  function notify(changed: string[]) {
    if (changed.length === 0) return;
    revision++;
    for (const key of changed) {
      versions.set(key, (versions.get(key) ?? 0) + 1);
      const set = keyListeners.get(key);
      if (set) for (const l of [...set]) l();
    }
    for (const l of [...listeners]) l(changed);
  }

  return {
    get<T extends DocRecord>(key: string) {
      return records.get(key) as T | undefined;
    },
    has: (key) => records.has(key),
    list(prefix) {
      const out: string[] = [];
      for (const key of records.keys()) if (key.startsWith(prefix)) out.push(key);
      return out.sort();
    },
    size: () => records.size,
    version: (key) => versions.get(key) ?? 0,
    revision: () => revision,
    structure: () => structure,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    subscribeKey(key, listener) {
      let set = keyListeners.get(key);
      if (!set) {
        set = new Set();
        keyListeners.set(key, set);
      }
      set.add(listener);
      return () => {
        set.delete(listener);
        if (set.size === 0) keyListeners.delete(key);
      };
    },
    write(changes, direction) {
      const ordered = direction === "forward" ? changes : [...changes].reverse();
      const changed: string[] = [];
      let reshaped = false;
      for (const c of ordered) {
        const value = direction === "forward" ? c.after : c.before;
        const existed = records.has(c.key);
        if (value === undefined) records.delete(c.key);
        else records.set(c.key, value);
        if (existed !== (value !== undefined)) reshaped = true;
        changed.push(c.key);
      }
      if (reshaped) structure++;
      notify(changed);
    },
    replaceAll(input) {
      structure++;
      const changed = new Set(records.keys());
      records.clear();
      for (const [key, value] of input) {
        records.set(key, value);
        changed.add(key);
      }
      notify([...changed]);
    },
  };
}
