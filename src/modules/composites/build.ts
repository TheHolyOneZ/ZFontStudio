import { glyphBounds, type Anchor, type Box, type GlyphLookup, type GlyphRecord, type Transform } from "../../core/api.ts";

export interface Decomposition {
  readonly base: number;
  readonly marks: readonly number[];
}

export function decompose(cp: number): Decomposition | null {
  const parts = [...String.fromCodePoint(cp).normalize("NFD")].map((c) => c.codePointAt(0)!);
  if (parts.length < 2) return null;
  const [base, ...marks] = parts;
  if (marks.some((m) => !/\p{M}/u.test(String.fromCodePoint(m)))) return null;
  return { base, marks };
}

const SPACING: Readonly<Record<number, number>> = {
  0x300: 0x60,
  0x301: 0xb4,
  0x302: 0x2c6,
  0x303: 0x2dc,
  0x304: 0xaf,
  0x306: 0x2d8,
  0x307: 0x2d9,
  0x308: 0xa8,
  0x30a: 0x2da,
  0x30b: 0x2dd,
  0x30c: 0x2c7,
  0x327: 0xb8,
  0x328: 0x2db,
};

const BELOW = new Set([0x316, 0x317, 0x318, 0x319, 0x31c, 0x31d, 0x31e, 0x31f, 0x320, 0x323, 0x324, 0x325, 0x326, 0x329, 0x32a, 0x32b, 0x32c, 0x32d, 0x32e, 0x32f, 0x330, 0x331, 0x332, 0x333]);
const DOTLESS: Readonly<Record<number, number>> = { 0x69: 0x131, 0x6a: 0x237 };

export type Placement = "above" | "below" | "cedilla" | "ogonek";

export function placementOf(mark: number): Placement {
  if (mark === 0x327) return "cedilla";
  if (mark === 0x328) return "ogonek";
  return BELOW.has(mark) ? "below" : "above";
}

export interface Master {
  readonly lookup: GlyphLookup;
  readonly byUnicode: ReadonlyMap<number, string>;
  readonly xHeight: number;
  readonly capHeight: number;
  readonly unitsPerEm: number;
}

export type Problem = { readonly kind: "noBase"; readonly char: number } | { readonly kind: "noMark"; readonly char: number } | { readonly kind: "notComposite" };

export interface Parts {
  readonly base: string;
  readonly marks: readonly string[];
}

const isUpper = (cp: number) => /\p{Lu}|\p{Lt}/u.test(String.fromCodePoint(cp));

export function findParts(d: Decomposition, m: Master): Parts | Problem {
  let base = m.byUnicode.get(d.base);
  const firstAbove = d.marks.length > 0 && placementOf(d.marks[0]) === "above";
  const dotless = DOTLESS[d.base];
  if (firstAbove && dotless !== undefined && m.byUnicode.has(dotless)) base = m.byUnicode.get(dotless);
  if (!base) return { kind: "noBase", char: d.base };
  const upper = isUpper(d.base);
  const marks: string[] = [];
  for (const mark of d.marks) {
    const spacing = SPACING[mark];
    const name = m.byUnicode.get(mark) ?? (spacing !== undefined ? m.byUnicode.get(spacing) : undefined);
    if (!name) return { kind: "noMark", char: mark };
    marks.push(upper && m.lookup(`${name}.case`) ? `${name}.case` : name);
  }
  return { base, marks };
}

export function compositeName(cp: number, parts: Parts, baseChar: number): string {
  if (parts.marks.length !== 1) return `uni${cp.toString(16).toUpperCase().padStart(4, "0")}`;
  const baseName = DOTLESS[baseChar] !== undefined && parts.base !== String.fromCodePoint(baseChar) ? String.fromCodePoint(baseChar) : parts.base;
  const mark = parts.marks[0].replace(/\.case$/, "").replace(/comb$/, "");
  return `${baseName}${mark}`;
}

const anchor = (g: GlyphRecord, name: string): Anchor | undefined => g.anchors.find((a) => a.name === name);

function center(b: Box | null, g: GlyphRecord): number {
  return b ? (b.xMin + b.xMax) / 2 : g.width / 2;
}

export function buildComposite(name: string, cp: number, d: Decomposition, parts: Parts, m: Master): GlyphRecord {
  const base = m.lookup(parts.base)!;
  const baseBox = glyphBounds(base, m.lookup);
  const gap = Math.round(m.unitsPerEm * 0.04);
  const components: { base: string; transform: Transform }[] = [{ base: parts.base, transform: [1, 0, 0, 1, 0, 0] }];
  let attachAbove: [number, number] | null = null;
  let attachBelow: [number, number] | null = null;
  parts.marks.forEach((markName, i) => {
    const mark = m.lookup(markName)!;
    const markBox = glyphBounds(mark, m.lookup);
    const where = placementOf(d.marks[i]);
    let dx = 0;
    let dy = 0;
    if (where === "above" || where === "below") {
      const key = where === "above" ? "top" : "bottom";
      const prev = where === "above" ? attachAbove : attachBelow;
      const own = anchor(mark, `_${key}`);
      const target = prev ?? (anchor(base, key) ? [anchor(base, key)!.x, anchor(base, key)!.y] : null);
      if (target && own) {
        dx = target[0] - own.x;
        dy = target[1] - own.y;
      } else {
        const tx = target ? target[0] : center(baseBox, base);
        dx = tx - center(markBox, mark);
        if (target) dy = where === "above" ? target[1] + gap - (markBox?.yMin ?? 0) : target[1] - gap - (markBox?.yMax ?? 0);
        else if (where === "above") dy = (baseBox?.yMax ?? m.xHeight) + gap - (markBox?.yMin ?? 0);
        else dy = (baseBox?.yMin ?? 0) - gap - (markBox?.yMax ?? 0);
      }
      dx = Math.round(dx);
      dy = Math.round(dy);
      const next = anchor(mark, key);
      const placedTop: [number, number] = next ? [next.x + dx, next.y + dy] : [Math.round(center(markBox, mark) + dx), Math.round((where === "above" ? (markBox?.yMax ?? 0) : (markBox?.yMin ?? 0)) + dy)];
      if (where === "above") attachAbove = placedTop;
      else attachBelow = placedTop;
    } else {
      const key = where === "cedilla" ? "bottom" : "ogonek";
      const target = anchor(base, key);
      const own = anchor(mark, `_${key}`);
      if (target && own) {
        dx = target.x - own.x;
        dy = target.y - own.y;
      } else if (where === "cedilla") {
        dx = center(baseBox, base) - center(markBox, mark);
      } else {
        dx = (baseBox?.xMax ?? base.width) - (markBox?.xMax ?? mark.width);
      }
      dx = Math.round(dx);
      dy = Math.round(dy);
    }
    components.push({ base: markName, transform: [1, 0, 0, 1, dx, dy] });
  });
  return {
    kind: "glyph",
    name,
    width: base.width,
    height: base.height,
    unicodes: [cp],
    contours: [],
    components,
    anchors: [],
    guidelines: [],
    lib: {},
  };
}

export function isPlainComposite(g: GlyphRecord | undefined): boolean {
  return !g || g.contours.length === 0;
}

export function charsOf(text: string): number[] {
  const out: number[] = [];
  for (const c of text) {
    const cp = c.codePointAt(0)!;
    if (/\s/u.test(c) || out.includes(cp)) continue;
    out.push(cp);
  }
  return out;
}
