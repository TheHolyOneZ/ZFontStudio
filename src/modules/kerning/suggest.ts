import { bandsFor, editTarget, glyphBounds, glyphCommands, inkProfile, kernLookup, kerningTable, pairKey, type Bands, type Box, type GlyphRecord, type InkProfile, type KerningTable } from "../../core/api.ts";
import type { AuditInput } from "./audit.ts";

export const KEY_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.,:;-'\"()?!";
export const MIN_PAIRS = 30;
const SLICES = 6;
const LAMBDA = 0.1;
const SIDE_USE = 3;

export interface Suggestion {
  readonly first: string;
  readonly second: string;
  readonly left: string;
  readonly right: string;
  readonly value: number;
}

export type SuggestResult =
  | { readonly status: "tooFew"; readonly pairs: number; readonly needed: number }
  | { readonly status: "ok"; readonly pairs: number; readonly typicalError: number; readonly suggestions: readonly Suggestion[] };

interface Row {
  readonly left: string;
  readonly right: string;
  readonly x: readonly number[];
  readonly y: number;
  readonly explicit: boolean;
}

interface Geometry {
  readonly bands: Bands;
  readonly xHeight: number;
  readonly capHeight: number;
  profile(name: string): InkProfile;
  bounds(name: string): Box | null;
  width(name: string): number;
}

const isLower = (ch: string) => ch.toLowerCase() === ch && ch.toUpperCase() !== ch;

function geometry(glyphs: readonly GlyphRecord[], upm: number, keys: ReadonlyMap<string, string>): Geometry {
  const byName = new Map(glyphs.map((g) => [g.name, g] as const));
  const lookup = (n: string) => byName.get(n);
  const boxes = new Map<string, Box | null>();
  const bounds = (n: string) => {
    if (!boxes.has(n)) {
      const g = byName.get(n);
      boxes.set(n, g ? glyphBounds(g, lookup) : null);
    }
    return boxes.get(n) ?? null;
  };
  let yMin = 0;
  let yMax = upm * 0.7;
  for (const n of keys.values()) {
    const b = bounds(n);
    if (!b) continue;
    yMin = Math.min(yMin, b.yMin);
    yMax = Math.max(yMax, b.yMax);
  }
  const bands = bandsFor(yMin, yMax, upm / 100);
  const xName = keys.get("x");
  const hName = keys.get("H");
  const xHeight = (xName && bounds(xName)?.yMax) || upm * 0.5;
  const capHeight = (hName && bounds(hName)?.yMax) || upm * 0.7;
  const profiles = new Map<string, InkProfile>();
  return {
    bands,
    xHeight,
    capHeight,
    bounds,
    width: (n) => byName.get(n)?.width ?? 0,
    profile(n) {
      let p = profiles.get(n);
      if (!p) {
        const g = byName.get(n);
        p = inkProfile(g ? glyphCommands(g, lookup) : [], bands);
        profiles.set(n, p);
      }
      return p;
    },
  };
}

function zoneOf(geo: Geometry, name: string): [number, number] | null {
  const b = geo.bounds(name);
  if (!b) return null;
  const { xHeight: xh, capHeight: cap } = geo;
  if (b.yMax < xh * 0.4 || b.yMin > xh * 0.6) return [b.yMin, b.yMax];
  return [0, b.yMax > (xh + cap) / 2 ? cap : xh];
}

function sideWhite(geo: Geometry, name: string, side: "left" | "right", zone: [number, number], depth: number): number {
  const p = geo.profile(name);
  const w = geo.width(name);
  const { yMin, step, count } = geo.bands;
  const k0 = Math.max(0, Math.floor((zone[0] - yMin) / step));
  const k1 = Math.min(count, Math.floor((zone[1] - yMin) / step));
  let sum = 0;
  let n = 0;
  for (let k = k0; k < k1; k++) {
    const v = side === "right" ? p.right[k] : p.left[k];
    sum += Number.isNaN(v) ? depth : Math.min(side === "right" ? w - v : v, depth);
    n++;
  }
  return n ? sum / n : depth;
}

