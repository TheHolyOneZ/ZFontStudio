import type { RuleRecord } from "./document/model.ts";
import type { Location } from "./variation.ts";

export function ruleMatches(rule: RuleRecord, location: Location): boolean {
  return rule.conditionSets.some((set) =>
    set.every((c) => {
      const v = location[c.name];
      if (v === undefined) return false;
      return (c.minimum === undefined || v >= c.minimum) && (c.maximum === undefined || v <= c.maximum);
    }),
  );
}

export function ruleSwaps(rules: readonly RuleRecord[] | undefined, location: Location, exists: (name: string) => boolean): ReadonlyMap<string, string> {
  const map = new Map<string, string>();
  const current = (name: string) => map.get(name) ?? name;
  for (const rule of rules ?? []) {
    if (!ruleMatches(rule, location)) continue;
    for (const [a, b] of rule.substitutions) {
      if (!exists(a) || !exists(b)) continue;
      const fromA = current(a);
      const fromB = current(b);
      map.set(a, fromB);
      map.set(b, fromA);
    }
  }
  for (const [k, v] of [...map]) if (k === v) map.delete(k);
  return map;
}
