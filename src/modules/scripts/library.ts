import type { StudioApi } from "../../core/api.ts";

export interface SavedScript {
  readonly name: string;
  readonly code: string;
}

export const LIBRARY = "scripts.library";
export const CURRENT = "scripts.current";

export const EXAMPLES: readonly SavedScript[] = [
  {
    name: "Lowercase right side +10",
    code: "for (const g of font.glyphs) {\n  if (g.isLowercase) g.rightMargin += 10;\n}\n",
  },
  {
    name: "List glyphs with nothing drawn",
    code: "const empty = font.glyphs.filter((g) => g.isEmpty && g.category !== \"space\");\nprint(empty.length, \"glyphs with nothing drawn\");\nfor (const g of empty) print(g.name, g.char);\n",
  },
  {
    name: "Center the selected glyphs",
    code: "for (const g of selection) {\n  const left = g.leftMargin;\n  const right = g.rightMargin;\n  if (left === null || right === null) continue;\n  const side = Math.round((left + right) / 2);\n  g.leftMargin = side;\n  g.rightMargin = side;\n}\n",
  },
  {
    name: "Rebuild accented glyphs",
    code: "run(\"composites.rebuild\");\n",
  },
];

export function loadLibrary(api: StudioApi): SavedScript[] {
  const raw = api.settings.get<string>(LIBRARY);
  if (!raw) return [...EXAMPLES];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) return parsed.filter((s): s is SavedScript => !!s && typeof s.name === "string" && typeof s.code === "string");
  } catch {
    return [...EXAMPLES];
  }
  return [...EXAMPLES];
}

export function saveLibrary(api: StudioApi, scripts: readonly SavedScript[]) {
  api.settings.set(LIBRARY, JSON.stringify(scripts));
}

export function uniqueName(scripts: readonly SavedScript[], base: string): string {
  const names = new Set(scripts.map((s) => s.name));
  if (!names.has(base)) return base;
  for (let i = 2; ; i++) if (!names.has(`${base} ${i}`)) return `${base} ${i}`;
}
