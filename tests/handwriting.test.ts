import { test } from "node:test";
import assert from "node:assert/strict";
import { cellGlyph, extractCell, homography, inkPixels, jpegPdf, labelFor, locatePage, pageBits, project, readBits, templateChars, templateLayout, type Mat3, type PageFix, type Rect, type TemplateLayout, type TemplateSpec, type Vec } from "../src/core/handwriting.ts";
import { traceBitmap, type Bitmap } from "../src/core/trace.ts";

const metrics = { ascender: 750, descender: -250, xHeight: 500, capHeight: 700, upm: 1000 };
const chars = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,;:!?"].map((c) => c.codePointAt(0)!);
const spec: TemplateSpec = { paper: "a4", cell: "medium", chars, metrics };

function renderPage(layout: TemplateLayout, page: number, ppm: number, ink: Map<number, Rect[]>): Bitmap {
  const width = Math.round(layout.width * ppm);
  const height = Math.round(layout.height * ppm);
  const luminance = new Uint8Array(width * height).fill(246);
  const fill = (r: Rect, v: number) => {
    for (let y = Math.round(r.y * ppm); y < Math.round((r.y + r.h) * ppm); y++)
      for (let x = Math.round(r.x * ppm); x < Math.round((r.x + r.w) * ppm); x++) if (x >= 0 && y >= 0 && x < width && y < height) luminance[y * width + x] = Math.min(luminance[y * width + x], v);
  };
  for (const [cx, cy] of layout.markers) fill({ x: cx - 3.5, y: cy - 3.5, w: 7, h: 7 }, 18);
  pageBits(page, layout.hash).forEach((on, i) => on && fill(layout.bits[i], 18));
  const g = layout.guides;
  layout.pages[page].forEach((cell, i) => {
    const { box, area } = cell;
    fill({ x: box.x, y: box.y, w: box.w, h: 0.25 }, 150);
    fill({ x: box.x, y: box.y + box.h - 0.25, w: box.w, h: 0.25 }, 150);
    fill({ x: box.x, y: box.y, w: 0.25, h: box.h }, 150);
    fill({ x: box.x + box.w - 0.25, y: box.y, w: 0.25, h: box.h }, 150);
    fill({ x: area.x, y: area.y, w: area.w, h: 0.2 }, 160);
    for (const line of [g.baseline, g.xHeight, g.capHeight, g.descender]) fill({ x: area.x, y: area.y + line, w: area.w, h: 0.2 }, 200);
    for (const r of ink.get(i) ?? []) fill({ x: area.x + r.x * g.scale, y: area.y + g.baseline - (r.y + r.h) * g.scale, w: r.w * g.scale, h: r.h * g.scale }, 35);
  });
  return { width, height, luminance };
}

function photograph(page: Bitmap, ppm: number, toImage: Mat3, width: number, height: number, background = 70): Bitmap {
  const back = invert(toImage);
  const luminance = new Uint8Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [mx, my] = project(back, x + 0.5, y + 0.5);
      const px = Math.floor(mx * ppm);
      const py = Math.floor(my * ppm);
      const light = 0.78 + 0.22 * (x / width);
      const v = px >= 0 && py >= 0 && px < page.width && py < page.height ? page.luminance[py * page.width + px] : background;
      luminance[y * width + x] = Math.round(v * light + ((x * 7 + y * 13) % 9) - 4);
    }
  return { width, height, luminance };
}

function invert(m: Mat3): Mat3 {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}

function photoMatrix(layout: TemplateLayout, corners: readonly Vec[]): Mat3 {
  return homography(
    [
      [0, 0],
      [layout.width, 0],
      [layout.width, layout.height],
      [0, layout.height],
    ],
    corners,
  )!;
}

const L_SHAPE: Rect[] = [
  { x: 100, y: 0, w: 90, h: 700 },
  { x: 100, y: 0, w: 420, h: 90 },
];

test("the template lays out every character on pages with markers and a page code", () => {
  const layout = templateLayout(spec);
  assert.equal(layout.pages.flat().length, chars.length);
  assert.equal(layout.perPage, 56);
  assert.equal(layout.pages.length, 2);
  for (const cell of layout.pages.flat()) {
    assert.ok(cell.box.x >= 10 && cell.box.x + cell.box.w <= layout.width - 10);
    assert.ok(cell.box.y > 17 && cell.box.y + cell.box.h < layout.height - 17);
  }
  const big = templateLayout({ ...spec, cell: "large", paper: "letter" });
  assert.ok(big.perPage < layout.perPage);
  assert.equal(readBits(pageBits(3, layout.hash))?.page, 3);
  assert.equal(readBits(pageBits(3, layout.hash))?.hash, layout.hash);
  const broken = pageBits(3, layout.hash);
  broken[5] = !broken[5];
  assert.equal(readBits(broken), null);
  assert.notEqual(templateLayout({ ...spec, chars: chars.slice(1) }).hash, layout.hash);
});

