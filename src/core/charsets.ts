export type CharsetId = "basic" | "western" | "european" | "empty";

export const CHARSET_IDS: readonly CharsetId[] = ["basic", "western", "european", "empty"];

export const isCharsetId = (v: unknown): v is CharsetId => typeof v === "string" && (CHARSET_IDS as readonly string[]).includes(v);

const ASCII = Array.from({ length: 0x7e - 0x20 + 1 }, (_, i) => 0x20 + i);
const WESTERN_EXTRA = [
  ..."ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞßàáâãäåæçèéêëìíîïðñòóôõöøùúûüýþÿŒœŸ",
  ..."¡¢£¤¥¦§¨©ª«¬®¯°±²³´µ¶·¸¹º»¼½¾¿×÷",
  ..."–—‘’‚“”„†‡•…‰‹›€™ıˆ˜",
].map((c) => c.codePointAt(0)!);
const EUROPEAN_EXTRA = [..."ĀāĂăĄąĆćĈĉĊċČčĎďĐđĒēĔĕĖėĘęĚěĜĝĞğĠġĢģĤĥĦħĨĩĪīĬĭĮįİĲĳĴĵĶķĹĺĻļĽľĿŀŁłŃńŅņŇňŌōŎŏŐőŔŕŖŗŘřŚśŜŝŞşŠšŢţŤťŦŧŨũŪūŬŭŮůŰűŲųŴŵŶŷŹźŻżŽžȘșȚțˇ˘˙˚˛˝"].map((c) => c.codePointAt(0)!);
const NBSP = 0xa0;

export function charset(id: CharsetId): number[] {
  if (id === "empty") return [0x20];
  const out = [...ASCII];
  if (id !== "basic") out.push(NBSP, 0xad, ...WESTERN_EXTRA);
  if (id === "european") out.push(...EUROPEAN_EXTRA);
  return [...new Set(out)];
}

