import { useSyncExternalStore } from "react";
import de from "../locales/de.json";
import en from "../locales/en.json";
import es from "../locales/es.json";
import fr from "../locales/fr.json";
import hu from "../locales/hu.json";
import ja from "../locales/ja.json";
import ptBR from "../locales/pt-BR.json";
import ru from "../locales/ru.json";
import zhCN from "../locales/zh-CN.json";
import zhTW from "../locales/zh-TW.json";
import { matchLocale, translate, type LocaleCode } from "./locale.ts";

export type Dict = typeof en;

type PluralBase<K extends string> = K extends `${infer B}_one` ? B : K extends `${infer B}_other` ? B : never;

export type TKey = keyof Dict | PluralBase<keyof Dict & string>;
export type LocalePref = LocaleCode | "system";
export type { LocaleCode } from "./locale.ts";
export { LOCALES } from "./locale.ts";

const DICTS: Record<LocaleCode, Partial<Record<string, string>>> = {
  en,
  de,
  es,
  fr,
  hu,
  "pt-BR": ptBR,
  ru,
  ja,
  "zh-CN": zhCN,
  "zh-TW": zhTW,
};

const STORAGE_KEY = "zfs.locale";

export function isLocalePref(v: unknown): v is LocalePref {
  return v === "system" || (typeof v === "string" && v in DICTS);
}

export function detectLocale(): LocaleCode {
  const tags = typeof navigator !== "undefined" ? (navigator.languages?.length ? navigator.languages : [navigator.language]) : [];
  for (const tag of tags) {
    const hit = tag ? matchLocale(tag) : null;
    if (hit) return hit;
  }
  return "en";
}

function readStoredPref(): LocalePref {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (isLocalePref(raw)) return raw;
  } catch {}
  return "system";
}

let pref: LocalePref = readStoredPref();
let resolved: LocaleCode = pref === "system" ? detectLocale() : pref;
let plurals = new Intl.PluralRules(resolved);
let version = 0;
const listeners = new Set<() => void>();

function stamp() {
  if (typeof document !== "undefined") document.documentElement.lang = resolved;
}

stamp();

export function setLocalePref(next: LocalePref) {
  if (next === pref) return;
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {}
  pref = next;
  resolved = next === "system" ? detectLocale() : next;
  plurals = new Intl.PluralRules(resolved);
  stamp();
  version++;
  for (const l of listeners) l();
}

export function t(key: TKey, vars?: Record<string, string | number>): string {
  return translate(DICTS[resolved], en, plurals, key, vars);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useT(): typeof t {
  useSyncExternalStore(subscribe, () => version, () => version);
  return t;
}
