import { FONT_SCOPE, scopeOf, type DocRecord } from "./model.ts";
import type { Change, DocumentStore } from "./store.ts";
import { createSignal } from "../events.ts";

export interface Label {
  readonly key: string;
  readonly vars?: Readonly<Record<string, string | number>>;
}

type PartState = "applied" | "undone" | "dead";

interface Part {
  readonly scope: string;
  readonly changes: readonly Change[];
  state: PartState;
  readonly entry: Entry;
}

interface Entry {
  readonly id: number;
  readonly label: Label;
  readonly time: number;
  readonly owner: string | undefined;
  readonly atomic: boolean;
  readonly parts: Part[];
}

interface Step {
  readonly entry: Entry;
  readonly part?: Part;
}

export type EntryStatus = "applied" | "partial" | "undone";

export interface EntryView {
  readonly id: number;
  readonly label: Label;
  readonly time: number;
  readonly status: EntryStatus;
  readonly scopes: readonly string[];
}

export interface StepResult {
  readonly label: Label;
  readonly applied: number;
  readonly skipped: number;
}

export interface TxWriter {
  get<T extends DocRecord = DocRecord>(key: string): T | undefined;
  set(key: string, record: DocRecord): void;
  delete(key: string): void;
}

export interface Gesture {
  update(fn: (tx: TxWriter) => void): void;
  commit(): EntryView | null;
  cancel(): void;
  readonly active: boolean;
}

export interface History {
  transact(label: Label, fn: (tx: TxWriter) => void, owner?: string): EntryView | null;
  gesture(label: Label, owner?: string): Gesture;
  undo(scope?: string): StepResult | null;
  redo(scope?: string): StepResult | null;
  canUndo(scope?: string): boolean;
  canRedo(scope?: string): boolean;
  undoLabel(scope?: string): Label | null;
  redoLabel(scope?: string): Label | null;
  entries(scope?: string): EntryView[];
  clear(): void;
  busy(): boolean;
  subscribe(listener: () => void): () => void;
  version(): number;
}

export interface HistoryOptions {
  limit?: number;
  now?: () => number;
}

function isFont(scope: string | undefined): boolean {
  return scope === undefined || scope === FONT_SCOPE;
}