const NAMES: Readonly<Record<number, string>> = {
  0x20: "space",
  0x21: "exclam",
  0x22: "quotedbl",
  0x23: "numbersign",
  0x24: "dollar",
  0x25: "percent",
  0x26: "ampersand",
  0x27: "quotesingle",
  0x28: "parenleft",
  0x29: "parenright",
  0x2a: "asterisk",
  0x2b: "plus",
  0x2c: "comma",
  0x2d: "hyphen",
  0x2e: "period",
  0x2f: "slash",
  0x30: "zero",
  0x31: "one",
  0x32: "two",
  0x33: "three",
  0x34: "four",
  0x35: "five",
  0x36: "six",
  0x37: "seven",
  0x38: "eight",
  0x39: "nine",
  0x3a: "colon",
  0x3b: "semicolon",
  0x3c: "less",
  0x3d: "equal",
  0x3e: "greater",
  0x3f: "question",
  0x40: "at",
  0x5b: "bracketleft",
  0x5c: "backslash",
  0x5d: "bracketright",
  0x5e: "asciicircum",
  0x5f: "underscore",
  0x60: "grave",
  0x7b: "braceleft",
  0x7c: "bar",
  0x7d: "braceright",
  0x7e: "asciitilde",
  0xa0: "uni00A0",
  0xa1: "exclamdown",
  0xa2: "cent",
  0xa3: "sterling",
  0xa4: "currency",
  0xa5: "yen",
  0xa6: "brokenbar",
  0xa7: "section",
  0xa8: "dieresis",
  0xa9: "copyright",
  0xaa: "ordfeminine",
  0xab: "guillemotleft",
  0xac: "logicalnot",
  0xad: "uni00AD",
  0xae: "registered",
  0xaf: "macron",
  0xb0: "degree",
  0xb1: "plusminus",
  0xb2: "twosuperior",
  0xb3: "threesuperior",
  0xb4: "acute",
  0xb5: "mu",
  0xb6: "paragraph",
  0xb7: "periodcentered",
  0xb8: "cedilla",
  0xb9: "onesuperior",
  0xba: "ordmasculine",
  0xbb: "guillemotright",
  0xbc: "onequarter",
  0xbd: "onehalf",
  0xbe: "threequarters",
  0xbf: "questiondown",
  0xc6: "AE",
  0xd0: "Eth",
  0xd7: "multiply",
  0xd8: "Oslash",
  0xde: "Thorn",
  0xdf: "germandbls",
  0xe6: "ae",
  0xf0: "eth",
  0xf7: "divide",
  0xf8: "oslash",
  0xfe: "thorn",
  0x110: "Dcroat",
  0x111: "dcroat",
  0x122: "Gcommaaccent",
  0x123: "gcommaaccent",
  0x126: "Hbar",
  0x127: "hbar",
  0x131: "dotlessi",
  0x132: "IJ",
  0x133: "ij",
  0x136: "Kcommaaccent",
  0x137: "kcommaaccent",
  0x13b: "Lcommaaccent",
  0x13c: "lcommaaccent",
  0x13f: "Ldot",
  0x140: "ldot",
  0x141: "Lslash",
  0x142: "lslash",
  0x145: "Ncommaaccent",
  0x146: "ncommaaccent",
  0x152: "OE",
  0x153: "oe",
  0x156: "Rcommaaccent",
  0x157: "rcommaaccent",
  0x162: "uni0162",
  0x163: "uni0163",
  0x166: "Tbar",
  0x167: "tbar",
  0x218: "Scommaaccent",
  0x219: "scommaaccent",
  0x21a: "Tcommaaccent",
  0x21b: "tcommaaccent",
  0x237: "dotlessj",
  0x2c6: "circumflex",
  0x2c7: "caron",
  0x2d8: "breve",
  0x2d9: "dotaccent",
  0x2da: "ring",
  0x2db: "ogonek",
  0x2dc: "tilde",
  0x2dd: "hungarumlaut",
  0x300: "gravecomb",
  0x301: "acutecomb",
  0x302: "circumflexcomb",
  0x303: "tildecomb",
  0x304: "macroncomb",
  0x306: "brevecomb",
  0x307: "dotaccentcomb",
  0x308: "dieresiscomb",
  0x30a: "ringcomb",
  0x30b: "hungarumlautcomb",
  0x30c: "caroncomb",
  0x326: "commaaccentcomb",
  0x327: "cedillacomb",
  0x328: "ogonekcomb",
  0x2013: "endash",
  0x2014: "emdash",
  0x2018: "quoteleft",
  0x2019: "quoteright",
  0x201a: "quotesinglbase",
  0x201c: "quotedblleft",
  0x201d: "quotedblright",
  0x201e: "quotedblbase",
  0x2020: "dagger",
  0x2021: "daggerdbl",
  0x2022: "bullet",
  0x2026: "ellipsis",
  0x2030: "perthousand",
  0x2039: "guilsinglleft",
  0x203a: "guilsinglright",
  0x20ac: "Euro",
  0x2122: "trademark",
};

const MARK_SUFFIX: Readonly<Record<number, string>> = {
  0x300: "grave",
  0x301: "acute",
  0x302: "circumflex",
  0x303: "tilde",
  0x304: "macron",
  0x306: "breve",
  0x307: "dotaccent",
  0x308: "dieresis",
  0x30a: "ring",
  0x30b: "hungarumlaut",
  0x30c: "caron",
  0x326: "commaaccent",
  0x327: "cedilla",
  0x328: "ogonek",
};

const hex = (cp: number) => cp.toString(16).toUpperCase().padStart(4, "0");

