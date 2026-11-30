import {
  CONTRIBUTION_KINDS,
  MODES,
  type ContributionKind,
  type ContributionOf,
  type Mode,
  type ModuleManifest,
  type ShortcutContribution,
} from "./manifest.ts";
import { chordId, parseChord } from "./shortcuts.ts";
import type { Platform } from "./platform.ts";
import { createSignal } from "./events.ts";

export class RegistryError extends Error {
  readonly moduleId: string;
  constructor(moduleId: string, message: string) {
    super(`Module "${moduleId}": ${message}`);
    this.moduleId = moduleId;
  }
}

export interface Owned<T> {
  readonly item: T;
  readonly moduleId: string;
  readonly modes: readonly Mode[];
}

export interface Registry {
  register(manifest: ModuleManifest): () => void;
  modules(): readonly ModuleManifest[];
  list<K extends ContributionKind>(kind: K, mode?: Mode): ContributionOf<K>[];
  owned<K extends ContributionKind>(kind: K, mode?: Mode): Owned<ContributionOf<K>>[];
  get<K extends ContributionKind>(kind: K, id: string): ContributionOf<K> | undefined;
  ownerOf(kind: ContributionKind, id: string): string | undefined;
  subscribe(listener: () => void): () => void;
  version(): number;
}

const ID = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/;

export function createRegistry(platform: Platform): Registry {
  const modules = new Map<string, ModuleManifest>();
  const order: string[] = [];
  const items = new Map<ContributionKind, Map<string, Owned<ContributionOf<ContributionKind>>>>();
  for (const kind of CONTRIBUTION_KINDS) items.set(kind, new Map());
  const signal = createSignal();

  function validate(m: ModuleManifest) {
    if (!ID.test(m.id)) throw new RegistryError(m.id, "the id must be lowercase words separated by dots or dashes");
    if (modules.has(m.id)) throw new RegistryError(m.id, "is already registered");
    if (m.modes.length === 0) throw new RegistryError(m.id, "must appear in at least one mode");
    for (const mode of m.modes) if (!MODES.includes(mode)) throw new RegistryError(m.id, `unknown mode "${mode}"`);
    const c = m.contributes ?? {};
    for (const kind of CONTRIBUTION_KINDS) {
      const seen = new Set<string>();
      for (const item of c[kind] ?? []) {
        if (!ID.test(item.id)) throw new RegistryError(m.id, `${kind} id "${item.id}" is not a valid id`);
        if (seen.has(item.id) || items.get(kind)!.has(item.id)) throw new RegistryError(m.id, `${kind} id "${item.id}" is already taken`);
        seen.add(item.id);
        for (const mode of item.modes ?? []) {
          if (!m.modes.includes(mode)) throw new RegistryError(m.id, `${kind} "${item.id}" uses mode "${mode}" that the module does not declare`);
        }
      }
    }
    const ownCommands = new Set((c.commands ?? []).map((x) => x.id));
    const existing = [...items.get("shortcuts")!.values()] as Owned<ShortcutContribution>[];
    for (const s of c.shortcuts ?? []) {
      if (!ownCommands.has(s.command)) throw new RegistryError(m.id, `shortcut "${s.id}" points at command "${s.command}", which this module does not contribute`);
      if (s.platforms && !s.platforms.includes(platform)) continue;
      let id: string;
      try {
        id = chordId(parseChord(s.keys, platform));
      } catch (e) {
        throw new RegistryError(m.id, `shortcut "${s.id}": ${(e as Error).message}`);
      }
      const modes = s.modes ?? m.modes;
      const clash = existing.find(
        (o) =>
          (!o.item.platforms || o.item.platforms.includes(platform)) &&
          chordId(parseChord(o.item.keys, platform)) === id &&
          o.modes.some((x) => modes.includes(x)),
      );
      if (clash) throw new RegistryError(m.id, `shortcut "${s.keys}" is already used by "${clash.item.id}" from module "${clash.moduleId}"`);
      existing.push({ item: s, moduleId: m.id, modes });
    }
  }

  function sorted<T extends { order?: number; id: string }>(list: Owned<T>[]): Owned<T>[] {
    return list.sort((a, b) => (a.item.order ?? 0) - (b.item.order ?? 0) || a.item.id.localeCompare(b.item.id));
  }

  const registry: Registry = {
    register(m) {
      validate(m);
      modules.set(m.id, m);
      order.push(m.id);
      const c = m.contributes ?? {};
      for (const kind of CONTRIBUTION_KINDS) {
        for (const item of c[kind] ?? []) {
          items.get(kind)!.set(item.id, { item, moduleId: m.id, modes: item.modes ?? m.modes });
        }
      }
      signal.notify();
      return () => {
        if (!modules.has(m.id)) return;
        modules.delete(m.id);
        order.splice(order.indexOf(m.id), 1);
        for (const kind of CONTRIBUTION_KINDS) {
          const map = items.get(kind)!;
          for (const [id, owned] of map) if (owned.moduleId === m.id) map.delete(id);
        }
        signal.notify();
      };
    },
    modules: () => order.map((id) => modules.get(id)!),
    owned<K extends ContributionKind>(kind: K, mode?: Mode) {
      const all = [...items.get(kind)!.values()] as Owned<ContributionOf<K>>[];
      return sorted(mode ? all.filter((o) => o.modes.includes(mode)) : all);
    },
    list(kind, mode) {
      return registry.owned(kind, mode).map((o) => o.item);
    },
    get<K extends ContributionKind>(kind: K, id: string) {
      return items.get(kind)!.get(id)?.item as ContributionOf<K> | undefined;
    },
    ownerOf: (kind, id) => items.get(kind)!.get(id)?.moduleId,
    subscribe: signal.subscribe,
    version: signal.version,
  };
  return registry;
}
