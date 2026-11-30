export interface Workspace {
  readonly name: string;
  readonly view: string | null;
  readonly collapsed: string;
  readonly order: string;
  readonly left: number;
  readonly right: number;
  readonly bottom: number;
}

const text = (v: unknown) => (typeof v === "string" ? v : "");
const size = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);

export function parseWorkspaces(raw: string): Workspace[] {
  if (!raw) return [];
  try {
    const list: unknown = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    const seen = new Set<string>();
    return list.flatMap((w: unknown): Workspace[] => {
      if (!w || typeof w !== "object") return [];
      const r = w as Record<string, unknown>;
      const name = text(r.name).trim();
      if (!name || seen.has(name)) return [];
      seen.add(name);
      return [{ name, view: text(r.view) || null, collapsed: text(r.collapsed), order: text(r.order), left: size(r.left, 248), right: size(r.right, 272), bottom: size(r.bottom, 160) }];
    });
  } catch {
    return [];
  }
}

export function withWorkspace(list: readonly Workspace[], w: Workspace): Workspace[] {
  const at = list.findIndex((x) => x.name === w.name);
  return at < 0 ? [...list, w] : list.map((x, i) => (i === at ? w : x));
}
