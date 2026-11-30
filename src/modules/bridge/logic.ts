function trimmed(path: string): string {
  return path.replace(/[\\/]+$/, "");
}

export function sameFile(a: string, b: string, caseless = false): boolean {
  const norm = (p: string) => {
    const t = trimmed(p).replace(/\\/g, "/");
    return caseless ? t.toLowerCase() : t;
  };
  return norm(a) === norm(b);
}

export function familyName(field: unknown, fallback: string): string {
  if (field && typeof field === "object" && "t" in field && "v" in field && field.t === "string" && typeof field.v === "string" && field.v.trim()) return field.v.trim();
  return fallback.trim() || "Untitled";
}
