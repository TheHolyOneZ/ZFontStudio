export interface FeatureGlyph {
  readonly name: string;
  readonly unicodes: readonly number[];
}

type Pair = readonly [string, string];

const ORDER = ["subs", "sinf", "sups", "numr", "dnom", "frac", "case", "liga", "dlig", "zero", "smcp", "c2sc", "pnum", "onum", "tnum", "lnum", "salt"] as const;

function codeOnly(code: string): string {
  return code.replace(/"[^"]*"|#[^\n]*/g, (m) => (m.startsWith("#") ? "" : '""'));
}

export function definedFeatures(code: string): Set<string> {
  const out = new Set<string>();
  for (const m of codeOnly(code).matchAll(/\bfeature\s+([A-Za-z0-9 ]{4})\s*\{/g)) out.add(m[1]);
  return out;
}

function singles(name: string, pairs: readonly Pair[]): string {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const [from, to] of pairs) {
    if (seen.has(from)) continue;
    seen.add(from);
    lines.push(`  sub ${from} by ${to};`);
  }
  return lines.length ? `feature ${name} {\n${lines.join("\n")}\n} ${name};` : "";
}

export function autoFeatures(glyphs: readonly FeatureGlyph[], userCode: string, alsoDefined: Iterable<string> = []): string {
  const names = new Set(glyphs.map((g) => g.name));
  const byUnicode = new Map<number, string>();
  const charOf = new Map<string, string>();
  for (const g of glyphs) {
    for (const u of g.unicodes) if (!byUnicode.has(u)) byUnicode.set(u, g.name);
    if (g.unicodes.length > 0) charOf.set(g.name, String.fromCodePoint(g.unicodes[0]));
  }
  const skip = definedFeatures(userCode);
  for (const tag of alsoDefined) skip.add(tag);
  const is = (name: string, re: RegExp) => re.test(charOf.get(name) ?? "");
  const withSuffix = (suffix: string): Pair[] =>
    glyphs.flatMap((g) => {
      if (!g.name.endsWith(`.${suffix}`)) return [];
      const base = g.name.slice(0, -suffix.length - 1);
      return names.has(base) ? [[base, g.name] as Pair] : [];
    });
  const figures = glyphs.filter((g) => is(g.name, /^\p{Nd}$/u)).map((g) => g.name);
  const blocks = new Map<string, string>();
  const put = (feature: string, code: string) => {
    if (code && !skip.has(feature) && !blocks.has(feature)) blocks.set(feature, code);
  };

  for (const f of ["subs", "sinf", "sups", "numr", "dnom", "salt"]) put(f, singles(f, withSuffix(f)));
  put("case", singles("case", [...withSuffix("case"), ...withSuffix("cap")]));

  const fraction = byUnicode.get(0x2044);
  const slash = byUnicode.get(0x2f);
  const fracFigures = figures.filter((f) => names.has(`${f}.numr`) && names.has(`${f}.dnom`));
  if (fraction && fracFigures.length > 0 && !skip.has("frac")) {
    const fig = `[${fracFigures.join(" ")}]`;
    const numr = `[${fracFigures.map((f) => `${f}.numr`).join(" ")}]`;
    const dnom = `[${fracFigures.map((f) => `${f}.dnom`).join(" ")}]`;
    const parts = [`  lookup auto_frac_numr {\n    sub ${fig} by ${numr};\n  } auto_frac_numr;`];
    if (slash) parts.push(`  lookup auto_frac_bar {\n    sub ${numr} ${slash}' by ${fraction};\n  } auto_frac_bar;`);
    parts.push(`  lookup auto_frac_dnom {\n    sub [${fraction} ${fracFigures.map((f) => `${f}.dnom`).join(" ")}] ${numr}' by ${dnom};\n  } auto_frac_dnom;`);
    put("frac", `feature frac {\n${parts.join("\n")}\n} frac;`);
  }

  const ligatures = (tag: string, suffixes: readonly (string | null)[]): string => {
    const found: { name: string; parts: string[] }[] = [];
    for (const g of glyphs) {
      for (const suffix of suffixes) {
        let base = g.name;
        if (suffix) {
          if (!base.endsWith(`.${suffix}`)) continue;
          base = base.slice(0, -suffix.length - 1);
        } else if (base.includes(".")) continue;
        if (!base.includes("_") || base.startsWith("_")) continue;
        const parts = base.split("_");
        if (parts.length < 2 || parts.some((p) => !names.has(p))) continue;
        found.push({ name: g.name, parts });
      }
    }
    found.sort((a, b) => b.parts.length - a.parts.length);
    const seen = new Set<string>();
    const lines = found.filter((l) => !seen.has(l.parts.join(" ")) && seen.add(l.parts.join(" "))).map((l) => `  sub ${l.parts.join(" ")} by ${l.name};`);
    return lines.length ? `feature ${tag} {\n${lines.join("\n")}\n} ${tag};` : "";
  };
  put("liga", ligatures("liga", [null, "liga"]));
  put("dlig", ligatures("dlig", ["dlig"]));

  const slashed = ["zero.zero", "zero.slash"].find((n) => names.has(n));
  if (slashed && names.has("zero")) put("zero", singles("zero", [["zero", slashed]]));

  const otherCase = (name: string, upper: boolean): string | undefined => {
    const c = charOf.get(name);
    if (!c) return undefined;
    const other = [...(upper ? c.toLowerCase() : c.toUpperCase())];
    return other.length === 1 ? byUnicode.get(other[0].codePointAt(0)!) : undefined;
  };
  const smallCap = (name: string, upper: boolean): string | undefined => {
    const other = otherCase(name, upper);
    return [`${name}.sc`, other ? `${other}.sc` : ""].find((n) => n && names.has(n));
  };
  const letters = (re: RegExp) => glyphs.filter((g) => is(g.name, re)).map((g) => g.name);
  put("smcp", singles("smcp", [...withSuffix("smcp"), ...letters(/^\p{Ll}$/u).flatMap((n) => (smallCap(n, false) ? [[n, smallCap(n, false)!] as Pair] : []))]));
  put("c2sc", singles("c2sc", [...withSuffix("c2sc"), ...letters(/^\p{Lu}$/u).flatMap((n) => (smallCap(n, true) ? [[n, smallCap(n, true)!] as Pair] : []))]));

  const figurePairs = (suffix: string, also?: [string, string]): Pair[] => {
    const out: Pair[] = figures.filter((f) => names.has(`${f}.${suffix}`)).map((f) => [f, `${f}.${suffix}`] as Pair);
    if (also) for (const f of figures) if (names.has(`${f}.${also[0]}`) && names.has(`${f}.${also[1]}`)) out.push([`${f}.${also[0]}`, `${f}.${also[1]}`]);
    return out;
  };
  put("pnum", singles("pnum", figurePairs("pf")));
  put("tnum", singles("tnum", figurePairs("tf", ["osf", "tosf"])));
  put("onum", singles("onum", figurePairs("osf", ["tf", "tosf"])));
  put("lnum", singles("lnum", figurePairs("lf")));

  const numbered = new Map<string, Pair[]>();
  for (const g of glyphs) {
    const m = /^(.+)\.((?:ss(?:0[1-9]|1\d|20))|(?:cv(?:0[1-9]|[1-9]\d)))$/.exec(g.name);
    if (!m || !names.has(m[1])) continue;
    numbered.set(m[2], [...(numbered.get(m[2]) ?? []), [m[1], g.name]]);
  }
  const out = ORDER.flatMap((f) => (blocks.has(f) ? [blocks.get(f)!] : []));
  for (const tag of [...numbered.keys()].sort()) if (!skip.has(tag)) out.push(singles(tag, numbered.get(tag)!));
  return out.join("\n\n");
}
