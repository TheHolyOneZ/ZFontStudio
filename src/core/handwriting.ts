import { isComposed } from "./charsets.ts";
import type { Contour, PlistValue } from "./document/model.ts";
import { despeckle, inkMask, placeTrace, type Bitmap, type TraceResult } from "./trace.ts";

export type Paper = "a4" | "letter";
export type CellSize = "small" | "medium" | "large";
export type Vec = readonly [number, number];
export type Mat3 = readonly [number, number, number, number, number, number, number, number, number];

export const PAPERS: Readonly<Record<Paper, Vec>> = { a4: [210, 297], letter: [215.9, 279.4] };
export const CELL_MM: Readonly<Record<CellSize, number>> = { small: 18, medium: 24, large: 32 };
export const PAPER_IDS: readonly Paper[] = ["a4", "letter"];
export const CELL_IDS: readonly CellSize[] = ["small", "medium", "large"];

export const MARGIN = 10;
export const MARKER = 7;
export const LABEL = 4.5;
export const GAP = 2;
const HEADER_GAP = 4;
const BIT = 3.5;
const BIT_PITCH = 5;
const BIT_START = MARGIN + MARKER + 5;
export const BIT_COUNT = 18;
export const CELL_INSET = 0.9;

export interface TemplateMetrics {
  readonly ascender: number;
  readonly descender: number;
  readonly xHeight: number;
  readonly capHeight: number;
  readonly upm: number;
}

export interface TemplateExtra {
  readonly name: string;
  readonly text: string;
}

