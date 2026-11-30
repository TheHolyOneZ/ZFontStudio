export const PROOF_TEXTS: readonly string[] = [
  "HAMBURGEFONSTIV",
  "hamburgefonstiv",
  "The quick brown fox jumps over the lazy dog",
  "Sphinx of black quartz, judge my vow",
  "AV AT AY LT LY To Tr Ty Va Vo We Yo",
  "0123456789 +−×÷=%",
  "ÀÉÎÕÜ àéîõü ÇçÑñ ẞß",
  "“Quotes” ‘single’ «guillemets» (parens) [brackets]",
];

export interface SampleGlyph {
  readonly name: string;
  readonly unicode: number | null;
}

type Kind = "upper" | "lower" | "figure" | "other";

function kindOf(g: SampleGlyph): Kind {
  if (g.unicode === null) return "other";
  const c = String.fromCodePoint(g.unicode);
  if (/\p{Lu}|\p{Lt}/u.test(c)) return "upper";
  if (/\p{Ll}/u.test(c)) return "lower";
  if (/\p{Nd}/u.test(c)) return "figure";
  return "other";
}

const CONTROLS: Readonly<Record<Kind, readonly (readonly [string, string])[]>> = {
  upper: [["H", "O"]],
  lower: [
    ["n", "o"],
    ["H", "O"],
  ],
  figure: [
    ["0", "1"],
    ["H", "O"],
  ],
  other: [
    ["H", "O"],
    ["n", "o"],
  ],
};

function token(g: SampleGlyph): string {
  if (g.unicode !== null) {
    const c = String.fromCodePoint(g.unicode);
    if (!/[\p{M}\p{C}\s/]/u.test(c)) return c;
  }
  return `/${g.name} `;
}

export function spacingTexts(glyph: SampleGlyph, has: (char: string) => boolean): string[] {
  const g = token(glyph);
  const pair = CONTROLS[kindOf(glyph)].find(([a, b]) => has(a) && has(b));
  if (!pair) return [`${g}${g}${g}`];
  const [a, b] = pair;
  return [`${a}${a}${g}${a}${b}${a}${g}${b}${b}`, `${a}${g}${a} ${b}${g}${b}`, `${g}${g}${g}`].map((s) => s.trimEnd());
}

export function parseSaved(raw: string): string[] {
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && v.trim().length > 0) : [];
  } catch {
    return [];
  }
}

export function withSaved(saved: readonly string[], text: string): string[] {
  const t = text.trim();
  if (!t || saved.includes(t)) return [...saved];
  return [t, ...saved].slice(0, 30);
}
