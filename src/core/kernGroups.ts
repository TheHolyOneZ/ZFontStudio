import type { TxWriter } from "./document/history.ts";
import { keys, type GroupRecord } from "./document/model.ts";
import { KERN1, KERN2 } from "./kerning.ts";

export type KernSide = "first" | "second";

export interface GroupReader {
  get(key: string): unknown;
  list(prefix: string): string[];
}

const prefixOf = (side: KernSide) => (side === "first" ? KERN1 : KERN2);

export function groupOf(store: GroupReader, source: string, glyph: string, side: KernSide): string | null {
  const prefix = prefixOf(side);
  for (const key of store.list(keys.groupsOf(source))) {
    const g = store.get(key) as GroupRecord | undefined;
    if (g?.name.startsWith(prefix) && g.members.includes(glyph)) return g.name.slice(prefix.length);
  }
  return null;
}

export function groupNames(store: GroupReader, source: string, side: KernSide): string[] {
  const prefix = prefixOf(side);
  return store
    .list(keys.groupsOf(source))
    .flatMap((key) => {
      const g = store.get(key) as GroupRecord | undefined;
      return g?.name.startsWith(prefix) ? [g.name.slice(prefix.length)] : [];
    })
    .sort();
}

export const validGroupName = (name: string) => name.length > 0 && name.length <= 100 && !/[\s"'<>&\p{Cc}]/u.test(name);

export function setGroup(store: GroupReader, tx: TxWriter, source: string, glyphs: readonly string[], side: KernSide, name: string | null) {
  const prefix = prefixOf(side);
  const target = name ? prefix + name : null;
  const moving = new Set(glyphs);
  const used = (group: string) => store.list(keys.kernOf(source)).some((k) => {
    const pair = tx.get(k);
    return pair?.kind === "kern" && (side === "first" ? pair.first : pair.second) === group;
  });
  for (const key of store.list(keys.groupsOf(source))) {
    const g = tx.get<GroupRecord>(key);
    if (!g?.name.startsWith(prefix) || g.name === target || !g.members.some((m) => moving.has(m))) continue;
    const members = g.members.filter((m) => !moving.has(m));
    if (members.length === 0 && !used(g.name)) tx.delete(key);
    else tx.set(key, { ...g, members });
  }
  if (!target) return;
  const key = keys.group(source, target);
  const current = tx.get<GroupRecord>(key);
  const members = current?.members ?? [];
  const added = glyphs.filter((g) => !members.includes(g));
  if (!current || added.length > 0) tx.set(key, { kind: "group", name: target, members: [...members, ...added] });
}
