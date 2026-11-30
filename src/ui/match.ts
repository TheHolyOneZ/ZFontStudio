export function matchSuggestions(all: readonly string[], text: string, limit = 60): string[] {
  const q = text.trim().toLowerCase();
  const starts: string[] = [];
  const contains: string[] = [];
  for (const s of all) {
    const l = s.toLowerCase();
    if (l === q) continue;
    if (l.startsWith(q)) starts.push(s);
    else if (q && l.includes(q)) contains.push(s);
  }
  return [...starts, ...contains].slice(0, limit);
}
