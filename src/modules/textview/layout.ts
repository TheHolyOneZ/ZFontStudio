export type Token = { readonly kind: "glyph"; readonly name: string } | { readonly kind: "missing"; readonly label: string } | { readonly kind: "newline" };

export function tokenize(text: string, byUnicode: ReadonlyMap<number, string>, exists: (name: string) => boolean): Token[] {
  const out: Token[] = [];
  const chars = [...text];
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (c === "\n") {
      out.push({ kind: "newline" });
      continue;
    }
    if (c === "/" && i + 1 < chars.length && chars[i + 1] !== "/" && !/\s/u.test(chars[i + 1])) {
      let j = i + 1;
      let name = "";
      while (j < chars.length && chars[j] !== "/" && !/\s/u.test(chars[j])) name += chars[j++];
      out.push(exists(name) ? { kind: "glyph", name } : { kind: "missing", label: `/${name}` });
      i = j - 1;
      if (j < chars.length && chars[j] === " ") i = j;
      continue;
    }
    if (c === "/" && chars[i + 1] === "/") i++;
    const name = byUnicode.get(c.codePointAt(0)!);
    out.push(name ? { kind: "glyph", name } : { kind: "missing", label: c });
  }
  return out;
}

export interface Placed {
  readonly index: number;
  readonly name: string | null;
  readonly label: string;
  readonly x: number;
  readonly advance: number;
  readonly kern: number;
}

export interface LayoutOptions {
  readonly advance: (name: string) => number;
  readonly kern: (left: string, right: string) => number;
  readonly missingWidth: number;
  readonly maxWidth: number;
  readonly isSpace: (name: string) => boolean;
}

export function layout(tokens: readonly Token[], o: LayoutOptions): Placed[][] {
  const lines: Placed[][] = [];
  let line: Placed[] = [];
  let x = 0;
  const flush = () => {
    lines.push(line);
    line = [];
    x = 0;
  };
  tokens.forEach((t, index) => {
    if (t.kind === "newline") return flush();
    const name = t.kind === "glyph" ? t.name : null;
    const advance = name ? o.advance(name) : o.missingWidth;
    const prev = line[line.length - 1];
    const kern = prev?.name && name ? o.kern(prev.name, name) : 0;
    if (line.length > 0 && x + kern + advance > o.maxWidth) {
      let cut = -1;
      for (let k = line.length - 1; k > 0; k--) {
        const n = line[k].name;
        if (n && o.isSpace(n)) {
          cut = k;
          break;
        }
      }
      const carry = cut > 0 ? line.slice(cut + 1) : [];
      line = cut > 0 ? line.slice(0, cut + 1) : line;
      flush();
      for (const p of carry) {
        const k = line.length === 0 ? 0 : p.kern;
        line.push({ ...p, x: x + k, kern: k });
        x += k + p.advance;
      }
      const again = line[line.length - 1];
      const k2 = again?.name && name ? o.kern(again.name, name) : 0;
      line.push({ index, name, label: t.kind === "missing" ? t.label : "", x: x + k2, advance, kern: k2 });
      x += k2 + advance;
      return;
    }
    line.push({ index, name, label: t.kind === "missing" ? t.label : "", x: x + kern, advance, kern });
    x += kern + advance;
  });
  lines.push(line);
  return lines;
}

export function lineWidth(line: readonly Placed[]): number {
  const last = line[line.length - 1];
  return last ? last.x + last.advance : 0;
}
