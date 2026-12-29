import { styleAt, type AxisRecord } from "../../core/api.ts";

export function readValue(text: string): number | null {
  const cleaned = text.trim().replace(",", ".").replace("−", "-");
  if (cleaned === "") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

const PLAIN = new Set(["", "Regular", "Text"]);

export function suggestName(axes: readonly Pick<AxisRecord, "tag" | "name">[], at: Readonly<Record<string, number>>): string {
  const parts = axes.map((a) => styleAt(a.tag, at[a.name])).filter((s) => !PLAIN.has(s));
  return parts.length > 0 ? [...new Set(parts)].join(" ") : "Regular";
}

export function placeOn(value: number, values: readonly number[]): number {
  const low = Math.min(...values);
  const high = Math.max(...values);
  return high === low ? 0.5 : (value - low) / (high - low);
}
