export const KERN1 = "public.kern1.";
export const KERN2 = "public.kern2.";

export interface KernPair {
  readonly first: string;
  readonly second: string;
  readonly value: number;
}

export interface KerningTable {
  readonly pairs: ReadonlyMap<string, number>;
  readonly firstGroup: ReadonlyMap<string, string>;
  readonly secondGroup: ReadonlyMap<string, string>;
}

export interface KernHit {
  readonly value: number;
  readonly first: string;
  readonly second: string;
}

export const pairKey = (first: string, second: string) => `${first}\u0000${second}`;

export function kerningTable(pairs: readonly KernPair[], groups: ReadonlyMap<string, readonly string[]>): KerningTable {
  const map = new Map<string, number>();
  for (const p of pairs) map.set(pairKey(p.first, p.second), p.value);
  const firstGroup = new Map<string, string>();
  const secondGroup = new Map<string, string>();
  for (const [name, members] of groups) {
    if (name.startsWith(KERN1)) for (const m of members) if (!firstGroup.has(m)) firstGroup.set(m, name);
    if (name.startsWith(KERN2)) for (const m of members) if (!secondGroup.has(m)) secondGroup.set(m, name);
  }
  return { pairs: map, firstGroup, secondGroup };
}

export function kernLookup(table: KerningTable, left: string, right: string): KernHit | null {
  const g1 = table.firstGroup.get(left);
  const g2 = table.secondGroup.get(right);
  const candidates: [string, string][] = [[left, right]];
  if (g2) candidates.push([left, g2]);
  if (g1) candidates.push([g1, right]);
  if (g1 && g2) candidates.push([g1, g2]);
  for (const [first, second] of candidates) {
    const v = table.pairs.get(pairKey(first, second));
    if (v !== undefined) return { value: v, first, second };
  }
  return null;
}

export function editTarget(table: KerningTable, left: string, right: string, exception = false): { first: string; second: string } {
  if (exception) return { first: left, second: right };
  const hit = kernLookup(table, left, right);
  if (hit) return { first: hit.first, second: hit.second };
  return { first: table.firstGroup.get(left) ?? left, second: table.secondGroup.get(right) ?? right };
}

export function groupLabel(name: string): string {
  const rest = name.startsWith(KERN1) ? name.slice(KERN1.length) : name.startsWith(KERN2) ? name.slice(KERN2.length) : null;
  if (rest === null) return name;
  return rest.startsWith("@") ? rest : `@${rest}`;
}