test("template characters skip spaces and accented letters but keep marks", () => {
  const got = templateChars([
    { name: "space", unicodes: [0x20] },
    { name: "A", unicodes: [0x41] },
    { name: "Aacute", unicodes: [0xc1] },
    { name: "acutecomb", unicodes: [0x301] },
    { name: "uni00AD", unicodes: [0xad] },
    { name: "A.alt", unicodes: [] },
    { name: "A2", unicodes: [0x41] },
  ]);
  assert.deepEqual(got, [0x41, 0x301]);
  assert.equal(labelFor(0x301), "◌́");
});

test("a homography maps the four corners exactly", () => {
  const from: Vec[] = [
    [0, 0],
    [10, 0],
    [10, 20],
    [0, 20],
  ];
  const to: Vec[] = [
    [5, 7],
    [107, 3],
    [111, 210],
    [2, 199],
  ];
  const h = homography(from, to)!;
  from.forEach((p, i) => {
    const [x, y] = project(h, p[0], p[1]);
    assert.ok(Math.abs(x - to[i][0]) < 1e-9 && Math.abs(y - to[i][1]) < 1e-9);
  });
});

function readCell(image: Bitmap, fix: PageFix, layout: TemplateLayout, index: number) {
  const cell = layout.pages[fix.page][index];
  const bitmap = extractCell(image, fix, cell.area)!;
  return bitmap;
}

test("a tilted photo with uneven light is straightened, its page read and a letter traced in font units", () => {
  const layout = templateLayout(spec);
  const page = renderPage(layout, 1, 8, new Map([[0, L_SHAPE]]));
  const toImage = photoMatrix(layout, [
    [120, 90],
    [1330, 150],
    [1390, 1900],
    [60, 1830],
  ]);
  const image = photograph(page, 8, toImage, 1500, 2000);
  const fix = locatePage(image, layout);
  assert.ok(typeof fix === "object", `page not found: ${String(fix)}`);
  assert.equal(fix.page, 1);
  assert.equal(fix.hash, layout.hash);
  const blank = readCell(image, fix, layout, 1);
  assert.ok(inkPixels(blank) < 40, `an empty cell reads as ${inkPixels(blank)}`);
  const bitmap = readCell(image, fix, layout, 0);
  assert.ok(inkPixels(bitmap) > 2000);
  const glyph = cellGlyph(traceBitmap(bitmap, { threshold: 128, smoothing: 1, speckle: 12 }), layout.guides, 50)!;
  const xs = glyph.contours.flatMap((c) => c.points.map((p) => p.x));
  const ys = glyph.contours.flatMap((c) => c.points.map((p) => p.y));
  const near = (got: number, want: number, tol = 25) => assert.ok(Math.abs(got - want) <= tol, `${got} is not near ${want}`);
  near(Math.min(...xs), 50, 1);
  near(Math.max(...xs), 50 + 420);
  near(Math.min(...ys), 0);
  near(Math.max(...ys), 700);
  near(glyph.width, 420 + 100);
});

test("an upside-down scan is turned around before reading", () => {
  const layout = templateLayout(spec);
  const page = renderPage(layout, 0, 6, new Map([[2, L_SHAPE]]));
  const toImage = photoMatrix(layout, [
    [1240, 1754],
    [0, 1754],
    [0, 0],
    [1240, 0],
  ]);
  const image = photograph(page, 6, toImage, 1240, 1754, 246);
  const fix = locatePage(image, layout);
  assert.ok(typeof fix === "object", String(fix));
  assert.equal(fix.page, 0);
  assert.ok(inkPixels(readCell(image, fix, layout, 2)) > 2000);
  assert.ok(inkPixels(readCell(image, fix, layout, 0)) < 40);
});

test("a photo without the template is refused", () => {
  const luminance = new Uint8Array(800 * 600).fill(230);
  for (let i = 0; i < 4000; i++) luminance[(i * 7919) % luminance.length] = 20;
  assert.equal(locatePage({ width: 800, height: 600, luminance }, templateLayout(spec)), "markers");
});

test("the PDF holds one JPEG page each with a valid cross-reference table", () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const pdf = jpegPdf(
    [
      { jpeg, width: 10, height: 14 },
      { jpeg, width: 10, height: 14 },
    ],
    [210, 297],
    "My (Hand)",
  );
  const text = new TextDecoder("latin1").decode(pdf);
  assert.ok(text.startsWith("%PDF-1.4\n"));
  assert.ok(text.endsWith("%%EOF\n"));
  assert.match(text, /\/Count 2/);
  assert.match(text, /\/Title \(My Hand\)/);
  const xref = Number(/startxref\n(\d+)/.exec(text)![1]);
  assert.ok(text.slice(xref).startsWith("xref\n0 10\n"));
  const entries = text.slice(xref).split("\n").slice(3, 12);
  entries.forEach((e, i) => assert.ok(text.slice(Number(e.slice(0, 10))).startsWith(`${i + 1} 0 obj`), `object ${i + 1}`));
  assert.match(text, /\/MediaBox \[0 0 595\.28 841\.89\]/);
});

