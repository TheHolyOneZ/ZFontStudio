import type { StudioApi } from "../../core/api.ts";

const cache = new Map<string, Intl.DisplayNames>();

export function displayName(api: StudioApi, type: "language" | "script", code: string): string {
  const chosen = api.settings.get<string>("core.locale");
  const locale = chosen && chosen !== "system" ? chosen : document.documentElement.lang || "en";
  const key = `${locale}|${type}`;
  let names = cache.get(key);
  if (!names) cache.set(key, (names = new Intl.DisplayNames([locale, "en"], { type })));
  try {
    const name = names.of(code) ?? code;
    return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
  } catch {
    return code;
  }
}
