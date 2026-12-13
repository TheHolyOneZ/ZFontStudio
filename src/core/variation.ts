export type Location = Readonly<Record<string, number>>;
export type Triple = readonly [number, number, number];
export type Support = Readonly<Record<string, Triple>>;

export function piecewiseMap(v: number, map: readonly (readonly [number, number])[]): number {
  if (map.length === 0) return v;
  const [firstIn, firstOut] = map[0];
  const [lastIn, lastOut] = map[map.length - 1];
  if (v <= firstIn) return v + firstOut - firstIn;
  if (v >= lastIn) return v + lastOut - lastIn;
  for (let i = 1; i < map.length; i++) {
    const [aIn, aOut] = map[i - 1];
    const [bIn, bOut] = map[i];
    if (v <= bIn) return aOut + ((bOut - aOut) * (v - aIn)) / (bIn - aIn);
  }
  return v;
}

export function normalizeValue(v: number, [lower, def, upper]: Triple): number {
  const c = Math.max(Math.min(v, upper), lower);
  if (c === def || lower === upper) return 0;
  if ((c < def && lower !== def) || (c > def && upper === def)) return (c - def) / (def - lower);
  return (c - def) / (upper - def);
}

export function normalizeLocation(loc: Location, axes: Readonly<Record<string, Triple>>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [axis, triple] of Object.entries(axes)) out[axis] = normalizeValue(loc[axis] ?? triple[1], triple);
  return out;
}

export function supportScalar(loc: Location, support: Support): number {
  let scalar = 1;
  for (const [axis, [lower, peak, upper]] of Object.entries(support)) {
    if (peak === 0) continue;
    if (lower > peak || peak > upper) continue;
    if (lower < 0 && upper > 0) continue;
    const v = loc[axis] ?? 0;
    if (v === peak) continue;
    if (v <= lower || upper <= v) return 0;
    scalar *= v < peak ? (v - lower) / (peak - lower) : (v - upper) / (peak - upper);
  }
  return scalar;
}

function compareTuples(a: readonly (number | string)[], b: readonly (number | string)[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] === b[i]) continue;
    return a[i] < b[i] ? -1 : 1;
  }
  return a.length - b.length;
}

export class VariationModelError extends Error {}

export class VariationModel {
  readonly locations: readonly Location[];
  readonly supports: readonly Support[];
  readonly deltaWeights: readonly ReadonlyMap<number, number>[];
  readonly reverseMapping: readonly number[];

  constructor(input: readonly Location[], axisOrder: readonly string[] = []) {
    const locations = input.map((loc) => Object.fromEntries(Object.entries(loc).filter(([, v]) => v !== 0)) as Location);
    const keyOf = (l: Location) => JSON.stringify(Object.entries(l).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    if (new Set(locations.map(keyOf)).size !== locations.length) throw new VariationModelError("Locations must be unique.");
    if (!locations.some((l) => Object.keys(l).length === 0)) throw new VariationModelError("Base master not found.");
    const axisPoints = new Map<string, Set<number>>();
    for (const loc of locations) {
      const entries = Object.entries(loc);
      if (entries.length !== 1) continue;
      const [axis, value] = entries[0];
      const set = axisPoints.get(axis) ?? new Set([0]);
      set.add(value);
      axisPoints.set(axis, set);
    }
    const sign = (v: number) => (v < 0 ? -1 : v > 0 ? 1 : 0);
    const key = (loc: Location) => {
      const onPoint = Object.entries(loc).filter(([axis, value]) => axisPoints.get(axis)?.has(value)).length;
      const ordered = [...axisOrder.filter((a) => a in loc), ...Object.keys(loc).sort().filter((a) => !axisOrder.includes(a))];
      return [
        [Object.keys(loc).length],
        [-onPoint],
        ordered.map((a) => (axisOrder.includes(a) ? axisOrder.indexOf(a) : 0x10000)),
        ordered,
        ordered.map((a) => sign(loc[a])),
        ordered.map((a) => Math.abs(loc[a])),
      ] as (number | string)[][];
    };
    const keyed = locations.map((l, i) => ({ l, i, k: key(l) }));
    keyed.sort((a, b) => {
      for (let p = 0; p < a.k.length; p++) {
        const c = compareTuples(a.k[p], b.k[p]);
        if (c !== 0) return c;
      }
      return 0;
    });
    this.locations = keyed.map((x) => x.l);
    this.reverseMapping = keyed.map((x) => x.i);
    this.supports = this.computeSupports();
    this.deltaWeights = this.locations.map((loc, i) => {
      const weights = new Map<number, number>();
      this.supports.slice(0, i).forEach((support, j) => {
        const s = supportScalar(loc, support);
        if (s) weights.set(j, s);
      });
      return weights;
    });
  }

  private computeSupports(): Support[] {
    const regions = this.locations.map((loc) => {
      const region: Record<string, Triple> = {};
      for (const [axis, v] of Object.entries(loc)) region[axis] = v > 0 ? [0, v, 1] : [-1, v, 0];
      return region;
    });
    regions.forEach((region, i) => {
      const axes = Object.keys(region).sort().join("\u0000");
      for (const prev of regions.slice(0, i)) {
        if (Object.keys(prev).sort().join("\u0000") !== axes) continue;
        const relevant = Object.entries(region).every(([axis, [lower, peak, upper]]) => prev[axis][1] === peak || (lower < prev[axis][1] && prev[axis][1] < upper));
        if (!relevant) continue;
        let best: Record<string, Triple> = {};
        let bestRatio = -1;
        for (const axis of Object.keys(prev)) {
          const val = prev[axis][1];
          const [lower, locV, upper] = region[axis];
          let newLower = lower;
          let newUpper = upper;
          let ratio: number;
          if (val < locV) {
            newLower = val;
            ratio = (val - locV) / (lower - locV);
          } else if (locV < val) {
            newUpper = val;
            ratio = (val - locV) / (upper - locV);
          } else continue;
          if (ratio > bestRatio) {
            best = {};
            bestRatio = ratio;
          }
          if (ratio === bestRatio) best[axis] = [newLower, locV, newUpper];
        }
        Object.assign(region, best);
      }
    });
    return regions;
  }

  getDeltas(masterValues: readonly number[]): number[] {
    const out: number[] = [];
    this.deltaWeights.forEach((weights, i) => {
      let delta = masterValues[this.reverseMapping[i]];
      for (const [j, w] of weights) delta -= w === 1 ? out[j] : out[j] * w;
      out.push(delta);
    });
    return out;
  }

  getScalars(loc: Location): number[] {
    return this.supports.map((s) => supportScalar(loc, s));
  }

  masterWeights(loc: Location): number[] {
    const scalars = this.getScalars(loc);
    const n = this.locations.length;
    const weights = new Array<number>(n).fill(0);
    for (let m = 0; m < n; m++) {
      const unit = new Array<number>(n).fill(0);
      unit[m] = 1;
      const deltas = this.getDeltas(unit);
      let v = 0;
      for (let i = 0; i < n; i++) if (scalars[i]) v += deltas[i] * scalars[i];
      weights[m] = v;
    }
    return weights;
  }

  interpolate(loc: Location, masterValues: readonly number[]): number {
    const deltas = this.getDeltas(masterValues);
    const scalars = this.getScalars(loc);
    let v = 0;
    for (let i = 0; i < deltas.length; i++) if (scalars[i]) v += deltas[i] * scalars[i];
    return v;
  }
}
