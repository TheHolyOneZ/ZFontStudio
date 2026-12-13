import { BASIC_LATIN, LANGUAGE_DATA } from "./languageData.ts";

export interface LanguageSet {
  readonly code: string;
  readonly chars: readonly number[];
}

let sets: readonly LanguageSet[] | null = null;

export function languageSets(): readonly LanguageSet[] {
  sets ??= LANGUAGE_DATA.map(([code, latin, extra, missing]) => {
    const base = latin ? [...BASIC_LATIN].filter((c) => !missing.includes(c)) : [];
    return { code, chars: [...base, ...extra].map((c) => c.codePointAt(0)!) };
  });
  return sets;
}

export interface Coverage {
  readonly code: string;
  readonly total: number;
  readonly missing: readonly number[];
}

export function coverageOf(encoded: ReadonlySet<number>): Coverage[] {
  return languageSets().map(({ code, chars }) => ({ code, total: chars.length, missing: chars.filter((c) => !encoded.has(c)) }));
}

export function languageChars(code: string): ReadonlySet<number> {
  return new Set(languageSets().find((l) => l.code === code)?.chars ?? []);
}

<<<<<<< HEAD
export const SCRIPTS = ["Latn", "Grek", "Cyrl", "Armn", "Geor", "Hebr", "Arab", "Deva", "Mlym", "Thai", "Hang", "Hira", "Kana", "Hani"] as const;
=======
export const SCRIPTS = ["Latn", "Grek", "Cyrl", "Armn", "Geor", "Hebr", "Arab", "Deva", "Thai", "Hang", "Hira", "Kana", "Hani"] as const;
>>>>>>> ZFontStudio/working
export type Script = (typeof SCRIPTS)[number];

const TESTS = SCRIPTS.map((s) => [s, new RegExp(`\\p{Script=${s}}`, "u")] as const);
const cache = new Map<number, Script | null>();

export function scriptOf(cp: number): Script | null {
  const hit = cache.get(cp);
  if (hit !== undefined) return hit;
  const ch = String.fromCodePoint(cp);
  const found = TESTS.find(([, re]) => re.test(ch))?.[0] ?? null;
  cache.set(cp, found);
  return found;
}
