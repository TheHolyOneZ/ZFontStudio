import { editTarget, kernLookup, pairKey, type KerningTable } from "../../core/api.ts";

export interface KernChange {
  readonly first: string;
  readonly second: string;
  readonly value: number | null;
}

export function kernChange(table: KerningTable, left: string, right: string, delta: number, exception: boolean): KernChange {
  const target = editTarget(table, left, right, exception);
  const own = table.pairs.get(pairKey(target.first, target.second));
  const start = own ?? kernLookup(table, left, right)?.value ?? 0;
  const value = start + delta;
  if (value !== 0) return { ...target, value };
  const without = new Map(table.pairs);
  without.delete(pairKey(target.first, target.second));
  const fallback = kernLookup({ ...table, pairs: without }, left, right)?.value ?? 0;
  return { ...target, value: fallback === 0 ? null : 0 };
}

export function defaultText(hasLowercase: boolean): string {
  return hasLowercase ? "HOHOHAMBURGEFONSTIV\nhohohamburgefonstiv" : "HOHOHAMBURGEFONSTIV";
}

export function stepOf(e: { shiftKey: boolean }): number {
  return e.shiftKey ? 10 : 1;
}
