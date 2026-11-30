export function orderedPanels<T extends { readonly id: string }>(panels: readonly T[], saved: string): T[] {
  const order = saved.split(",").filter(Boolean);
  const rank = (p: T, i: number) => {
    const at = order.indexOf(p.id);
    return at < 0 ? order.length + i : at;
  };
  return panels
    .map((p, i) => ({ p, r: rank(p, i) }))
    .sort((a, b) => a.r - b.r)
    .map(({ p }) => p);
}

export function movedPanel(panels: readonly { readonly id: string }[], saved: string, id: string, to: number): string {
  const ids = panels.map((p) => p.id);
  const from = ids.indexOf(id);
  if (from < 0) return saved;
  const target = Math.max(0, Math.min(ids.length - 1, to));
  if (target === from) return saved;
  ids.splice(from, 1);
  ids.splice(target, 0, id);
  const others = saved.split(",").filter((x) => x && !ids.includes(x));
  return [...ids, ...others].join(",");
}
