export type MapParse = { readonly ok: true; readonly map: readonly (readonly [number, number])[] } | { readonly ok: false; readonly reason: "number" | "order" };

export function formatMap(map: readonly (readonly [number, number])[]): string {
  return map.map(([u, d]) => `${round(u)}=${round(d)}`).join(", ");
}

const round = (v: number) => String(Math.round(v * 1000) / 1000);

export function parseMap(text: string): MapParse {
  const pairs: [number, number][] = [];
  for (const raw of text.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean)) {
    const m = /^(-?\d+(?:[.,]\d+)?)\s*[=:>]\s*(-?\d+(?:[.,]\d+)?)$/.exec(raw);
    if (!m) return { ok: false, reason: "number" };
    pairs.push([Number(m[1].replace(",", ".")), Number(m[2].replace(",", "."))]);
  }
  pairs.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < pairs.length; i++) {
    if (pairs[i][0] === pairs[i - 1][0] || pairs[i][1] < pairs[i - 1][1]) return { ok: false, reason: "order" };
  }
  return { ok: true, map: pairs };
}

export function rangeProblem(minimum: number, def: number, maximum: number): boolean {
  return !(minimum <= def && def <= maximum);
}

export function nextInstanceName(taken: readonly string[], base: string): string {
  if (!taken.includes(base)) return base;
  for (let n = 2; ; n++) if (!taken.includes(`${base} ${n}`)) return `${base} ${n}`;
}

export type MapPair = readonly [number, number];

interface CurveAxis {
  readonly minimum: number;
  readonly default: number;
  readonly maximum: number;
  readonly map: readonly MapPair[];
}

const whole = (v: number) => Math.round(v);

export function curvePoints(axis: CurveAxis): MapPair[] {
  if (axis.map.length === 0) {
    const users = [...new Set([axis.minimum, axis.default, axis.maximum])].sort((a, b) => a - b);
    return users.map((u) => [u, u]);
  }
  return [...axis.map].sort((a, b) => a[0] - b[0]);
}

export function movePointTo(pairs: readonly MapPair[], index: number, user: number, design: number): MapPair[] {
  const before = pairs[index - 1];
  const after = pairs[index + 1];
  const edge = !before || !after;
  const u = edge ? pairs[index][0] : Math.min(after[0] - 1, Math.max(before[0] + 1, whole(user)));
  const d = Math.min(after ? after[1] : Infinity, Math.max(before ? before[1] : -Infinity, whole(design)));
  return pairs.map((p, i) => (i === index ? [u, d] : p));
}

export function withPointAt(pairs: readonly MapPair[], user: number): MapPair[] {
  const u = whole(user);
  const i = pairs.findIndex((p) => p[0] > u);
  if (i <= 0 || pairs.some((p) => p[0] === u)) return [...pairs];
  const [a, b] = [pairs[i - 1], pairs[i]];
  const d = whole(a[1] + ((u - a[0]) / (b[0] - a[0])) * (b[1] - a[1]));
  return [...pairs.slice(0, i), [u, d], ...pairs.slice(i)];
}

export function withoutPoint(pairs: readonly MapPair[], index: number): MapPair[] {
  if (index <= 0 || index >= pairs.length - 1) return [...pairs];
  return pairs.filter((_, i) => i !== index);
}
