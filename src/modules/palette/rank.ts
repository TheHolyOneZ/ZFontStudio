export interface Candidate {
  readonly id: string;
  readonly label: string;
}

export function score(label: string, query: string): number {
  const text = label.toLowerCase();
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const at = text.indexOf(q);
  if (at === 0) return 100 - text.length / 100;
  if (at > 0) return (/\s/.test(text[at - 1]) ? 80 : 60) - at / 100;
  let i = 0;
  let gaps = 0;
  let last = -1;
  for (const ch of q) {
    if (ch === " ") continue;
    const found = text.indexOf(ch, i);
    if (found < 0) return 0;
    if (last >= 0 && found > last + 1) gaps++;
    last = found;
    i = found + 1;
  }
  return 40 - gaps;
}

export function rank<T extends Candidate>(items: readonly T[], query: string): T[] {
  return items
    .map((item, index) => ({ item, index, s: score(item.label, query) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.index - b.index)
    .map((x) => x.item);
}

export function matches(label: string, query: string): number[] {
  const text = label.toLowerCase();
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const at = text.indexOf(q);
  if (at >= 0) return Array.from({ length: q.length }, (_, i) => at + i);
  const out: number[] = [];
  let i = 0;
  for (const ch of q) {
    if (ch === " ") continue;
    const found = text.indexOf(ch, i);
    if (found < 0) return [];
    out.push(found);
    i = found + 1;
  }
  return out;
}

export function remember(recent: readonly string[], id: string, limit = 5): string[] {
  return [id, ...recent.filter((r) => r !== id)].slice(0, limit);
}

export function parseRecent(raw: string): string[] {
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