export interface TemplateSpec {
  readonly paper: Paper;
  readonly cell: CellSize;
  readonly chars: readonly number[];
  readonly metrics: TemplateMetrics;
  readonly extras?: readonly TemplateExtra[];
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface CellLayout {
  readonly char: number | null;
  readonly extra: TemplateExtra | null;
  readonly box: Rect;
  readonly label: Rect;
  readonly area: Rect;
}

export interface Guides {
  readonly scale: number;
  readonly baseline: number;
  readonly xHeight: number;
  readonly capHeight: number;
  readonly ascender: number;
  readonly descender: number;
}

export interface TemplateLayout {
  readonly width: number;
  readonly height: number;
  readonly hash: number;
  readonly pages: readonly (readonly CellLayout[])[];
  readonly markers: readonly [Vec, Vec, Vec, Vec];
  readonly bits: readonly Rect[];
  readonly header: Rect;
  readonly footer: Rect;
  readonly guides: Guides;
  readonly perPage: number;
}

function fnv(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

export function specHash(spec: TemplateSpec): number {
  const m = spec.metrics;
  const parts: (string | number)[] = [spec.paper, spec.cell, m.ascender, m.descender, m.xHeight, m.capHeight, m.upm, spec.chars.join(",")];
  if (spec.extras && spec.extras.length > 0) parts.push(spec.extras.map((e) => e.name).join(","));
  return fnv(parts.join("|")) & 0xff;
}

export function guidesFor(cell: number, m: TemplateMetrics): Guides {
  const top = Math.max(m.ascender, m.capHeight);
  const span = Math.max(1, top - m.descender);
  const scale = (cell * 0.86) / span;
  const baseline = cell * 0.07 + top * scale;
  return {
    scale,
    baseline,
    xHeight: baseline - m.xHeight * scale,
    capHeight: baseline - m.capHeight * scale,
    ascender: baseline - m.ascender * scale,
    descender: baseline - m.descender * scale,
  };
}

export function templateLayout(spec: TemplateSpec): TemplateLayout {
  const [width, height] = PAPERS[spec.paper];
  const c = CELL_MM[spec.cell];
  const half = MARKER / 2;
  const markers: [Vec, Vec, Vec, Vec] = [
    [MARGIN + half, MARGIN + half],
    [width - MARGIN - half, MARGIN + half],
    [width - MARGIN - half, height - MARGIN - half],
    [MARGIN + half, height - MARGIN - half],
  ];
  const bits = Array.from({ length: BIT_COUNT }, (_, i): Rect => ({ x: BIT_START + i * BIT_PITCH, y: MARGIN + (MARKER - BIT) / 2, w: BIT, h: BIT }));
  const headerX = BIT_START + BIT_COUNT * BIT_PITCH + 3;
  const header: Rect = { x: headerX, y: MARGIN, w: width - MARGIN - MARKER - 3 - headerX, h: MARKER };
  const footer: Rect = { x: MARGIN + MARKER + 3, y: height - MARGIN - MARKER, w: width - 2 * (MARGIN + MARKER + 3), h: MARKER };
  const top = MARGIN + MARKER + HEADER_GAP;
  const bottom = height - MARGIN - MARKER - HEADER_GAP;
  const left = MARGIN;
  const right = width - MARGIN;
  const cellH = c + LABEL;
  const cols = Math.max(1, Math.floor((right - left + GAP) / (c + GAP)));
  const rows = Math.max(1, Math.floor((bottom - top + GAP) / (cellH + GAP)));
  const gridWidth = cols * c + (cols - 1) * GAP;
  const x0 = left + (right - left - gridWidth) / 2;
  const perPage = cols * rows;
  const pages: CellLayout[][] = [];
  const items: { char: number | null; extra: TemplateExtra | null }[] = [...spec.chars.map((char) => ({ char, extra: null })), ...(spec.extras ?? []).map((extra) => ({ char: null, extra }))];
  items.forEach(({ char, extra }, i) => {
    const page = Math.floor(i / perPage);
    const slot = i % perPage;
    const col = slot % cols;
    const row = Math.floor(slot / cols);
    const x = x0 + col * (c + GAP);
    const y = top + row * (cellH + GAP);
    (pages[page] ??= []).push({ char, extra, box: { x, y, w: c, h: cellH }, label: { x, y, w: c, h: LABEL }, area: { x, y: y + LABEL, w: c, h: c } });
  });
  return { width, height, hash: specHash(spec), pages, markers, bits, header, footer, guides: guidesFor(c, spec.metrics), perPage };
}

export function pageBits(page: number, hash: number): boolean[] {
  const bits = [true];
  for (let i = 7; i >= 0; i--) bits.push(((page >> i) & 1) === 1);
  for (let i = 7; i >= 0; i--) bits.push(((hash >> i) & 1) === 1);
  bits.push(bits.reduce((p, b) => p !== b, false));
  return bits;
}

export function readBits(bits: readonly boolean[]): { page: number; hash: number } | null {
  if (bits.length !== BIT_COUNT || !bits[0]) return null;
  const parity = bits.slice(0, BIT_COUNT - 1).reduce((p, b) => p !== b, false);
  if (parity !== bits[BIT_COUNT - 1]) return null;
  const num = (from: number) => bits.slice(from, from + 8).reduce((n, b) => (n << 1) | (b ? 1 : 0), 0);
  return { page: num(1), hash: num(9) };
}

export interface TemplateGlyph {
  readonly name: string;
  readonly unicodes: readonly number[];
}

export function templateChars(glyphs: readonly TemplateGlyph[]): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  for (const g of glyphs) {
    const cp = g.unicodes[0];
    if (cp === undefined || seen.has(cp)) continue;
    const ch = String.fromCodePoint(cp);
    if (/[\p{Z}\p{C}]/u.test(ch) || cp === 0xad || isComposed(cp)) continue;
    seen.add(cp);
    out.push(cp);
  }
  return out;
}

export function labelFor(cp: number): string {
  const ch = String.fromCodePoint(cp);
  return /\p{M}/u.test(ch) ? `◌${ch}` : ch;
}

export function homography(from: readonly Vec[], to: readonly Vec[]): Mat3 | null {
  const a: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = from[i];
    const [u, v] = to[i];
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    a.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let col = 0; col < 8; col++) {
    let pivot = col;
    for (let r = col + 1; r < 8; r++) if (Math.abs(a[r][col]) > Math.abs(a[pivot][col])) pivot = r;
    if (Math.abs(a[pivot][col]) < 1e-12) return null;
    [a[col], a[pivot]] = [a[pivot], a[col]];
    for (let r = 0; r < 8; r++) {
      if (r === col) continue;
      const f = a[r][col] / a[col][col];
      if (f === 0) continue;
      for (let k = col; k < 9; k++) a[r][k] -= f * a[col][k];
    }
  }
  const h = a.map((row, i) => row[8] / row[i]);
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

export function project(h: Mat3, x: number, y: number): Vec {
  const w = h[6] * x + h[7] * y + h[8];
  return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
}

export function sample(b: Bitmap, x: number, y: number): number {
  const fx = Math.min(Math.max(x - 0.5, 0), b.width - 1);
  const fy = Math.min(Math.max(y - 0.5, 0), b.height - 1);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(x0 + 1, b.width - 1);
  const y1 = Math.min(y0 + 1, b.height - 1);
  const tx = fx - x0;
  const ty = fy - y0;
  const l = b.luminance;
  const top = l[y0 * b.width + x0] * (1 - tx) + l[y0 * b.width + x1] * tx;
  const bottom = l[y1 * b.width + x0] * (1 - tx) + l[y1 * b.width + x1] * tx;
  return top * (1 - ty) + bottom * ty;
}

interface Blob {
  readonly count: number;
  readonly cx: number;
  readonly cy: number;
  readonly lum: number;
}

function darkMask(b: Bitmap): Uint8Array {
  const { width: w, height: h, luminance: l } = b;
  const integral = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += l[y * w + x];
      integral[(y + 1) * (w + 1) + x + 1] = integral[y * (w + 1) + x + 1] + row;
    }
  }
  const r = Math.max(8, Math.round(Math.max(w, h) / 24));
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const ya = Math.max(0, y - r);
    const yb = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const xa = Math.max(0, x - r);
      const xb = Math.min(w, x + r + 1);
      const sum = integral[yb * (w + 1) + xb] - integral[ya * (w + 1) + xb] - integral[yb * (w + 1) + xa] + integral[ya * (w + 1) + xa];
      const mean = sum / ((xb - xa) * (yb - ya));
      const v = l[y * w + x];
      if (v < mean * 0.72 && v < 190) mask[y * w + x] = 1;
    }
  }
  return mask;
}