export function pairFeatures(geo: Geometry, left: string, right: string, refLeft: string, refRight: string): number[] | null {
  const a = zoneOf(geo, left);
  const b = zoneOf(geo, right);
  const ra = zoneOf(geo, refLeft);
  const rb = zoneOf(geo, refRight);
  if (!a || !b || !ra || !rb) return null;
  const zone: [number, number] = [Math.max(a[0], b[0]), Math.min(a[1], b[1])];
  const { yMin, step, count } = geo.bands;
  if (zone[1] - zone[0] < step * 2) return null;
  const depth = geo.xHeight * 0.6;
  const pl = geo.profile(left);
  const pr = geo.profile(right);
  const advance = geo.width(left);
  const k0 = Math.max(0, Math.floor((zone[0] - yMin) / step));
  const k1 = Math.min(count, Math.floor((zone[1] - yMin) / step));
  if (k1 <= k0) return null;
  const sums = new Array<number>(SLICES).fill(0);
  const counts = new Array<number>(SLICES).fill(0);
  let closest = Infinity;
  for (let k = k0; k < k1; k++) {
    const s = Math.min(SLICES - 1, Math.floor(((k - k0) / (k1 - k0)) * SLICES));
    const r = pl.right[k];
    const l = pr.left[k];
    sums[s] += (Number.isNaN(r) ? depth : Math.min(advance - r, depth)) + (Number.isNaN(l) ? depth : Math.min(l, depth));
    counts[s]++;
    if (!Number.isNaN(r) && !Number.isNaN(l)) closest = Math.min(closest, advance - r + l);
  }
  const reference = sideWhite(geo, refLeft, "right", ra, depth) + sideWhite(geo, refRight, "left", rb, depth);
  const shift = sideWhite(geo, left, "right", zone, depth) - sideWhite(geo, left, "right", a, depth) + sideWhite(geo, right, "left", zone, depth) - sideWhite(geo, right, "left", b, depth);
  const xh = geo.xHeight;
  const slices = sums.map((v, i) => ((counts[i] ? v / counts[i] : depth * 2) - reference) / xh);
  return [...slices, (Math.min(closest, depth * 2) - reference) / xh, shift / xh, 1];
}

export function fitRidge(rows: readonly { readonly x: readonly number[]; readonly y: number }[], lambda = LAMBDA): number[] {
  const d = rows[0].x.length;
  const a = Array.from({ length: d }, () => new Array<number>(d).fill(0));
  const b = new Array<number>(d).fill(0);
  for (const { x, y } of rows) {
    for (let i = 0; i < d; i++) {
      b[i] += x[i] * y;
      for (let j = 0; j < d; j++) a[i][j] += x[i] * x[j];
    }
  }
  for (let i = 0; i < d - 1; i++) a[i][i] += lambda;
  for (let c = 0; c < d; c++) {
    let p = c;
    for (let r = c + 1; r < d; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]];
    [b[c], b[p]] = [b[p], b[c]];
    if (Math.abs(a[c][c]) < 1e-12) continue;
    for (let r = 0; r < d; r++) {
      if (r === c) continue;
      const f = a[r][c] / a[c][c];
      for (let k = c; k < d; k++) a[r][k] -= f * a[c][k];
      b[r] -= f * b[c];
    }
  }
  return b.map((v, i) => (Math.abs(a[i][i]) < 1e-12 ? 0 : v / a[i][i]));
}

const predict = (w: readonly number[], x: readonly number[]) => x.reduce((s, v, i) => s + v * w[i], 0);

export const suggestFloor = (upm: number) => Math.max(10, Math.round(upm * 0.03));

export function roundKern(value: number, upm: number): number {
  const rounded = Math.round(value / 5) * 5;
  return Math.abs(rounded) < suggestFloor(upm) ? 0 : rounded;
}

function reviewedSides(rows: readonly Row[]): (r: Row) => boolean {
  const rightUse = new Map<string, number>();
  const leftUse = new Map<string, number>();
  for (const r of rows) {
    if (!r.explicit) continue;
    rightUse.set(r.left, (rightUse.get(r.left) ?? 0) + 1);
    leftUse.set(r.right, (leftUse.get(r.right) ?? 0) + 1);
  }
  return (r) => (rightUse.get(r.left) ?? 0) >= SIDE_USE && (leftUse.get(r.right) ?? 0) >= SIDE_USE;
}

