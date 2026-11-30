import type { GlyphRecord, PlistDict } from "../../core/api.ts";

export type UnicodeParse = { readonly ok: true; readonly values: number[] } | { readonly ok: false; readonly bad: string };

export function formatUnicodes(values: readonly number[]): string {
  return values.map((u) => u.toString(16).toUpperCase().padStart(4, "0")).join(" ");
}

export function parseUnicodes(text: string): UnicodeParse {
  const values: number[] = [];
  for (const raw of text.split(/[\s,]+/).filter(Boolean)) {
    const hex = raw.replace(/^(u\+|0x|uni|u)/i, "");
    const n = /^[0-9a-f]{1,6}$/i.test(hex) ? parseInt(hex, 16) : NaN;
    if (!Number.isFinite(n) || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) return { ok: false, bad: raw };
    if (!values.includes(n)) values.push(n);
  }
  return { ok: true, values };
}

export function withLib(g: GlyphRecord, key: string, value: string | null): GlyphRecord {
  const current = g.lib[key];
  if (value === null) {
    if (!current) return g;
    const { [key]: _removed, ...rest } = g.lib;
    return { ...g, lib: rest as PlistDict };
  }
  if (current?.t === "string" && current.v === value) return g;
  return { ...g, lib: { ...g.lib, [key]: { t: "string", v: value } } };
}

export function withNote(g: GlyphRecord, note: string): GlyphRecord {
  const next = note.trim() === "" ? undefined : note;
  if (next === g.note) return g;
  const { note: _old, ...rest } = g;
  return next === undefined ? (rest as GlyphRecord) : { ...rest, note: next };
}
