export interface RecentProject {
  readonly path: string;
  readonly name: string;
  readonly at: number;
}

export function parseRecent(raw: string): RecentProject[] {
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v.flatMap((e) => (e && typeof e === "object" && typeof e.path === "string" && typeof e.name === "string" && typeof e.at === "number" ? [{ path: e.path, name: e.name, at: e.at }] : []));
  } catch {
    return [];
  }
}

export function addRecent(list: readonly RecentProject[], entry: RecentProject, limit = 8): RecentProject[] {
  return [entry, ...list.filter((e) => e.path !== entry.path)].slice(0, limit);
}

export function folderOf(path: string): string {
  const parts = path.split(/[\\/]/);
  parts.pop();
  return parts.join(path.includes("\\") && !path.includes("/") ? "\\" : "/");
}

export function ago(at: number, now: number): { unit: "now" | "minute" | "hour" | "day"; count: number } {
  const s = Math.max(0, (now - at) / 1000);
  if (s < 60) return { unit: "now", count: 0 };
  if (s < 3600) return { unit: "minute", count: Math.floor(s / 60) };
  if (s < 86400) return { unit: "hour", count: Math.floor(s / 3600) };
  return { unit: "day", count: Math.floor(s / 86400) };
}
