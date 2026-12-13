import type { PlistDict, PlistValue } from "./document/model.ts";

export const ICONS_KEY = "com.zfontstudio.icons";
export const PUA_START = 0xe000;
export const PUA_END = 0xf8ff;

export function iconName(stem: string, taken: ReadonlySet<string>): string {
  let base = stem
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!base) base = "icon";
  if (/^[0-9]/.test(base)) base = `icon_${base}`;
  if (base.length > 60) base = base.slice(0, 60).replace(/_+$/, "");
  let name = base;
  for (let n = 2; taken.has(name); n++) name = `${base}_${n}`;
  return name;
}

export function freeCodepoints(used: ReadonlySet<number>, count: number): number[] {
  const out: number[] = [];
  for (let cp = PUA_START; cp <= PUA_END && out.length < count; cp++) if (!used.has(cp)) out.push(cp);
  return out;
}

export function ligatureChars(texts: Iterable<string>): number[] {
  const set = new Set<number>();
  for (const t of texts) for (const ch of t) set.add(ch.codePointAt(0)!);
  return [...set].sort((a, b) => a - b);
}

export function readIcons(lib: PlistDict): Map<string, string> {
  const out = new Map<string, string>();
  const raw = lib[ICONS_KEY];
  if (raw?.t !== "dict") return out;
  for (const [name, value] of Object.entries(raw.v)) if (value.t === "string" && value.v) out.set(name, value.v);
  return out;
}

export function writeIcons(lib: PlistDict, icons: ReadonlyMap<string, string>): PlistDict {
  const next: Record<string, PlistValue> = { ...lib };
  if (icons.size === 0) delete next[ICONS_KEY];
  else next[ICONS_KEY] = { t: "dict", v: Object.fromEntries([...icons].map(([k, v]) => [k, { t: "string", v } as PlistValue])) };
  return next;
}

export function iconFeature(icons: ReadonlyMap<string, string>, glyphFor: (cp: number) => string | undefined, exists: (name: string) => boolean): string {
  const rules: { parts: string[]; name: string }[] = [];
  for (const [name, text] of icons) {
    if (!exists(name)) continue;
    const parts = [...text].map((ch) => glyphFor(ch.codePointAt(0)!));
    if (parts.length < 2 || parts.some((p) => p === undefined)) continue;
    rules.push({ parts: parts as string[], name });
  }
  if (rules.length === 0) return "";
  rules.sort((a, b) => b.parts.length - a.parts.length || a.name.localeCompare(b.name));
  const seen = new Set<string>();
  const lines = rules.filter((r) => !seen.has(r.parts.join(" ")) && seen.add(r.parts.join(" "))).map((r) => `    sub ${r.parts.join(" ")} by ${r.name};`);
  return `feature liga {\n  lookup icon_names {\n${lines.join("\n")}\n  } icon_names;\n} liga;`;
}

export interface IconEntry {
  readonly name: string;
  readonly code: number;
}

const cssString = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n]/g, " ")}"`;
const hex = (cp: number) => cp.toString(16).toUpperCase().padStart(4, "0");

export function iconCss(family: string, fontFile: string, icons: readonly IconEntry[]): string {
  const rules = icons.map((i) => `.icon-${i.name}::before {\n  content: "\\${hex(i.code).toLowerCase()}";\n}`);
  return [
    `@font-face {\n  font-family: ${cssString(family)};\n  src: url(${cssString(encodeURI(fontFile))}) format("woff2");\n  font-display: block;\n}`,
    `.icon {\n  display: inline-block;\n  font-family: ${cssString(family)};\n  font-style: normal;\n  font-weight: normal;\n  line-height: 1;\n  letter-spacing: normal;\n  text-transform: none;\n  white-space: nowrap;\n  font-feature-settings: "liga";\n  -webkit-font-smoothing: antialiased;\n}`,
    ...rules,
  ].join("\n\n") + "\n";
}

export interface CheatSheetText {
  readonly title: string;
  readonly intro: string;
  readonly name: string;
  readonly code: string;
  readonly className: string;
}

const html = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function iconHtml(cssFile: string, icons: readonly IconEntry[], text: CheatSheetText, lang: string): string {
  const rows = icons
    .map(
      (i) => `      <li>
        <span class="icon glyph" aria-hidden="true">${html(i.name)}</span>
        <dl>
          <dt>${html(text.name)}</dt><dd><code>${html(i.name)}</code></dd>
          <dt>${html(text.code)}</dt><dd><code>U+${hex(i.code)}</code></dd>
          <dt>${html(text.className)}</dt><dd><code>icon-${html(i.name)}</code></dd>
        </dl>
      </li>`,
    )
    .join("\n");
  const sample = icons[0] ? html(icons[0].name) : "name";
  return `<!doctype html>
<html lang="${html(lang)}">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${html(text.title)}</title>
    <link rel="stylesheet" href="${html(encodeURI(cssFile))}">
    <style>
      :root { color-scheme: light dark; --fg: #1d1d22; --muted: #686872; --line: #dcdce2; --bg: #fbfbfc; }
      @media (prefers-color-scheme: dark) { :root { --fg: #ececf1; --muted: #9a9aa5; --line: #34343b; --bg: #17171b; } }
      body { margin: 0; padding: 32px 16px 48px; background: var(--bg); color: var(--fg); font: 14px/1.5 system-ui, sans-serif; }
      main { max-width: 1080px; margin: 0 auto; }
      h1 { margin: 0 0 8px; font-size: 22px; font-weight: 600; }
      p { margin: 0 0 6px; color: var(--muted); max-width: 70ch; }
      pre { margin: 12px 0 28px; padding: 12px; border: 1px solid var(--line); border-radius: 6px; overflow-x: auto; }
      ul { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 0; margin: 0; padding: 0; list-style: none; border-top: 1px solid var(--line); border-left: 1px solid var(--line); }
      li { display: flex; gap: 14px; align-items: center; padding: 14px; border-right: 1px solid var(--line); border-bottom: 1px solid var(--line); }
      .glyph { font-size: 36px; min-width: 40px; text-align: center; }
      dl { display: grid; grid-template-columns: auto 1fr; gap: 2px 8px; margin: 0; font-size: 12px; }
      dt { color: var(--muted); }
      dd { margin: 0; overflow-wrap: anywhere; }
      code { font-family: ui-monospace, monospace; }
    </style>
  </head>
  <body>
    <main>
      <h1>${html(text.title)}</h1>
      <p>${html(text.intro)}</p>
      <pre><code>&lt;span class="icon"&gt;${sample}&lt;/span&gt;
&lt;span class="icon icon-${sample}"&gt;&lt;/span&gt;</code></pre>
      <ul>
${rows}
      </ul>
    </main>
  </body>
</html>
`;
}
