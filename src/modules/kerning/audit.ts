import { bandsFor, glyphBounds, glyphCommands, inkProfile, KERN1, KERN2, kernLookup, kerningTable, pairGap, pairKey, type GlyphRecord, type InkProfile } from "../../core/api.ts";

export type AuditKind = "collision" | "conflict" | "missing" | "redundant" | "tiny";
export const AUDIT_KINDS: readonly AuditKind[] = ["collision", "conflict", "missing", "redundant", "tiny"];
export const REMOVABLE: ReadonlySet<AuditKind> = new Set(["missing", "redundant", "tiny"]);

export interface AuditFinding {
  readonly kind: AuditKind;
  readonly first: string;
  readonly second: string;
  readonly value: number;
  readonly fallback?: number;
  readonly gap?: number;
  readonly left?: string;
  readonly right?: string;
  readonly count?: number;
  readonly groups?: readonly string[];
}

export interface AuditInput {
  readonly upm: number;
  readonly pairs: readonly (readonly [string, string, number])[];
  readonly groups: readonly (readonly [string, readonly string[]])[];
  readonly glyphs: readonly GlyphRecord[];
}

export interface AuditResult {
  readonly findings: readonly AuditFinding[];
  readonly pairs: number;
  readonly glyphPairs: number;
}

export const tinyThreshold = (upm: number) => Math.max(2, Math.round(upm * 0.005));

const COLLISION_SLACK = 1;

function conflicts(groups: ReadonlyMap<string, readonly string[]>, names: ReadonlySet<string>): AuditFinding[] {
  const out: AuditFinding[] = [];
  for (const prefix of [KERN1, KERN2]) {
    const seen = new Map<string, string[]>();
    for (const [name, members] of groups) {
      if (!name.startsWith(prefix)) continue;
      for (const m of new Set(members)) {
        if (!names.has(m)) continue;
        const list = seen.get(m) ?? [];
        list.push(name);
        seen.set(m, list);
      }
    }
    for (const [glyph, list] of seen) {
      if (list.length > 1) out.push({ kind: "conflict", first: prefix === KERN1 ? glyph : "", second: prefix === KERN2 ? glyph : "", value: 0, groups: list });
    }
  }
  return out;
}

export function auditKerning(input: AuditInput): AuditResult {
  const groups = new Map(input.groups.map(([name, members]) => [name, members] as const));
  const byName = new Map(input.glyphs.map((g) => [g.name, g] as const));
  const names = new Set(byName.keys());
  const table = kerningTable(
    input.pairs.map(([first, second, value]) => ({ first, second, value })),
    groups,
  );
  const threshold = tinyThreshold(input.upm);
  const lookup = (name: string) => byName.get(name);

  let yMin = Infinity;
  let yMax = -Infinity;
  for (const g of input.glyphs) {
    const box = glyphBounds(g, lookup);
    if (!box) continue;
    if (box.yMin < yMin) yMin = box.yMin;
    if (box.yMax > yMax) yMax = box.yMax;
  }
  const bands = yMin < yMax ? bandsFor(yMin, yMax, input.upm / 200) : bandsFor(0, input.upm, input.upm / 200);
  const profiles = new Map<string, InkProfile>();
  const profile = (name: string): InkProfile => {
    let p = profiles.get(name);
    if (!p) {
      const g = byName.get(name);
      p = inkProfile(g ? glyphCommands(g, lookup) : [], bands);
      profiles.set(name, p);
    }
    return p;
  };

  const members = (name: string, prefix: string): readonly string[] | null => {
    if (name.startsWith(KERN1) || name.startsWith(KERN2)) {
      if (!name.startsWith(prefix)) return null;
      const list = (groups.get(name) ?? []).filter((m) => names.has(m));
      return list.length > 0 ? [...new Set(list)] : null;
    }
    return names.has(name) ? [name] : null;
  };

  const findings: AuditFinding[] = [...conflicts(groups, names)];
  let glyphPairs = 0;

  for (const [first, second, value] of input.pairs) {
    const lefts = members(first, KERN1);
    const rights = members(second, KERN2);
    if (!lefts || !rights) {
      findings.push({ kind: "missing", first, second, value });
      continue;
    }
    const fallbacks = new Set<number>();
    let applies = false;
    let count = 0;
    let worst: { gap: number; left: string; right: string } | null = null;
    for (const l of lefts) {
      for (const r of rights) {
        const hit = kernLookup(table, l, r);
        if (!hit || hit.first !== first || hit.second !== second) continue;
        applies = true;
        glyphPairs++;
        const g1 = table.firstGroup.get(l);
        const g2 = table.secondGroup.get(r);
        const order: [string | undefined, string | undefined][] = [
          [l, r],
          [l, g2],
          [g1, r],
          [g1, g2],
        ];
        let fallback = 0;
        for (const [a, b] of order) {
          if (!a || !b || (a === first && b === second)) continue;
          const v = table.pairs.get(pairKey(a, b));
          if (v !== undefined) {
            fallback = v;
            break;
          }
        }
        fallbacks.add(fallback);
        if (value < 0) {
          const advance = byName.get(l)?.width ?? 0;
          const gap = pairGap(profile(l), advance, profile(r), value);
          if (gap !== null && gap < -COLLISION_SLACK) {
            const loose = pairGap(profile(l), advance, profile(r), 0);
            if (loose !== null && loose >= -COLLISION_SLACK) {
              count++;
              if (!worst || gap < worst.gap) worst = { gap, left: l, right: r };
            }
          }
        }
      }
    }
    if (!applies) {
      findings.push({ kind: "redundant", first, second, value });
      continue;
    }
    if (worst) findings.push({ kind: "collision", first, second, value, gap: Math.round(worst.gap), left: worst.left, right: worst.right, count });
    let worstFallback = 0;
    let delta = -1;
    for (const f of fallbacks) {
      const d = Math.abs(value - f);
      if (d > delta) {
        delta = d;
        worstFallback = f;
      }
    }
    if (delta === 0) findings.push({ kind: "redundant", first, second, value, fallback: worstFallback });
    else if (delta < threshold) findings.push({ kind: "tiny", first, second, value, fallback: worstFallback });
  }

  const rank = (f: AuditFinding) => AUDIT_KINDS.indexOf(f.kind);
  findings.sort((a, b) => rank(a) - rank(b) || (a.gap ?? 0) - (b.gap ?? 0) || a.first.localeCompare(b.first) || a.second.localeCompare(b.second));
  return { findings, pairs: input.pairs.length, glyphPairs };
}
