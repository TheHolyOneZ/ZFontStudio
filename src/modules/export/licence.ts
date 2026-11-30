const QUOTES: Record<string, string> = { "'": "'", '"': '"', "“": "”", "‘": "’" };

export function reservedNames(text: string): string[] {
  const out: string[] = [];
  const lower = text.toLowerCase();
  const phrase = "reserved font name";
  let from = 0;
  for (;;) {
    const at = lower.indexOf(phrase, from);
    if (at < 0) break;
    let i = at + phrase.length;
    let close: string | null = null;
    let start = 0;
    while (i < text.length) {
      const c = text[i];
      if (close) {
        if (c === close) {
          const name = text.slice(start, i).trim();
          if (name && !out.includes(name)) out.push(name);
          close = null;
        }
      } else if (QUOTES[c]) {
        close = QUOTES[c];
        start = i + 1;
      } else if (c === "." && (i + 1 >= text.length || /\s/.test(text[i + 1]))) {
        break;
      }
      i++;
    }
    from = i;
  }
  return out;
}

export function isOfl(text: string): boolean {
  const lower = text.toLowerCase();
  return lower.includes("open font license") || lower.includes("scripts.sil.org/ofl") || lower.includes("openfontlicense");
}

export function reservedConflicts(family: string, names: readonly string[]): string[] {
  const words = family.toLowerCase();
  return names.filter((n) => {
    const name = n.toLowerCase();
    let at = words.indexOf(name);
    while (at >= 0) {
      const before = at === 0 || !/[\p{L}\p{N}]/u.test(words[at - 1]);
      const after = at + name.length >= words.length || !/[\p{L}\p{N}]/u.test(words[at + name.length]);
      if (before && after) return true;
      at = words.indexOf(name, at + 1);
    }
    return false;
  });
}
