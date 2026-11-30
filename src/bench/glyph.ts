export interface Glyph {
  xs: Float64Array;
  ys: Float64Array;
  types: Uint8Array;
  starts: Uint32Array;
  count: number;
  contourOf: Uint32Array;
  label: string;
}

export const ON = 0;
export const SMOOTH = 1;
export const OFF = 2;

function lcg(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function synthetic(points: number, seed = 7): Glyph {
  const rnd = lcg(seed);
  const segsPerContour = 40;
  const perContour = segsPerContour * 3;
  const contours = Math.max(1, Math.round(points / perContour));
  const xs: number[] = [];
  const ys: number[] = [];
  const types: number[] = [];
  const starts: number[] = [];
  const cols = Math.ceil(Math.sqrt(contours));
  const cell = 1000 / cols;
  for (let c = 0; c < contours; c++) {
    starts.push(xs.length);
    const cx = (c % cols + 0.5) * cell + (rnd() - 0.5) * cell * 0.5;
    const cy = (Math.floor(c / cols) + 0.5) * cell + (rnd() - 0.5) * cell * 0.5 - 200;
    const r = cell * (0.35 + rnd() * 0.5);
    const dir = c % 3 === 0 ? -1 : 1;
    for (let s = 0; s < segsPerContour; s++) {
      const a0 = (dir * s * Math.PI * 2) / segsPerContour;
      const a1 = (dir * (s + 1) * Math.PI * 2) / segsPerContour;
      const wob = (k: number) => r * (0.85 + 0.3 * Math.sin(k * 5 + c));
      const r1 = wob(a0 + 0.33 * (a1 - a0));
      const r2 = wob(a0 + 0.66 * (a1 - a0));
      xs.push(cx + r1 * Math.cos(a0 + (a1 - a0) / 3), cx + r2 * Math.cos(a0 + (2 * (a1 - a0)) / 3), cx + wob(a1) * Math.cos(a1));
      ys.push(cy + r1 * Math.sin(a0 + (a1 - a0) / 3), cy + r2 * Math.sin(a0 + (2 * (a1 - a0)) / 3), cy + wob(a1) * Math.sin(a1));
      types.push(OFF, OFF, SMOOTH);
    }
  }
  return pack(xs, ys, types, starts, `synthetic ${xs.length} pts`);
}

export function fromGlif(xml: string, label: string): Glyph {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("not a .glif file");
  const xs: number[] = [];
  const ys: number[] = [];
  const types: number[] = [];
  const starts: number[] = [];
  for (const contour of doc.querySelectorAll("outline > contour")) {
    const points = [...contour.querySelectorAll("point")];
    if (points.length < 2) continue;
    const n = points.length;
    let first = 0;
    while (first < n && !points[first].getAttribute("type")) first++;
    if (first === n) first = 0;
    starts.push(xs.length);
    for (let i = 1; i <= n; i++) {
      const p = points[(first + i) % n];
      xs.push(Number(p.getAttribute("x")));
      ys.push(Number(p.getAttribute("y")) - 200);
      const type = p.getAttribute("type");
      types.push(!type || type === "offcurve" ? OFF : p.getAttribute("smooth") === "yes" ? SMOOTH : ON);
    }
  }
  if (!xs.length) throw new Error("the glyph has no contours");
  return pack(xs, ys, types, starts, `${label} ${xs.length} pts`);
}

function pack(xs: number[], ys: number[], types: number[], starts: number[], label: string): Glyph {
  const count = xs.length;
  const contourOf = new Uint32Array(count);
  for (let c = 0; c < starts.length; c++) {
    const end = c + 1 < starts.length ? starts[c + 1] : count;
    for (let i = starts[c]; i < end; i++) contourOf[i] = c;
  }
  return {
    xs: Float64Array.from(xs),
    ys: Float64Array.from(ys),
    types: Uint8Array.from(types),
    starts: Uint32Array.from(starts),
    count,
    contourOf,
    label,
  };
}

export function contourEnd(g: Glyph, c: number): number {
  return c + 1 < g.starts.length ? g.starts[c + 1] : g.count;
}