function heldOutError(rows: readonly Row[], lefts: readonly string[], xh: number, upm: number): number {
  const fold = new Map(lefts.map((n, i) => [n, i % 2] as const));
  let error = 0;
  let n = 0;
  for (const part of [0, 1]) {
    const train = rows.filter((r) => fold.get(r.left) !== part);
    const test = rows.filter((r) => fold.get(r.left) === part);
    if (train.length === 0 || test.length === 0) continue;
    const w = fitRidge(train);
    for (const r of test) {
      const actual = r.y * xh;
      if (Math.abs(actual) < suggestFloor(upm)) continue;
      error += Math.abs(Math.round(predict(w, r.x) * xh) - actual);
      n++;
    }
  }
  return n ? Math.round(error / n) : 0;
}

function keyGlyphs(glyphs: readonly GlyphRecord[]): Map<string, string> {
  const byUnicode = new Map<number, string>();
  for (const g of glyphs) for (const u of g.unicodes) if (!byUnicode.has(u)) byUnicode.set(u, g.name);
  const out = new Map<string, string>();
  for (const ch of KEY_CHARS) {
    const name = byUnicode.get(ch.codePointAt(0) ?? 0);
    if (name) out.set(ch, name);
  }
  return out;
}

export function suggestKerning(input: AuditInput): SuggestResult {
  const groups = new Map(input.groups.map(([name, members]) => [name, members] as const));
  const table: KerningTable = kerningTable(
    input.pairs.map(([first, second, value]) => ({ first, second, value })),
    groups,
  );
  const keys = keyGlyphs(input.glyphs);
  const geo = geometry(input.glyphs, input.upm, keys);
  const refFor = (ch: string) => keys.get(isLower(ch) ? "n" : "H") ?? keys.get("H") ?? keys.get("n");
  const entries = [...keys.entries()];
  const rows: Row[] = [];
  for (const [lc, left] of entries) {
    for (const [rc, right] of entries) {
      const refLeft = refFor(lc);
      const refRight = refFor(rc);
      if (!refLeft || !refRight) continue;
      const x = pairFeatures(geo, left, right, refLeft, refRight);
      if (!x) continue;
      const hit = kernLookup(table, left, right);
      rows.push({ left, right, x, y: (hit?.value ?? 0) / geo.xHeight, explicit: !!hit });
    }
  }
  const explicit = rows.filter((r) => r.explicit).length;
  if (explicit < MIN_PAIRS) return { status: "tooFew", pairs: explicit, needed: MIN_PAIRS };
  const reviewed = reviewedSides(rows);
  const training = rows.filter((r) => r.explicit || reviewed(r));
  const w = fitRidge(training);
  const typicalError = heldOutError(
    training,
    entries.map(([, n]) => n),
    geo.xHeight,
    input.upm,
  );
  const merged = new Map<string, { first: string; second: string; left: string; right: string; sum: number; n: number }>();
  for (const r of rows) {
    if (r.explicit || reviewed(r)) continue;
    const value = predict(w, r.x) * geo.xHeight;
    const target = editTarget(table, r.left, r.right);
    const id = pairKey(target.first, target.second);
    const m = merged.get(id) ?? { ...target, left: r.left, right: r.right, sum: 0, n: 0 };
    m.sum += value;
    m.n++;
    merged.set(id, m);
  }
  const suggestions: Suggestion[] = [];
  for (const m of merged.values()) {
    const value = roundKern(m.sum / m.n, input.upm);
    if (value !== 0) suggestions.push({ first: m.first, second: m.second, left: m.left, right: m.right, value });
  }
  suggestions.sort((a, b) => Math.abs(b.value) - Math.abs(a.value) || a.left.localeCompare(b.left) || a.right.localeCompare(b.right));
  return { status: "ok", pairs: explicit, typicalError, suggestions };
}
