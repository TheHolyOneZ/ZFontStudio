import { reverseContour } from "./components.ts";
import type { Contour, Point } from "./document/model.ts";
import { contourPolygon, signedArea } from "./quality.ts";

type Matrix = readonly [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

interface Element {
  readonly name: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly children: Element[];
}

export interface StrokeSeg {
  readonly kind: "L" | "Q" | "C";
  readonly points: readonly (readonly [number, number])[];
}

export interface StrokedPath {
  readonly start: readonly [number, number];
  readonly segs: readonly StrokeSeg[];
  readonly closed: boolean;
  readonly width: number;
  readonly cap: "butt" | "round" | "square";
  readonly join: "miter" | "round" | "bevel";
  readonly miter: number;
}

export interface SvgImport {
  readonly contours: Contour[];
  readonly width: number;
  readonly strokes: number;
  readonly skipped: number;
  readonly strokePaths: StrokedPath[];
}

export interface SvgTarget {
  readonly bottom: number;
  readonly top: number;
}

export class SvgError extends Error {}

function multiply(a: Matrix, b: Matrix): Matrix {
  return [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
}

const apply = (m: Matrix, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

function decode(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_m, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

export function parseXml(text: string): Element {
  const root: Element = { name: "#root", attrs: {}, children: [] };
  const stack: Element[] = [root];
  let i = 0;
  while (i < text.length) {
    const lt = text.indexOf("<", i);
    if (lt < 0) break;
    if (text.startsWith("<!--", lt)) {
      const end = text.indexOf("-->", lt + 4);
      i = end < 0 ? text.length : end + 3;
      continue;
    }
    if (text.startsWith("<![CDATA[", lt)) {
      const end = text.indexOf("]]>", lt);
      i = end < 0 ? text.length : end + 3;
      continue;
    }
    if (text[lt + 1] === "?" || text[lt + 1] === "!") {
      const end = text.indexOf(">", lt);
      i = end < 0 ? text.length : end + 1;
      continue;
    }
    if (text[lt + 1] === "/") {
      const end = text.indexOf(">", lt);
      const name = text.slice(lt + 2, end).trim();
      while (stack.length > 1 && stack[stack.length - 1].name !== name) stack.pop();
      if (stack.length > 1) stack.pop();
      i = end < 0 ? text.length : end + 1;
      continue;
    }
    let j = lt + 1;
    while (j < text.length && !/[\s/>]/.test(text[j])) j++;
    const name = text.slice(lt + 1, j);
    const attrs: Record<string, string> = {};
    for (;;) {
      while (j < text.length && /\s/.test(text[j])) j++;
      if (j >= text.length || text[j] === ">" || text[j] === "/") break;
      let k = j;
      while (k < text.length && !/[\s=/>]/.test(text[k])) k++;
      const key = text.slice(j, k);
      j = k;
      while (j < text.length && /\s/.test(text[j])) j++;
      if (text[j] !== "=") {
        attrs[key] = "";
        continue;
      }
      j++;
      while (j < text.length && /\s/.test(text[j])) j++;
      const quote = text[j];
      if (quote === '"' || quote === "'") {
        const end = text.indexOf(quote, j + 1);
        attrs[key] = decode(text.slice(j + 1, end < 0 ? text.length : end));
        j = end < 0 ? text.length : end + 1;
      } else {
        let end = j;
        while (end < text.length && !/[\s>]/.test(text[end])) end++;
        attrs[key] = decode(text.slice(j, end));
        j = end;
      }
    }
    const selfClosing = text[j] === "/";
    const close = text.indexOf(">", j);
    const element: Element = { name: name.includes(":") ? name.slice(name.indexOf(":") + 1) : name, attrs, children: [] };
    stack[stack.length - 1].children.push(element);
    if (!selfClosing) stack.push(element);
    i = close < 0 ? text.length : close + 1;
  }
  return root;
}

function numbers(text: string): number[] {
  return (text.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
}

export function parseTransform(text: string | undefined): Matrix {
  let m = IDENTITY;
  if (!text) return m;
  for (const [, fn, args] of text.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const n = numbers(args);
    let t: Matrix = IDENTITY;
    const rad = (d: number) => (d * Math.PI) / 180;
    switch (fn) {
      case "matrix":
        if (n.length === 6) t = [n[0], n[1], n[2], n[3], n[4], n[5]];
        break;
      case "translate":
        t = [1, 0, 0, 1, n[0] ?? 0, n[1] ?? 0];
        break;
      case "scale":
        t = [n[0] ?? 1, 0, 0, n[1] ?? n[0] ?? 1, 0, 0];
        break;
      case "rotate": {
        const a = rad(n[0] ?? 0);
        const r: Matrix = [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0];
        t = n.length >= 3 ? multiply(multiply([1, 0, 0, 1, n[1], n[2]], r), [1, 0, 0, 1, -n[1], -n[2]]) : r;
        break;
      }
      case "skewX":
        t = [1, 0, Math.tan(rad(n[0] ?? 0)), 1, 0, 0];
        break;
      case "skewY":
        t = [1, Math.tan(rad(n[0] ?? 0)), 0, 1, 0, 0];
        break;
    }
    m = multiply(m, t);
  }
  return m;
}

type Seg = { kind: "L"; x: number; y: number } | { kind: "Q"; x1: number; y1: number; x: number; y: number } | { kind: "C"; x1: number; y1: number; x2: number; y2: number; x: number; y: number };

interface SubPath {
  readonly start: [number, number];
  readonly segs: Seg[];
  closed: boolean;
}

function arcToCubics(x0: number, y0: number, rx: number, ry: number, angle: number, large: boolean, sweep: boolean, x: number, y: number): Seg[] {
  if (rx === 0 || ry === 0) return [{ kind: "L", x, y }];
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  const phi = (angle * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (x0 - x) / 2;
  const dy = (y0 - y) / 2;
  const x1p = cos * dx + sin * dy;
  const y1p = -sin * dx + cos * dy;
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const coef = (large !== sweep ? 1 : -1) * Math.sqrt(Math.max(0, num / den));
  const cxp = (coef * rx * y1p) / ry;
  const cyp = (-coef * ry * x1p) / rx;
  const cx = cos * cxp - sin * cyp + (x0 + x) / 2;
  const cy = sin * cxp + cos * cyp + (y0 + y) / 2;
  const angleOf = (ux: number, uy: number, vx: number, vy: number) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    return a;
  };
  const theta = angleOf(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let delta = angleOf((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  if (sweep && delta < 0) delta += 2 * Math.PI;
  const parts = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2) - 1e-9));
  const step = delta / parts;
  const k = (4 / 3) * Math.tan(step / 4);
  const out: Seg[] = [];
  let a1 = theta;
  const point = (t: number): [number, number] => [cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos];
  const deriv = (t: number): [number, number] => [-rx * Math.sin(t) * cos - ry * Math.cos(t) * sin, -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos];
  for (let i = 0; i < parts; i++) {
    const a2 = a1 + step;
    const [px1, py1] = point(a1);
    const [px2, py2] = i === parts - 1 ? [x, y] : point(a2);
    const [d1x, d1y] = deriv(a1);
    const [d2x, d2y] = deriv(a2);
    out.push({ kind: "C", x1: px1 + k * d1x, y1: py1 + k * d1y, x2: px2 - k * d2x, y2: py2 - k * d2y, x: px2, y: py2 });
    a1 = a2;
  }
  return out;
}

export function parsePathData(d: string): SubPath[] {
  const tokens = d.match(/[a-df-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [];
  const out: SubPath[] = [];
  let current: SubPath | null = null;
  let x = 0;
  let y = 0;
  let lastCtrl: [number, number] | null = null;
  let lastQuad: [number, number] | null = null;
  let cmd = "";
  let i = 0;
  const num = () => Number(tokens[i++]);
  const hasNumber = () => i < tokens.length && !/^[a-z]$/i.test(tokens[i]);
  const ensure = () => {
    if (!current) {
      current = { start: [x, y], segs: [], closed: false };
      out.push(current);
    }
    return current;
  };
  while (i < tokens.length) {
    if (/^[a-z]$/i.test(tokens[i])) cmd = tokens[i++];
    else if (!cmd) {
      i++;
      continue;
    }
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? x : 0;
    const oy = rel ? y : 0;
    const C = cmd.toUpperCase();
    if (C === "Z") {
      if (current) {
        current.closed = true;
        [x, y] = current.start;
      }
      current = null;
      lastCtrl = lastQuad = null;
      cmd = "";
      continue;
    }
    if (!hasNumber()) {
      cmd = "";
      continue;
    }
    switch (C) {
      case "M": {
        x = ox + num();
        y = oy + num();
        current = { start: [x, y], segs: [], closed: false };
        out.push(current);
        cmd = rel ? "l" : "L";
        lastCtrl = lastQuad = null;
        break;
      }
      case "L":
        x = ox + num();
        y = oy + num();
        ensure().segs.push({ kind: "L", x, y });
        lastCtrl = lastQuad = null;
        break;
      case "H":
        x = ox + num();
        ensure().segs.push({ kind: "L", x, y });
        lastCtrl = lastQuad = null;
        break;
      case "V":
        y = oy + num();
        ensure().segs.push({ kind: "L", x, y });
        lastCtrl = lastQuad = null;
        break;
      case "C": {
        const x1 = ox + num();
        const y1 = oy + num();
        const x2 = ox + num();
        const y2 = oy + num();
        x = ox + num();
        y = oy + num();
        ensure().segs.push({ kind: "C", x1, y1, x2, y2, x, y });
        lastCtrl = [x2, y2];
        lastQuad = null;
        break;
      }
      case "S": {
        const [x1, y1]: [number, number] = lastCtrl ? [2 * x - lastCtrl[0], 2 * y - lastCtrl[1]] : [x, y];
        const x2 = ox + num();
        const y2 = oy + num();
        x = ox + num();
        y = oy + num();
        ensure().segs.push({ kind: "C", x1, y1, x2, y2, x, y });
        lastCtrl = [x2, y2];
        lastQuad = null;
        break;
      }
      case "Q": {
        const x1 = ox + num();
        const y1 = oy + num();
        x = ox + num();
        y = oy + num();
        ensure().segs.push({ kind: "Q", x1, y1, x, y });
        lastQuad = [x1, y1];
        lastCtrl = null;
        break;
      }
      case "T": {
        const reflect: [number, number] | null = lastQuad;
        const x1: number = reflect ? 2 * x - reflect[0] : x;
        const y1: number = reflect ? 2 * y - reflect[1] : y;
        x = ox + num();
        y = oy + num();
        ensure().segs.push({ kind: "Q", x1, y1, x, y });
        lastQuad = [x1, y1];
        lastCtrl = null;
        break;
      }
      case "A": {
        const rx = num();
        const ry = num();
        const angle = num();
        const large = num() !== 0;
        const sweep = num() !== 0;
        const nx = ox + num();
        const ny = oy + num();
        ensure().segs.push(...arcToCubics(x, y, rx, ry, angle, large, sweep, nx, ny));
        x = nx;
        y = ny;
        lastCtrl = lastQuad = null;
        break;
      }
      default:
        i++;
    }
  }
  return out.filter((p) => p.segs.length > 0);
}

function attrNumber(el: Element, key: string, fallback = 0): number {
  const v = parseFloat(el.attrs[key] ?? "");
  return Number.isFinite(v) ? v : fallback;
}

function shapePaths(el: Element): SubPath[] {
  switch (el.name) {
    case "path":
      return parsePathData(el.attrs.d ?? "");
    case "rect": {
      const x = attrNumber(el, "x");
      const y = attrNumber(el, "y");
      const w = attrNumber(el, "width");
      const h = attrNumber(el, "height");
      if (w <= 0 || h <= 0) return [];
      let rx = Math.min(attrNumber(el, "rx", attrNumber(el, "ry")), w / 2);
      let ry = Math.min(attrNumber(el, "ry", rx), h / 2);
      if (rx <= 0 || ry <= 0) rx = ry = 0;
      if (rx === 0) return parsePathData(`M${x} ${y}H${x + w}V${y + h}H${x}Z`);
      return parsePathData(`M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`);
    }
    case "circle":
    case "ellipse": {
      const cx = attrNumber(el, "cx");
      const cy = attrNumber(el, "cy");
      const rx = el.name === "circle" ? attrNumber(el, "r") : attrNumber(el, "rx");
      const ry = el.name === "circle" ? rx : attrNumber(el, "ry");
      if (rx <= 0 || ry <= 0) return [];
      return parsePathData(`M${cx + rx} ${cy}A${rx} ${ry} 0 0 1 ${cx} ${cy + ry}A${rx} ${ry} 0 0 1 ${cx - rx} ${cy}A${rx} ${ry} 0 0 1 ${cx} ${cy - ry}A${rx} ${ry} 0 0 1 ${cx + rx} ${cy}Z`);
    }
    case "polygon":
    case "polyline": {
      const n = numbers(el.attrs.points ?? "");
      if (n.length < 4) return [];
      const pairs: string[] = [];
      for (let k = 0; k + 1 < n.length; k += 2) pairs.push(`${n[k]} ${n[k + 1]}`);
      return parsePathData(`M${pairs.join("L")}${el.name === "polygon" ? "Z" : ""}`);
    }
    case "line":
      return parsePathData(`M${attrNumber(el, "x1")} ${attrNumber(el, "y1")}L${attrNumber(el, "x2")} ${attrNumber(el, "y2")}`);
    default:
      return [];
  }
}

const SKIP = new Set(["defs", "clipPath", "mask", "symbol", "title", "desc", "metadata", "style", "script", "pattern", "marker", "linearGradient", "radialGradient", "filter", "text"]);

function styleOf(el: Element, key: string): string | undefined {
  const style = el.attrs.style;
  if (style) {
    for (const part of style.split(";")) {
      const [k, v] = part.split(":").map((s) => s.trim());
      if (k === key && v !== undefined) return v;
    }
  }
  return el.attrs[key];
}

interface Found {
  readonly path: SubPath;
  readonly m: Matrix;
  readonly element: number;
  readonly evenOdd: boolean;
}

interface StrokeStyle {
  readonly paint: string | undefined;
  readonly width: number;
  readonly cap: StrokedPath["cap"];
  readonly join: StrokedPath["join"];
  readonly miter: number;
}

const NO_STROKE: StrokeStyle = { paint: undefined, width: 1, cap: "butt", join: "miter", miter: 4 };

function strokeOf(el: Element, parent: StrokeStyle): StrokeStyle {
  const paint = styleOf(el, "stroke") ?? parent.paint;
  const w = styleOf(el, "stroke-width");
  const width = w !== undefined && !w.trim().endsWith("%") && Number.isFinite(parseFloat(w)) ? parseFloat(w) : parent.width;
  const capValue = styleOf(el, "stroke-linecap");
  const joinValue = styleOf(el, "stroke-linejoin");
  const cap = capValue === "round" || capValue === "square" || capValue === "butt" ? capValue : parent.cap;
  const join = joinValue === "round" || joinValue === "bevel" || joinValue === "miter" ? joinValue : joinValue === "miter-clip" || joinValue === "arcs" ? "miter" : parent.join;
  const m = styleOf(el, "stroke-miterlimit");
  const miter = m !== undefined && Number.isFinite(parseFloat(m)) ? parseFloat(m) : parent.miter;
  return { paint, width, cap, join, miter };
}

const strokes = (s: StrokeStyle) => s.paint !== undefined && s.paint !== "none" && s.paint !== "transparent" && s.width > 0;

interface FoundStroke {
  readonly path: SubPath;
  readonly m: Matrix;
  readonly style: StrokeStyle;
}

interface Collected {
  readonly paths: Found[];
  readonly strokePaths: FoundStroke[];
  strokes: number;
  skipped: number;
  elements: number;
}

function collect(el: Element, matrix: Matrix, ids: ReadonlyMap<string, Element>, fillNone: boolean, evenOdd: boolean, out: Collected, depth: number, parentStroke: StrokeStyle = NO_STROKE): void {
  if (depth > 32) return;
  const m = multiply(matrix, parseTransform(el.attrs.transform));
  const stroke = strokeOf(el, parentStroke);
  const fill = styleOf(el, "fill");
  const none = fill === undefined ? fillNone : fill === "none";
  const rule = styleOf(el, "fill-rule");
  const odd = rule === undefined ? evenOdd : rule === "evenodd";
  if (el.name === "use") {
    const ref = (el.attrs.href ?? el.attrs["xlink:href"] ?? "").replace(/^#/, "");
    const target = ids.get(ref);
    if (target) {
      const shifted = multiply(m, [1, 0, 0, 1, attrNumber(el, "x"), attrNumber(el, "y")]);
      const inner = target.name === "symbol" ? { ...target, name: "g" } : target;
      collect(inner, shifted, ids, none, odd, out, depth + 1, stroke);
    }
    return;
  }
  if (SKIP.has(el.name)) {
    if (el.name === "text") out.skipped++;
    return;
  }
  const paths = shapePaths(el);
  if (paths.length > 0) {
    if (strokes(stroke)) {
      out.strokes++;
      for (const path of paths) out.strokePaths.push({ path, m, style: stroke });
    }
    if (none || el.name === "line" || el.name === "polyline") return;
    const element = out.elements++;
    for (const path of paths) out.paths.push({ path, m, element, evenOdd: odd });
    return;
  }
  for (const child of el.children) collect(child, m, ids, none, odd, out, depth + 1, stroke);
}

function indexIds(el: Element, out: Map<string, Element>): void {
  if (el.attrs.id) out.set(el.attrs.id, el);
  for (const c of el.children) indexIds(c, out);
}

function findSvg(el: Element): Element | null {
  if (el.name === "svg") return el;
  for (const c of el.children) {
    const hit = findSvg(c);
    if (hit) return hit;
  }
  return null;
}

const round = (v: number) => {
  const r = Math.round(v);
  return Object.is(r, -0) ? 0 : r;
};

function toContour(path: SubPath, m: Matrix): Contour | null {
  const pts: Point[] = [];
  const add = (x: number, y: number, type: Point["type"]) => {
    const [tx, ty] = apply(m, x, y);
    pts.push({ x: round(tx), y: round(ty), type, smooth: false });
  };
  add(path.start[0], path.start[1], "line");
  for (const s of path.segs) {
    if (s.kind === "L") add(s.x, s.y, "line");
    else if (s.kind === "Q") {
      add(s.x1, s.y1, "offcurve");
      add(s.x, s.y, "qcurve");
    } else {
      add(s.x1, s.y1, "offcurve");
      add(s.x2, s.y2, "offcurve");
      add(s.x, s.y, "curve");
    }
  }
  const last = pts[pts.length - 1];
  if (pts.length > 1 && last.x === pts[0].x && last.y === pts[0].y && last.type !== "offcurve") {
    pts[0] = { ...pts[0], type: last.type };
    pts.pop();
  }
  const cleaned: Point[] = [];
  for (const p of pts) {
    const prev = cleaned[cleaned.length - 1];
    if (prev && p.type === "line" && prev.type !== "offcurve" && prev.x === p.x && prev.y === p.y) continue;
    cleaned.push(p);
  }
  if (cleaned.filter((p) => p.type !== "offcurve").length < 2) return null;
  return { points: cleaned };
}

function orient(contours: Contour[], evenOdd: boolean): Contour[] {
  const polys = contours.map(contourPolygon);
  const areas = polys.map(signedArea);
  if (!evenOdd) {
    let largest = 0;
    areas.forEach((a, k) => {
      if (Math.abs(a) > Math.abs(areas[largest])) largest = k;
    });
    return areas[largest] < 0 ? contours.map(reverseContour) : contours;
  }
  const inside = (poly: readonly (readonly [number, number])[], x: number, y: number) => {
    let hit = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  };
  return contours.map((c, k) => {
    const probe = polys[k][0];
    let depth = 0;
    polys.forEach((poly, j) => {
      if (j !== k && Math.abs(areas[j]) > Math.abs(areas[k]) && probe && inside(poly, probe[0], probe[1])) depth++;
    });
    const wantCounter = depth % 2 === 1;
    const isCounter = areas[k] < 0;
    return wantCounter === isCounter ? c : reverseContour(c);
  });
}

export function importSvg(text: string, target: SvgTarget): SvgImport {
  const svg = findSvg(parseXml(text));
  if (!svg) throw new SvgError("no svg element");
  const ids = new Map<string, Element>();
  indexIds(svg, ids);
  const box = numbers(svg.attrs.viewBox ?? svg.attrs.viewbox ?? "");
  const vw = box.length === 4 ? box[2] : attrNumber(svg, "width", 0);
  const vh = box.length === 4 ? box[3] : attrNumber(svg, "height", 0);
  const vx = box.length === 4 ? box[0] : 0;
  const vy = box.length === 4 ? box[1] : 0;
  const found: Collected = { paths: [], strokePaths: [], strokes: 0, skipped: 0, elements: 0 };
  const rootRule = styleOf(svg, "fill-rule");
  const rootStroke = strokeOf(svg, NO_STROKE);
  for (const child of svg.children) collect(child, IDENTITY, ids, styleOf(svg, "fill") === "none", rootRule === "evenodd", found, 0, rootStroke);
  if (found.paths.length === 0 && found.strokePaths.length === 0) return { contours: [], width: 0, strokes: found.strokes, skipped: found.skipped, strokePaths: [] };
  let height = vh;
  let top = vy;
  let left = vx;
  let width = vw;
  if (!(height > 0) || !(width > 0)) {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const { path, m } of [...found.paths, ...found.strokePaths]) {
      const all: [number, number][] = [path.start];
      for (const s of path.segs) all.push([s.x, s.y]);
      for (const [x, y] of all) {
        const [tx, ty] = apply(m, x, y);
        x0 = Math.min(x0, tx);
        y0 = Math.min(y0, ty);
        x1 = Math.max(x1, tx);
        y1 = Math.max(y1, ty);
      }
    }
    left = x0;
    top = y0;
    width = Math.max(1, x1 - x0);
    height = Math.max(1, y1 - y0);
  }
  const scale = (target.top - target.bottom) / height;
  const place: Matrix = [scale, 0, 0, -scale, -left * scale, target.top + top * scale];
  const contours: Contour[] = [];
  for (let e = 0; e < found.elements; e++) {
    const parts = found.paths.filter((p) => p.element === e);
    const made = parts.map(({ path, m }) => toContour(path, multiply(place, m))).filter((c): c is Contour => c !== null);
    if (made.length > 0) contours.push(...orient(made, parts[0].evenOdd));
  }
  const strokePaths = found.strokePaths.map(({ path, m, style }): StrokedPath => {
    const full = multiply(place, m);
    const at = (x: number, y: number): [number, number] => apply(full, x, y);
    const segs = path.segs.map((s): StrokeSeg => (s.kind === "L" ? { kind: "L", points: [at(s.x, s.y)] } : s.kind === "Q" ? { kind: "Q", points: [at(s.x1, s.y1), at(s.x, s.y)] } : { kind: "C", points: [at(s.x1, s.y1), at(s.x2, s.y2), at(s.x, s.y)] }));
    const width = style.width * Math.sqrt(Math.abs(full[0] * full[3] - full[1] * full[2]));
    return { start: at(path.start[0], path.start[1]), segs, closed: path.closed, width, cap: style.cap, join: style.join, miter: style.miter };
  });
  return { contours, width: round(width * scale), strokes: found.strokes, skipped: found.skipped, strokePaths };
}

export function looksLikeSvg(text: string): boolean {
  return /<svg[\s>]/i.test(text.slice(0, 4096)) || /^\s*<\?xml[^>]*>\s*(<!--[\s\S]*?-->\s*)*<svg/i.test(text);
}

export interface RawPoint {
  readonly x: number;
  readonly y: number;
  readonly type: "line" | "curve" | "offcurve";
}

const SMOOTH_SIN = Math.sin((1.5 * Math.PI) / 180);

type V = readonly [number, number];

function extremaOf(p0: V, p1: V, p2: V, p3: V): number[] {
  const ts: number[] = [];
  for (const k of [0, 1]) {
    const a = p1[k] - p0[k];
    const b = p2[k] - p1[k];
    const c = p3[k] - p2[k];
    const qa = a - 2 * b + c;
    const qb = 2 * (b - a);
    if (Math.abs(qa) < 1e-12) {
      if (Math.abs(qb) > 1e-12) ts.push(-a / qb);
      continue;
    }
    const d = qb * qb - 4 * qa * a;
    if (d < 0) continue;
    const r = Math.sqrt(d);
    ts.push((-qb + r) / (2 * qa), (-qb - r) / (2 * qa));
  }
  return ts.filter((t) => t > 0.02 && t < 0.98).sort((x, y) => x - y);
}

function split(p0: V, p1: V, p2: V, p3: V, t: number): [V, V, V, V, V, V] {
  const mix = (a: V, b: V): V => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const a = mix(p0, p1);
  const b = mix(p1, p2);
  const c = mix(p2, p3);
  const d = mix(a, b);
  const e = mix(b, c);
  const f = mix(d, e);
  return [a, d, f, e, c, p3];
}

export function withExtremes(contour: readonly RawPoint[]): RawPoint[] {
  const n = contour.length;
  const on = contour.map((p, i) => (p.type === "offcurve" ? -1 : i)).filter((i) => i >= 0);
  if (on.length === 0) return [...contour];
  const out: RawPoint[] = [];
  for (let k = 0; k < on.length; k++) {
    const end = on[k];
    const start = on[(k - 1 + on.length) % on.length];
    const controls: RawPoint[] = [];
    for (let i = (start + 1) % n; i !== end; i = (i + 1) % n) controls.push(contour[i]);
    const target = contour[end];
    if (controls.length !== 2 || target.type !== "curve") {
      out.push(...controls, target);
      continue;
    }
    let p0: V = [contour[start].x, contour[start].y];
    let p1: V = [controls[0].x, controls[0].y];
    let p2: V = [controls[1].x, controls[1].y];
    const p3: V = [target.x, target.y];
    let last = 0;
    for (const t of extremaOf(p0, p1, p2, p3)) {
      const local = (t - last) / (1 - last);
      const [a, d, f, e, c] = split(p0, p1, p2, p3, local);
      out.push({ x: a[0], y: a[1], type: "offcurve" }, { x: d[0], y: d[1], type: "offcurve" }, { x: f[0], y: f[1], type: "curve" });
      p0 = f;
      p1 = e;
      p2 = c;
      last = t;
    }
    out.push({ x: p1[0], y: p1[1], type: "offcurve" }, { x: p2[0], y: p2[1], type: "offcurve" }, target);
  }
  const first = out.findIndex((p) => p.type !== "offcurve");
  return [...out.slice(first), ...out.slice(0, first)];
}

export function roundExpanded(raw: readonly (readonly RawPoint[])[]): Contour[] {
  const out: Contour[] = [];
  for (const source of raw) {
    const contour = withExtremes(source);
    const pts: Point[] = [];
    for (const p of contour) {
      const q: Point = { x: round(p.x), y: round(p.y), type: p.type, smooth: false };
      const prev = pts[pts.length - 1];
      if (prev && q.type === "line" && prev.type !== "offcurve" && prev.x === q.x && prev.y === q.y) continue;
      pts.push(q);
    }
    if (pts.length > 1) {
      const first = pts[0];
      const last = pts[pts.length - 1];
      if (first.type === "line" && last.type !== "offcurve" && first.x === last.x && first.y === last.y) pts.shift();
    }
    if (pts.filter((p) => p.type !== "offcurve").length < 2) continue;
    const n = pts.length;
    const marked = pts.map((p, i) => {
      if (p.type === "offcurve") return p;
      const a = pts[(i - 1 + n) % n];
      const b = pts[(i + 1) % n];
      if (a.type !== "offcurve" && b.type !== "offcurve") return p;
      const ux = p.x - a.x;
      const uy = p.y - a.y;
      const vx = b.x - p.x;
      const vy = b.y - p.y;
      const lu = Math.hypot(ux, uy);
      const lv = Math.hypot(vx, vy);
      if (lu === 0 || lv === 0) return p;
      const smooth = Math.abs(ux * vy - uy * vx) <= SMOOTH_SIN * lu * lv && ux * vx + uy * vy > 0;
      return smooth ? { ...p, smooth: true } : p;
    });
    out.push({ points: marked });
  }
  return out;
}