export function glyphNameFor(cp: number): string {
  const known = NAMES[cp];
  if (known) return known;
  const ch = String.fromCodePoint(cp);
  if (/^[A-Za-z]$/.test(ch)) return ch;
  const parts = [...ch.normalize("NFD")].map((c) => c.codePointAt(0)!);
  if (parts.length === 2 && /^[A-Za-z]$/.test(String.fromCodePoint(parts[0])) && MARK_SUFFIX[parts[1]]) return `${String.fromCodePoint(parts[0])}${MARK_SUFFIX[parts[1]]}`;
  return cp > 0xffff ? `u${cp.toString(16).toUpperCase()}` : `uni${hex(cp)}`;
}

export function marksFor(codepoints: readonly number[]): number[] {
  const marks = new Set<number>();
  for (const cp of codepoints) {
    const parts = [...String.fromCodePoint(cp).normalize("NFD")].map((c) => c.codePointAt(0)!);
    for (const p of parts.slice(1)) if (MARK_SUFFIX[p]) marks.add(p);
  }
  return [...marks].sort((a, b) => a - b);
}

export function isComposed(cp: number): boolean {
  return [...String.fromCodePoint(cp).normalize("NFD")].length > 1;
}

export interface NewFontOptions {
  readonly family: string;
  readonly style: string;
  readonly charset: CharsetId;
  readonly unitsPerEm: number;
}

export interface NewGlyph {
  readonly name: string;
  readonly unicode: number | null;
  readonly width: number;
}

export interface NewFontPlan {
  readonly family: string;
  readonly style: string;
  readonly unitsPerEm: number;
  readonly ascender: number;
  readonly descender: number;
  readonly xHeight: number;
  readonly capHeight: number;
  readonly glyphs: readonly NewGlyph[];
  readonly composed: readonly number[];
}

const BY_NAME = new Map(Object.entries(NAMES).map(([cp, name]) => [name, Number(cp)] as const));

export function agl(name: string): number | null {
  const known = BY_NAME.get(name);
  if (known !== undefined) return known;
  if (/^[A-Za-z]$/.test(name)) return name.codePointAt(0)!;
  const m = /^([A-Za-z])([a-z]+)$/.exec(name);
  const mark = m ? Object.entries(MARK_SUFFIX).find(([, suffix]) => suffix === m[2]) : undefined;
  if (!m || !mark) return null;
  const composed = `${m[1]}${String.fromCodePoint(Number(mark[0]))}`.normalize("NFC");
  return [...composed].length === 1 ? composed.codePointAt(0)! : null;
}

export function defaultWidth(cp: number | null, upm: number): number {
  const e = (f: number) => Math.round(upm * f);
  if (cp === null) return e(0.5);
  const ch = String.fromCodePoint(cp);
  if (cp === 0x20 || cp === NBSP) return e(0.25);
  if (/\p{M}/u.test(ch)) return 0;
  if (/\p{Lu}/u.test(ch)) return e(0.65);
  if (/\p{Ll}/u.test(ch)) return e(0.52);
  if (/\p{N}/u.test(ch)) return e(0.55);
  if (/\p{P}/u.test(ch)) return e(0.3);
  return e(0.55);
}

export function newFontPlan(o: NewFontOptions): NewFontPlan {
  const upm = o.unitsPerEm;
  const chars = charset(o.charset);
  const direct = chars.filter((cp) => !isComposed(cp));
  const composed = chars.filter(isComposed);
  const marks = marksFor(composed);
  const glyphs: NewGlyph[] = [{ name: ".notdef", unicode: null, width: Math.round(upm * 0.5) }];
  const seen = new Set<string>([".notdef"]);
  for (const cp of [...direct, ...marks]) {
    const name = glyphNameFor(cp);
    if (seen.has(name)) continue;
    seen.add(name);
    glyphs.push({ name, unicode: cp, width: defaultWidth(cp, upm) });
  }
  return {
    family: o.family.trim() || "Untitled",
    style: o.style.trim() || "Regular",
    unitsPerEm: upm,
    ascender: Math.round(upm * 0.75),
    descender: -Math.round(upm * 0.25),
    xHeight: Math.round(upm * 0.5),
    capHeight: Math.round(upm * 0.7),
    glyphs,
    composed,
  };
}