function squareBlobs(b: Bitmap, mask: Uint8Array): Blob[] {
  const { width: w, height: h, luminance: l } = b;
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  const short = Math.min(w, h);
  const out: Blob[] = [];
  for (let start = 0; start < w * h; start++) {
    if (!mask[start] || seen[start]) continue;
    let top = 0;
    stack[top++] = start;
    seen[start] = 1;
    let count = 0;
    let sx = 0;
    let sy = 0;
    let sl = 0;
    let minX = w;
    let maxX = 0;
    let minY = h;
    let maxY = 0;
    while (top > 0) {
      const p = stack[--top];
      const x = p % w;
      const y = (p - x) / w;
      count++;
      sx += x;
      sy += y;
      sl += l[p];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (x > 0 && mask[p - 1] && !seen[p - 1]) {
        seen[p - 1] = 1;
        stack[top++] = p - 1;
      }
      if (x < w - 1 && mask[p + 1] && !seen[p + 1]) {
        seen[p + 1] = 1;
        stack[top++] = p + 1;
      }
      if (y > 0 && mask[p - w] && !seen[p - w]) {
        seen[p - w] = 1;
        stack[top++] = p - w;
      }
      if (y < h - 1 && mask[p + w] && !seen[p + w]) {
        seen[p + w] = 1;
        stack[top++] = p + w;
      }
    }
    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    const side = Math.sqrt(count);
    if (count < 49 || side < short * 0.008 || side > short * 0.12) continue;
    if (count / (bw * bh) < 0.6 || bw / bh < 0.6 || bw / bh > 1 / 0.6) continue;
    out.push({ count, cx: sx / count + 0.5, cy: sy / count + 0.5, lum: sl / count });
  }
  return out;
}

export interface PageFix {
  readonly h: Mat3;
  readonly page: number;
  readonly hash: number;
  readonly black: number;
}

export type LocateFailure = "markers" | "code";

