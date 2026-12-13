export type LocaleCode = "en" | "de" | "es" | "fr" | "hu" | "pt-BR" | "ru" | "ja" | "zh-CN" | "zh-TW";

export interface LocaleInfo {
  readonly code: LocaleCode;
  readonly name: string;
  readonly english: string;
}

export const LOCALES: readonly LocaleInfo[] = [
  { code: "en", name: "English", english: "English" },
  { code: "de", name: "Deutsch", english: "German" },
  { code: "es", name: "Español", english: "Spanish" },
  { code: "fr", name: "Français", english: "French" },
  { code: "hu", name: "Magyar", english: "Hungarian" },
  { code: "pt-BR", name: "Português (Brasil)", english: "Portuguese (Brazil)" },
  { code: "ru", name: "Русский", english: "Russian" },
  { code: "ja", name: "日本語", english: "Japanese" },
  { code: "zh-CN", name: "简体中文", english: "Chinese (Simplified)" },
  { code: "zh-TW", name: "繁體中文", english: "Chinese (Traditional)" },
];

const REGION_HINTS: Record<string, LocaleCode> = {
  zh: "zh-CN",
  "zh-hans": "zh-CN",
  "zh-cn": "zh-CN",
  "zh-sg": "zh-CN",
  "zh-my": "zh-CN",
  "zh-hant": "zh-TW",
  "zh-tw": "zh-TW",
  "zh-hk": "zh-TW",
  "zh-mo": "zh-TW",
  pt: "pt-BR",
  "pt-pt": "pt-BR",
};

export function matchLocale(tag: string): LocaleCode | null {
  const lower = tag.toLowerCase();
  const exact = LOCALES.find((l) => l.code.toLowerCase() === lower);
  if (exact) return exact.code;
  if (REGION_HINTS[lower]) return REGION_HINTS[lower];
  const parts = lower.split("-");
  for (let i = parts.length - 1; i >= 2; i--) {
    const shorter = parts.slice(0, i).join("-");
    if (REGION_HINTS[shorter]) return REGION_HINTS[shorter];
    const hit = LOCALES.find((l) => l.code.toLowerCase() === shorter);
    if (hit) return hit.code;
  }
  const primary = parts[0];
  if (REGION_HINTS[primary]) return REGION_HINTS[primary];
  return LOCALES.find((l) => l.code.toLowerCase().split("-")[0] === primary)?.code ?? null;
}

export type Messages = Partial<Record<string, string>>;

export function interpolate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole));
}

export function translate(
  dict: Messages,
  fallback: Messages,
  plurals: Intl.PluralRules,
  key: string,
  vars?: Record<string, string | number>,
): string {
  let raw: string | undefined;
  if (vars && typeof vars.count === "number") {
    const category = plurals.select(vars.count);
    raw = dict[`${key}_${category}`] ?? dict[`${key}_other`] ?? fallback[`${key}_${category}`] ?? fallback[`${key}_other`];
  }
  raw ??= dict[key] ?? fallback[key];
  if (raw === undefined) return key;
  return vars ? interpolate(raw, vars) : raw;
}
