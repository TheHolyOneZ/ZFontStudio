export type Overrides = ReadonlyMap<string, string | null>;

export function parseOverrides(text: string): Overrides {
  if (!text) return new Map();
  try {
    const raw: unknown = JSON.parse(text);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return new Map();
    return new Map(Object.entries(raw).filter((e): e is [string, string | null] => e[1] === null || (typeof e[1] === "string" && e[1].length > 0)));
  } catch {
    return new Map();
  }
}

export function formatOverrides(map: Overrides): string {
  return map.size === 0 ? "" : JSON.stringify(Object.fromEntries(map));
}

export function bind(map: Overrides, command: string, chord: string | null): Overrides {
  const next = new Map(map);
  next.set(command, chord);
  return next;
}

export function unbind(map: Overrides, command: string): Overrides {
  const next = new Map(map);
  next.delete(command);
  return next;
}