function decodeBits(b: Bitmap, h: Mat3, layout: TemplateLayout, black: number): { page: number; hash: number } | null {
  const whites: number[] = [];
  const first = layout.bits[0];
  const last = layout.bits[layout.bits.length - 1];
  for (let x = first.x; x <= last.x + last.w; x += 0.5) {
    const [px, py] = project(h, x, MARGIN + MARKER + 1.6);
    whites.push(sample(b, px, py));
  }
  whites.sort((p, q) => p - q);
  const white = whites[Math.floor(whites.length / 2)];
  if (white - black < 30) return null;
  const cut = (white + black) / 2;
  const bits = layout.bits.map((r) => {
    let sum = 0;
    let n = 0;
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 4; j++) {
        const [px, py] = project(h, r.x + r.w * (0.3 + 0.13 * i), r.y + r.h * (0.3 + 0.13 * j));
        sum += sample(b, px, py);
        n++;
      }
    return sum / n < cut;
  });
  return readBits(bits);
}

export function locatePage(b: Bitmap, layout: TemplateLayout): PageFix | LocateFailure {
  const blobs = squareBlobs(b, darkMask(b)).sort((p, q) => q.count - p.count);
  if (blobs.length < 4) return "markers";
  const floor = blobs[3].count * 0.3;
  const big = blobs.filter((p) => p.count >= floor);
  const pick = (score: (p: Blob) => number) => big.reduce((best, p) => (score(p) > score(best) ? p : best));
  const tl = pick((p) => -(p.cx + p.cy));
  const tr = pick((p) => p.cx - p.cy);
  const br = pick((p) => p.cx + p.cy);
  const bl = pick((p) => p.cy - p.cx);
  const corners = [tl, tr, br, bl];
  if (new Set(corners).size !== 4) return "markers";
  const counts = corners.map((p) => p.count);
  if (Math.max(...counts) > Math.min(...counts) * 4) return "markers";
  const black = corners.reduce((s, p) => s + p.lum, 0) / 4;
  for (let r = 0; r < 4; r++) {
    const to = layout.markers.map((_, i): Vec => [corners[(i + r) % 4].cx, corners[(i + r) % 4].cy]);
    const h = homography(layout.markers, to);
    if (!h) continue;
    const code = decodeBits(b, h, layout, black);
    if (code) return { h, page: code.page, hash: code.hash, black };
  }
  return "code";
}

export const CELL_PX_PER_MM = 10;

export function extractCell(b: Bitmap, fix: PageFix, area: Rect, ppm = CELL_PX_PER_MM, inset = CELL_INSET): Bitmap | null {
  const width = Math.max(4, Math.round((area.w - 2 * inset) * ppm));
  const height = Math.max(4, Math.round((area.h - 2 * inset) * ppm));
  const raw = new Float32Array(width * height);
  const histogram = new Uint32Array(256);
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const [px, py] = project(fix.h, area.x + inset + (i + 0.5) / ppm, area.y + inset + (j + 0.5) / ppm);
      const v = sample(b, px, py);
      raw[j * width + i] = v;
      histogram[Math.max(0, Math.min(255, Math.round(v)))]++;
    }
  }
  let acc = 0;
  let white = 255;
  for (let v = 255; v >= 0; v--) {
    acc += histogram[v];
    if (acc >= raw.length * 0.25) {
      white = v;
      break;
    }
  }
  const range = white - fix.black;
  if (range < 30) return null;
  const luminance = new Uint8Array(width * height);
  for (let k = 0; k < raw.length; k++) luminance[k] = Math.max(0, Math.min(255, Math.round(((raw[k] - fix.black) / range) * 255)));
  return { width, height, luminance };
}

export function inkPixels(b: Bitmap, threshold = 128, speckle = 20): number {
  const mask = inkMask(b, threshold);
  despeckle(mask, b.width, b.height, speckle);
  let n = 0;
  for (let i = 0; i < mask.length; i++) n += mask[i];
  return n;
}

export interface CellGlyph {
  readonly contours: Contour[];
  readonly width: number;
}

export function cellGlyph(result: TraceResult, guides: Guides, sidebearing: number, ppm = CELL_PX_PER_MM, inset = CELL_INSET): CellGlyph | null {
  if (!result.ink || result.paths.length === 0) return null;
  const scale = 1 / (ppm * guides.scale);
  const y = (guides.baseline - inset - result.height / ppm) / guides.scale;
  const placed = placeTrace(result, { scale, x: 0, y });
  const xs = placed.flatMap((c) => c.points.filter((p) => p.type !== "offcurve").map((p) => p.x));
  if (xs.length === 0) return null;
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const dx = sidebearing - minX;
  const contours = placed.map((c) => ({ ...c, points: c.points.map((p) => ({ ...p, x: p.x + dx })) }));
  return { contours, width: maxX - minX + 2 * sidebearing };
}