test("the printed template survives a trip through the font lib", async () => {
  const { specFromPlist, specToPlist } = await import("../src/core/handwriting.ts");
  const back = specFromPlist(specToPlist({ ...spec, metrics: { ...metrics, xHeight: 512.5 } }));
  assert.deepEqual(back, { ...spec, metrics: { ...metrics, xHeight: 512.5 } });
  assert.equal(specFromPlist({ t: "dict", v: { paper: { t: "string", v: "a5" } } }), null);
  assert.equal(specFromPlist(undefined), null);
});

test("printed box lines near the edge of a cell are dropped and the letter is kept", async () => {
  const { clearBorderLines } = await import("../src/core/handwriting.ts");
  const w = 200;
  const h = 200;
  const luminance = new Uint8Array(w * h).fill(255);
  for (let x = 0; x < w; x++) luminance[3 * w + x] = 40;
  for (let y = 0; y < h; y++) luminance[y * w + w - 5] = 40;
  for (let y = 60; y < 150; y++) for (let x = 80; x < 110; x++) luminance[y * w + x] = 30;
  for (let x = 10; x < 120; x++) luminance[(h - 8) * w + x] = 30;
  const out = clearBorderLines({ width: w, height: h, luminance });
  assert.equal(out.luminance[3 * w + 50], 255);
  assert.equal(out.luminance[100 * w + w - 5], 255);
  assert.equal(out.luminance[100 * w + 90], 30);
  assert.equal(out.luminance[(h - 8) * w + 50], 30);
});

test("a small dot counts as ink while lone specks do not", async () => {
  const { inkPixels } = await import("../src/core/handwriting.ts");
  const w = 220;
  const luminance = new Uint8Array(w * w).fill(255);
  for (let i = 0; i < 30; i++) luminance[(i * 977) % luminance.length] = 0;
  assert.equal(inkPixels({ width: w, height: w, luminance }), 0);
  for (let y = 150; y < 158; y++) for (let x = 100; x < 108; x++) luminance[y * w + x] = 20;
  assert.ok(inkPixels({ width: w, height: w, luminance }) >= 40);
});

test("alternate and ligature boxes follow the letters and keep old templates readable", async () => {
  const { handwritingExtras, extraOptionsOf, specFromPlist, specToPlist, specHash } = await import("../src/core/handwriting.ts");
  const chars = [..."Aafilt"].map((c) => c.codePointAt(0)!);
  const name = (cp: number) => String.fromCodePoint(cp);
  const extras = handwritingExtras(chars, name, { alternates: 2, ligatures: true });
  assert.deepEqual(extras.filter((e) => e.name.endsWith(".alt1")).map((e) => e.name), ["a.alt1", "f.alt1", "i.alt1", "l.alt1", "t.alt1"]);
  assert.equal(extras.filter((e) => e.name.endsWith(".alt2")).length, 5);
  assert.deepEqual(extras.filter((e) => e.name.includes("_")).map((e) => [e.name, e.text]), [["f_f", "ff"], ["f_i", "fi"], ["f_l", "fl"], ["f_t", "ft"], ["t_t", "tt"], ["f_f_i", "ffi"], ["f_f_l", "ffl"]]);
  assert.deepEqual(handwritingExtras(chars, name, { alternates: 0, ligatures: false }), []);
  const withExtras: TemplateSpec = { ...spec, extras };
  const back = specFromPlist(specToPlist(withExtras))!;
  assert.deepEqual(back, withExtras);
  assert.deepEqual(extraOptionsOf(back), { alternates: 2, ligatures: true });
  assert.equal(specHash({ ...spec, extras: [] }), specHash(spec));
  const variants = [extras, extras.slice(0, 5), extras.slice(5, 10), extras.slice(10), extras.slice(1)].map((list) => specHash({ ...spec, extras: list }));
  assert.ok(new Set([specHash(spec), ...variants]).size > 2);
  const layout = templateLayout(withExtras);
  const cells = layout.pages.flat();
  assert.equal(cells.length, spec.chars.length + extras.length);
  assert.deepEqual(cells[spec.chars.length].extra, extras[0]);
  assert.equal(cells[spec.chars.length].char, null);
});

test("filled alternates rotate through calt and filled ligatures go into liga", async () => {
  const { handwritingFeatures } = await import("../src/core/handwriting.ts");
  const names = new Set(["a", "a.alt1", "a.alt2", "b", "b.alt1", "f", "i", "l", "f_i", "f_f_i", "f_l"]);
  const code = handwritingFeatures(names, new Set());
  assert.match(code, /feature liga \{\n  sub f f i by f_f_i;\n  sub f i by f_i;\n  sub f l by f_l;\n\} liga;/);
  assert.match(code, /sub \[a\.alt1 b\.alt1\] \[a\]' by \[a\.alt2\];/);
  assert.match(code, /sub \[a b\] \[a b\]' by \[a\.alt1 b\.alt1\];/);
  assert.equal(handwritingFeatures(names, new Set(["liga", "calt"])), "");
  assert.equal(handwritingFeatures(new Set(["f_i"]), new Set()), "");
});
