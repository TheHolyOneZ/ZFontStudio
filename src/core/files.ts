export type OpenTarget = "project" | "font";

const PROJECTS = new Set(["ufo", "designspace"]);
const FONTS = new Set(["ttf", "otf", "ttc", "otc", "woff", "woff2"]);

function trimmed(path: string): string {
  return path.replace(/[\\/]+$/, "");
}

export function openTarget(path: string): OpenTarget | null {
  const name = trimmed(path).split(/[\\/]/).pop() ?? "";
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return null;
  const ext = name.slice(dot + 1).toLowerCase();
  if (PROJECTS.has(ext)) return "project";
  if (FONTS.has(ext)) return "font";
  return null;
}
