import type { Guideline, PlistDict, PlistValue } from "./model.ts";

/** Glyph lib key mirroring which guidelines are dashed, so the style survives saving to disk. */
export const DASHED_LIB_KEY = "com.zfontstudio.dashedGuides";

/** Guideline indices recorded as dashed in a glyph lib entry. */
export function dashedIndices(lib: PlistDict | undefined): ReadonlySet<number> {
  const raw = lib?.[DASHED_LIB_KEY];
  if (!raw || raw.t !== "dict") return new Set();
  const out = new Set<number>();
  for (const [k, v] of Object.entries(raw.v)) {
    if (v.t === "bool" && v.v) {
      const n = Number(k);
      if (Number.isInteger(n) && n >= 0) out.add(n);
    }
  }
  return out;
}

/** Applies the lib-recorded dashed style when a glyph record is loaded from disk. */
export function applyDashed(guidelines: readonly Guideline[], lib: PlistDict | undefined): readonly Guideline[] {
  const dashed = dashedIndices(lib);
  if (dashed.size === 0) return guidelines;
  return guidelines.map((g, i) => (dashed.has(i) && g.dashed !== true ? { ...g, dashed: true } : g));
}

/** Rebuilds the glyph lib entry so it marks exactly the indices of the dashed guidelines. */
export function dashedLib(guidelines: readonly Guideline[], lib: PlistDict): PlistDict {
  const idx: string[] = [];
  guidelines.forEach((g, i) => {
    if (g.dashed) idx.push(String(i));
  });
  const { [DASHED_LIB_KEY]: _drop, ...rest } = lib;
  if (idx.length === 0) return rest;
  const v: Record<string, PlistValue> = {};
  for (const k of idx) v[k] = { t: "bool", v: true };
  return { ...rest, [DASHED_LIB_KEY]: { t: "dict", v } };
}