const enc = new TextEncoder();

export function jpegPdf(pages: readonly { readonly jpeg: Uint8Array; readonly width: number; readonly height: number }[], size: Vec, title: string): Uint8Array {
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (data: Uint8Array | string) => {
    const bytes = typeof data === "string" ? enc.encode(data) : data;
    parts.push(bytes);
    length += bytes.length;
  };
  const object = (n: number, body: () => void) => {
    offsets[n] = length;
    push(`${n} 0 obj\n`);
    body();
    push("\nendobj\n");
  };
  const pt = (mm: number) => ((mm * 72) / 25.4).toFixed(2);
  const [w, h] = [pt(size[0]), pt(size[1])];
  const pageIds = pages.map((_, i) => 4 + i * 3);
  const safeTitle = [...title].map((c) => (c.charCodeAt(0) < 128 && c !== "(" && c !== ")" && c !== "\\" ? c : "")).join("");
  push("%PDF-1.4\n");
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  object(1, () => push("<< /Type /Catalog /Pages 2 0 R >>"));
  object(2, () => push(`<< /Type /Pages /Count ${pages.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] >>`));
  object(3, () => push(`<< /Title (${safeTitle}) /Producer (ZFontStudio) >>`));
  pages.forEach((p, i) => {
    const id = pageIds[i];
    const content = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
    object(id, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`));
    object(id + 1, () => push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
    object(id + 2, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`);
      push(p.jpeg);
      push("\nendstream");
    });
  });
  const count = 4 + pages.length * 3;
  const xref = length;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let n = 1; n < count; n++) push(`${String(offsets[n]).padStart(10, "0")} 00000 n \n`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

export const TEMPLATE_KEY = "com.zfontstudio.handwriting";

const isPaper = (v: unknown): v is Paper => v === "a4" || v === "letter";
const isCell = (v: unknown): v is CellSize => v === "small" || v === "medium" || v === "large";

export function specToPlist(spec: TemplateSpec): PlistValue {
  const n = (v: number): PlistValue => (Number.isInteger(v) ? { t: "integer", v } : { t: "real", v });
  const m = spec.metrics;
  return {
    t: "dict",
    v: {
      paper: { t: "string", v: spec.paper },
      cell: { t: "string", v: spec.cell },
      chars: { t: "array", v: spec.chars.map((c) => ({ t: "integer", v: c })) },
      ...(spec.extras && spec.extras.length > 0 ? { extras: { t: "array" as const, v: spec.extras.map((e): PlistValue => ({ t: "dict", v: { name: { t: "string", v: e.name }, text: { t: "string", v: e.text } } })) } } : {}),
      metrics: { t: "dict", v: { ascender: n(m.ascender), descender: n(m.descender), xHeight: n(m.xHeight), capHeight: n(m.capHeight), upm: n(m.upm) } },
    },
  };
}

export function specFromPlist(value: PlistValue | undefined): TemplateSpec | null {
  if (value?.t !== "dict") return null;
  const { paper, cell, chars, metrics } = value.v;
  if (paper?.t !== "string" || !isPaper(paper.v) || cell?.t !== "string" || !isCell(cell.v) || chars?.t !== "array" || metrics?.t !== "dict") return null;
  const num = (k: string) => {
    const v = metrics.v[k];
    return v && (v.t === "integer" || v.t === "real") ? v.v : null;
  };
  const values = ["ascender", "descender", "xHeight", "capHeight", "upm"].map(num);
  if (values.some((v) => v === null)) return null;
  const [ascender, descender, xHeight, capHeight, upm] = values as number[];
  const list = chars.v.flatMap((c) => (c.t === "integer" && c.v > 0 && c.v <= 0x10ffff ? [c.v] : []));
  const rawExtras = value.v.extras;
  const extras: TemplateExtra[] =
    rawExtras?.t === "array"
      ? rawExtras.v.flatMap((e) => (e.t === "dict" && e.v.name?.t === "string" && e.v.text?.t === "string" && e.v.name.v ? [{ name: e.v.name.v, text: e.v.text.v }] : []))
      : [];
  const spec: TemplateSpec = { paper: paper.v, cell: cell.v, chars: list, metrics: { ascender, descender, xHeight, capHeight, upm } };
  return extras.length > 0 ? { ...spec, extras } : spec;
}

export function clearBorderLines(b: Bitmap, ppm = CELL_PX_PER_MM, threshold = 128): Bitmap {
  const { width: w, height: h } = b;
  const l = new Uint8Array(b.luminance);
  const band = Math.round(1.8 * ppm);
  const longestRun = (get: (i: number) => number, n: number) => {
    let best = 0;
    let run = 0;
    for (let i = 0; i < n; i++) {
      run = get(i) < threshold ? run + 1 : 0;
      if (run > best) best = run;
    }
    return best;
  };
  for (let y = 0; y < h; y++) {
    if (y >= band && y < h - band) continue;
    if (longestRun((x) => l[y * w + x], w) > w * 0.85) for (let x = 0; x < w; x++) l[y * w + x] = 255;
  }
  for (let x = 0; x < w; x++) {
    if (x >= band && x < w - band) continue;
    if (longestRun((y) => l[y * w + x], h) > h * 0.85) for (let y = 0; y < h; y++) l[y * w + x] = 255;
  }
  return { width: w, height: h, luminance: l };
}

export const LIGATURES: readonly string[] = ["ff", "fi", "fl", "ft", "th", "tt", "ffi", "ffl"];

export interface ExtraOptions {
  readonly alternates: 0 | 1 | 2;
  readonly ligatures: boolean;
}

export function handwritingExtras(chars: readonly number[], nameOf: (cp: number) => string, options: ExtraOptions): TemplateExtra[] {
  const have = new Set(chars);
  const out: TemplateExtra[] = [];
  for (let k = 1; k <= options.alternates; k++) {
    for (const cp of chars) {
      if (cp < 0x61 || cp > 0x7a) continue;
      out.push({ name: `${nameOf(cp)}.alt${k}`, text: String.fromCodePoint(cp) });
    }
  }
  if (options.ligatures) {
    for (const lig of LIGATURES) {
      const cps = [...lig].map((c) => c.codePointAt(0)!);
      if (cps.every((c) => have.has(c))) out.push({ name: cps.map(nameOf).join("_"), text: lig });
    }
  }
  return out;
}

export function extraOptionsOf(spec: TemplateSpec | null): ExtraOptions {
  const names = (spec?.extras ?? []).map((e) => e.name);
  const alternates = names.some((n) => n.endsWith(".alt2")) ? 2 : names.some((n) => n.endsWith(".alt1")) ? 1 : 0;
  return { alternates, ligatures: names.some((n) => n.includes("_")) };
}

export function handwritingFeatures(names: ReadonlySet<string>, defined: ReadonlySet<string>): string {
  const blocks: string[] = [];
  if (!defined.has("liga")) {
    const ligs = [...names]
      .filter((n) => /^[A-Za-z]+(_[A-Za-z]+)+$/.test(n) && n.split("_").every((part) => names.has(part)))
      .sort((a, b) => b.split("_").length - a.split("_").length || a.localeCompare(b));
    if (ligs.length > 0) blocks.push(`feature liga {\n${ligs.map((l) => `  sub ${l.split("_").join(" ")} by ${l};`).join("\n")}\n} liga;`);
  }
  if (!defined.has("calt")) {
    const bases = [...names].filter((n) => names.has(`${n}.alt1`) && !n.includes(".")).sort();
    if (bases.length > 0) {
      const twos = bases.filter((b) => names.has(`${b}.alt2`));
      const lines: string[] = ["feature calt {", "  lookup hw_cycle {"];
      if (twos.length > 0) lines.push(`    sub [${bases.map((b) => `${b}.alt1`).join(" ")}] [${twos.join(" ")}]' by [${twos.map((b) => `${b}.alt2`).join(" ")}];`);
      lines.push(`    sub [${bases.join(" ")}] [${bases.join(" ")}]' by [${bases.map((b) => `${b}.alt1`).join(" ")}];`);
      lines.push("  } hw_cycle;", "} calt;");
      blocks.push(lines.join("\n"));
    }
  }
  return blocks.join("\n\n");
}
