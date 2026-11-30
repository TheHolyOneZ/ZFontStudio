export interface VerticalExtents {
  readonly yMin: number;
  readonly yMax: number;
}

export interface VerticalMetrics {
  readonly openTypeOS2TypoAscender: number;
  readonly openTypeOS2TypoDescender: number;
  readonly openTypeOS2TypoLineGap: number;
  readonly openTypeHheaAscender: number;
  readonly openTypeHheaDescender: number;
  readonly openTypeHheaLineGap: number;
  readonly openTypeOS2WinAscent: number;
  readonly openTypeOS2WinDescent: number;
}

export const VERTICAL_KEYS = [
  "openTypeOS2TypoAscender",
  "openTypeOS2TypoDescender",
  "openTypeOS2TypoLineGap",
  "openTypeHheaAscender",
  "openTypeHheaDescender",
  "openTypeHheaLineGap",
  "openTypeOS2WinAscent",
  "openTypeOS2WinDescent",
] as const;

export const USE_TYPO_METRICS = 7;

const LINE = 1.2;

export function suggestVertical(upm: number, ascender: number, descender: number, all: VerticalExtents, letters: VerticalExtents): VerticalMetrics {
  let top = Math.max(Math.round(ascender), Math.ceil(letters.yMax));
  let bottom = Math.min(Math.round(descender), Math.floor(letters.yMin));
  const short = Math.round(upm * LINE) - (top - bottom);
  if (short > 0) {
    const half = Math.ceil(short / 2);
    top += half;
    bottom -= short - half;
  }
  return {
    openTypeOS2TypoAscender: top,
    openTypeOS2TypoDescender: bottom,
    openTypeOS2TypoLineGap: 0,
    openTypeHheaAscender: top,
    openTypeHheaDescender: bottom,
    openTypeHheaLineGap: 0,
    openTypeOS2WinAscent: Math.max(0, Math.ceil(Math.max(all.yMax, top))),
    openTypeOS2WinDescent: Math.max(0, Math.ceil(Math.max(-all.yMin, -bottom))),
  };
}

export type VerticalProblem = "clipTop" | "clipBottom" | "lineMismatch" | "typoFlag";

export function verticalProblems(m: { readonly [K in (typeof VERTICAL_KEYS)[number]]: number | null }, useTypo: boolean, all: VerticalExtents): VerticalProblem[] {
  const out: VerticalProblem[] = [];
  if (m.openTypeOS2WinAscent !== null && all.yMax > m.openTypeOS2WinAscent) out.push("clipTop");
  if (m.openTypeOS2WinDescent !== null && -all.yMin > m.openTypeOS2WinDescent) out.push("clipBottom");
  const pairs: readonly [number | null, number | null][] = [
    [m.openTypeOS2TypoAscender, m.openTypeHheaAscender],
    [m.openTypeOS2TypoDescender, m.openTypeHheaDescender],
    [m.openTypeOS2TypoLineGap, m.openTypeHheaLineGap],
  ];
  if (pairs.some(([a, b]) => a !== null && b !== null && a !== b)) out.push("lineMismatch");
  if (!useTypo && m.openTypeOS2TypoAscender !== null && m.openTypeOS2WinAscent !== null && m.openTypeOS2TypoAscender !== m.openTypeOS2WinAscent) out.push("typoFlag");
  return out;
}
