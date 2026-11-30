import { cssVarsFor, tokensFor, type Appearance, type ThemeBase } from "./themeTokens.ts";

export type ThemePref = "dark" | "light" | "system";

let appliedKeys: string[] = [];
let switchTimer: number | undefined;

export function resolveTheme(pref: ThemePref): ThemeBase {
  if (pref !== "system") return pref;
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

export function paintTheme(app: Appearance, base: ThemeBase, animate: boolean) {
  const root = document.documentElement;
  if (animate) {
    root.classList.add("theme-switching");
    window.clearTimeout(switchTimer);
    switchTimer = window.setTimeout(() => root.classList.remove("theme-switching"), 300);
  }
  root.dataset.theme = base;
  const vars = cssVarsFor(tokensFor(app, base), base);
  for (const key of appliedKeys) if (!(key in vars)) root.style.removeProperty(key);
  for (const [key, value] of Object.entries(vars)) {
    if (key === "color-scheme") root.style.colorScheme = value;
    else root.style.setProperty(key, value);
  }
  appliedKeys = Object.keys(vars);
  root.style.setProperty("--rs", String(app.radius));
}

export function onSystemThemeChange(listener: () => void): () => void {
  const query = window.matchMedia("(prefers-color-scheme: light)");
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}
