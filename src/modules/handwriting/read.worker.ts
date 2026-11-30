import { cellGlyph, clearBorderLines, extractCell, inkPixels, locatePage, traceBitmap, type Bitmap, type Contour, type TemplateLayout } from "../../core/api.ts";

export interface ReadJob {
  readonly bitmap: Bitmap;
  readonly layout: TemplateLayout;
  readonly sidebearing: number;
}

export interface ReadGlyph {
  readonly char: number | null;
  readonly name: string | null;
  readonly contours: Contour[];
  readonly width: number;
}

export type ReadReply = { readonly ok: true; readonly page: number; readonly glyphs: readonly ReadGlyph[]; readonly empty: number } | { readonly ok: false; readonly reason: "markers" | "code" | "template" };

const scope = globalThis as unknown as {
  onmessage: ((e: MessageEvent<ReadJob>) => void) | null;
  postMessage(data: ReadReply): void;
};

const MIN_INK = 16;
const SPECKLE = 10;

scope.onmessage = (e) => {
  const { bitmap, layout, sidebearing } = e.data;
  const fix = locatePage(bitmap, layout);
  if (typeof fix === "string") {
    scope.postMessage({ ok: false, reason: fix });
    return;
  }
  const cells = layout.pages[fix.page];
  if (fix.hash !== layout.hash || !cells) {
    scope.postMessage({ ok: false, reason: "template" });
    return;
  }
  const glyphs: ReadGlyph[] = [];
  let empty = 0;
  for (const cell of cells) {
    const raw = extractCell(bitmap, fix, cell.area);
    const cleaned = raw ? clearBorderLines(raw) : null;
    if (!cleaned || inkPixels(cleaned, 128, SPECKLE) < MIN_INK) {
      empty++;
      continue;
    }
    const glyph = cellGlyph(traceBitmap(cleaned, { threshold: 128, smoothing: 1, speckle: SPECKLE }), layout.guides, sidebearing);
    if (glyph) glyphs.push({ char: cell.char, name: cell.extra?.name ?? null, ...glyph });
    else empty++;
  }
  scope.postMessage({ ok: true, page: fix.page, glyphs, empty });
};