export function createHistory(store: DocumentStore, options: HistoryOptions = {}): History {
  const limit = options.limit ?? 2000;
  const now = options.now ?? Date.now;
  const signal = createSignal();
  let entries: Entry[] = [];
  let fontRedo: Entry[] = [];
  const scopeRedo = new Map<string, Step[]>();
  let nextId = 1;
  let gestureActive = false;

  function writer(pending: Map<string, DocRecord | undefined>): TxWriter {
    return {
      get<T extends DocRecord>(key: string) {
        return (pending.has(key) ? pending.get(key) : store.get(key)) as T | undefined;
      },
      set(key, record) {
        pending.set(key, record);
      },
      delete(key) {
        pending.set(key, undefined);
      },
    };
  }

  function diff(pending: Map<string, DocRecord | undefined>, base: (key: string) => DocRecord | undefined): Change[] {
    const changes: Change[] = [];
    for (const [key, after] of pending) {
      const before = base(key);
      if (before !== after) changes.push({ key, before, after });
    }
    return changes;
  }

  function view(e: Entry): EntryView {
    const applied = e.parts.filter((p) => p.state === "applied").length;
    const status: EntryStatus = applied === e.parts.length ? "applied" : applied === 0 ? "undone" : "partial";
    return { id: e.id, label: e.label, time: e.time, status, scopes: e.parts.map((p) => p.scope) };
  }

  function kill(part: Part) {
    if (part.state === "undone") part.state = "dead";
  }

  const partsOf = (step: Step): readonly Part[] => (step.part ? [step.part] : step.entry.parts);

  function record(label: Label, changes: Change[], owner: string | undefined): EntryView {
    const byScope = new Map<string, Change[]>();
    for (const c of changes) {
      const scope = scopeOf(c.key);
      let list = byScope.get(scope);
      if (!list) {
        list = [];
        byScope.set(scope, list);
      }
      list.push(c);
    }
    const structural = changes.some((c) => c.key.startsWith("glyph:") && (c.before === undefined || c.after === undefined));
    const entry: Entry = { id: nextId++, label, time: now(), owner: owner === undefined ? undefined : scopeOf(owner), atomic: structural && byScope.size > 1, parts: [] };
    for (const [scope, list] of byScope) entry.parts.push({ scope, changes: list, state: "applied", entry });
    for (const e of fontRedo) e.parts.forEach(kill);
    fontRedo = [];
    for (const scope of new Set([...entry.parts.map((p) => p.scope), ...(entry.owner ? [entry.owner] : [])])) {
      const redo = scopeRedo.get(scope);
      if (redo) {
        for (const step of redo) partsOf(step).forEach(kill);
        scopeRedo.delete(scope);
      }
    }
    entries.push(entry);
    if (entries.length > limit) {
      const dropped = entries.slice(0, entries.length - limit);
      entries = entries.slice(entries.length - limit);
      for (const e of dropped) e.parts.forEach((p) => (p.state = "dead"));
    }
    signal.notify();
    return view(entry);
  }

  function holds(part: Part, side: "before" | "after"): boolean {
    return part.changes.every((c) => store.get(c.key) === c[side]);
  }

  function undoPart(part: Part): boolean {
    if (part.state !== "applied" || !holds(part, "after")) return false;
    store.write(part.changes, "backward");
    part.state = "undone";
    return true;
  }

  function redoPart(part: Part): boolean {
    if (part.state !== "undone" || !holds(part, "before")) return false;
    store.write(part.changes, "forward");
    part.state = "applied";
    const redo = scopeRedo.get(part.scope);
    if (redo) {
      const i = redo.findIndex((step) => step.part === part);
      if (i >= 0) redo.splice(i, 1);
    }
    return true;
  }

  const undoable = (p: Part) => p.state === "applied" && holds(p, "after");

  function latestApplied(scope: string | undefined): Step | null {
    for (let i = entries.length - 1; i >= 0; i--) {
      const e = entries[i];
      if (isFont(scope)) {
        if (e.parts.some((p) => p.state === "applied")) return { entry: e };
      } else {
        if (e.owner === scope) {
          if (e.atomic ? e.parts.every((p) => p.state !== "applied" || undoable(p)) && e.parts.some((p) => p.state === "applied") : e.parts.some(undoable)) return { entry: e };
          continue;
        }
        if (e.atomic) continue;
        const part = e.parts.find((p) => p.scope === scope && undoable(p));
        if (part) return { entry: e, part };
      }
    }
    return null;
  }

  function nextRedo(scope: string | undefined): Step | null {
    if (isFont(scope)) {
      for (let i = fontRedo.length - 1; i >= 0; i--) {
        const e = fontRedo[i];
        if (e.parts.some((p) => p.state === "undone")) return { entry: e };
      }
      return null;
    }
    const stack = scopeRedo.get(scope!) ?? [];
    for (let i = stack.length - 1; i >= 0; i--) {
      if (partsOf(stack[i]).some((p) => p.state === "undone")) return stack[i];
    }
    return null;
  }

  const history: History = {
    transact(label, fn, owner) {
      if (gestureActive) throw new Error("A gesture is in progress");
      const pending = new Map<string, DocRecord | undefined>();
      fn(writer(pending));
      const changes = diff(pending, (key) => store.get(key));
      if (changes.length === 0) return null;
      store.write(changes, "forward");
      return record(label, changes, owner);
    },
    gesture(label, owner) {
      if (gestureActive) throw new Error("A gesture is in progress");
      gestureActive = true;
      const base = new Map<string, DocRecord | undefined>();
      let open = true;
      const finish = () => {
        open = false;
        gestureActive = false;
      };
      return {
        get active() {
          return open;
        },
        update(fn) {
          if (!open) throw new Error("This gesture has ended");
          const pending = new Map<string, DocRecord | undefined>();
          fn(writer(pending));
          for (const key of pending.keys()) if (!base.has(key)) base.set(key, store.get(key));
          const changes = diff(pending, (key) => store.get(key));
          if (changes.length > 0) store.write(changes, "forward");
        },
        commit() {
          if (!open) return null;
          finish();
          const final = new Map<string, DocRecord | undefined>();
          for (const key of base.keys()) final.set(key, store.get(key));
          const changes = diff(final, (key) => base.get(key));
          if (changes.length === 0) return null;
          return record(label, changes, owner);
        },
        cancel() {
          if (!open) return;
          finish();
          const current = new Map<string, DocRecord | undefined>();
          for (const key of base.keys()) current.set(key, store.get(key));
          const changes = diff(base, (key) => current.get(key));
          if (changes.length > 0) store.write(changes, "forward");
        },
      };
    },
    undo(scope) {
      scope = scope === undefined ? undefined : scopeOf(scope);
      if (gestureActive) return null;
      const hit = latestApplied(scope);
      if (!hit) return null;
      let applied = 0;
      let skipped = 0;
      for (const part of [...partsOf(hit)].reverse()) {
        if (part.state !== "applied") continue;
        if (undoPart(part)) applied++;
        else skipped++;
      }
      if (isFont(scope)) {
        fontRedo = fontRedo.filter((e) => e !== hit.entry);
        fontRedo.push(hit.entry);
      } else if (applied > 0) {
        const stack = scopeRedo.get(scope!) ?? [];
        stack.push(hit);
        scopeRedo.set(scope!, stack);
      }
      signal.notify();
      return { label: hit.entry.label, applied, skipped };
    },
    redo(scope) {
      scope = scope === undefined ? undefined : scopeOf(scope);
      if (gestureActive) return null;
      const hit = nextRedo(scope);
      if (!hit) return null;
      let applied = 0;
      let skipped = 0;
      if (isFont(scope)) fontRedo = fontRedo.filter((e) => e !== hit.entry);
      else {
        const stack = scopeRedo.get(scope!)!;
        stack.splice(stack.indexOf(hit), 1);
      }
      for (const part of partsOf(hit)) {
        if (part.state !== "undone") continue;
        if (redoPart(part)) applied++;
        else {
          skipped++;
          part.state = "dead";
        }
      }
      signal.notify();
      return { label: hit.entry.label, applied, skipped };
    },
    canUndo: (scope) => latestApplied(scope === undefined ? undefined : scopeOf(scope)) !== null,
    canRedo: (scope) => nextRedo(scope === undefined ? undefined : scopeOf(scope)) !== null,
    undoLabel: (scope) => latestApplied(scope === undefined ? undefined : scopeOf(scope))?.entry.label ?? null,
    redoLabel: (scope) => nextRedo(scope === undefined ? undefined : scopeOf(scope))?.entry.label ?? null,
    entries(scope) {
      scope = scope === undefined ? undefined : scopeOf(scope);
      const list = isFont(scope) ? entries : entries.filter((e) => e.owner === scope || e.parts.some((p) => p.scope === scope));
      return list.map(view);
    },
    clear() {
      entries = [];
      fontRedo = [];
      scopeRedo.clear();
      signal.notify();
    },
    busy: () => gestureActive,
    subscribe: signal.subscribe,
    version: signal.version,
  };
  return history;
}
