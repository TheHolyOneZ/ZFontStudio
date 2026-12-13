import { jpegPdf, labelFor, pageBits, PAPERS, type StudioApi, type TemplateLayout, type TemplateSpec } from "../../core/api.ts";

const DPI = 300;
const MARKER = 7;

function names(api: StudioApi): Map<number, string> {
  const out = new Map<number, string>();
  const sid = api.master.get() ?? api.project.current()?.sources[0];
  const layer = sid ? api.glyphs.defaultLayer(sid) : null;
  if (sid && layer) for (const row of api.glyphs.ordered(sid, layer)) if (row.unicode !== null && !out.has(row.unicode)) out.set(row.unicode, row.name);
  return out;
}

function line(ctx: CanvasRenderingContext2D, x0: number, x1: number, y: number, color: string, dash: number[]) {
  ctx.beginPath();
  ctx.setLineDash(dash);
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.2;
  ctx.moveTo(x0, y);
  ctx.lineTo(x1, y);
  ctx.stroke();
  ctx.setLineDash([]);
}

interface TextStyle {
  readonly size: number;
  readonly color: string;
  readonly align: CanvasTextAlign;
  readonly max: number;
}

function text(ctx: CanvasRenderingContext2D, ppm: number, font: string, value: string, x: number, y: number, style: TextStyle) {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.font = `${Math.round(style.size * ppm)}px ${font}`;
  ctx.fillStyle = style.color;
  ctx.textAlign = style.align;
  ctx.textBaseline = "middle";
  ctx.fillText(value, x * ppm, y * ppm, style.max * ppm);
  ctx.restore();
}

function toJpeg(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error("JPEG encoding failed"));
        else blob.arrayBuffer().then((b) => resolve(new Uint8Array(b)), reject);
      },
      "image/jpeg",
      0.9,
    );
  });
}

export async function renderPdf(api: StudioApi, spec: TemplateSpec, layout: TemplateLayout, family: string): Promise<Uint8Array> {
  const ppm = DPI / 25.4;
  const width = Math.round(layout.width * ppm);
  const height = Math.round(layout.height * ppm);
  const font = getComputedStyle(document.body).fontFamily || "sans-serif";
  const glyphNames = names(api);
  const g = layout.guides;
  const pages: { jpeg: Uint8Array; width: number; height: number }[] = [];
  for (let p = 0; p < layout.pages.length; p++) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.scale(ppm, ppm);
    ctx.fillStyle = "#000000";
    for (const [cx, cy] of layout.markers) ctx.fillRect(cx - MARKER / 2, cy - MARKER / 2, MARKER, MARKER);
    pageBits(p, layout.hash).forEach((on, i) => {
      if (!on) return;
      const r = layout.bits[i];
      ctx.fillRect(r.x, r.y, r.w, r.h);
    });
    text(ctx, ppm, font, api.t("handwriting.pdfHeader", { family, page: p + 1, pages: layout.pages.length }), layout.header.x, layout.header.y + layout.header.h / 2, { size: 3.2, color: "#444444", align: "left", max: layout.header.w });
    text(ctx, ppm, font, api.t("handwriting.pdfFooter"), layout.footer.x, layout.footer.y + layout.footer.h / 2, { size: 2.5, color: "#666666", align: "left", max: layout.footer.w });
    for (const cell of layout.pages[p]) {
      const { box, area, label } = cell;
      ctx.strokeStyle = "#a6a6a6";
      ctx.lineWidth = 0.25;
      ctx.strokeRect(box.x, box.y, box.w, box.h);
      line(ctx, area.x, area.x + area.w, area.y, "#bdbdbd", []);
      line(ctx, area.x + 1, area.x + area.w - 1, area.y + g.baseline, "#c6c6c6", []);
      line(ctx, area.x + 1, area.x + area.w - 1, area.y + g.xHeight, "#d2d2d2", [1, 0.8]);
      line(ctx, area.x + 1, area.x + area.w - 1, area.y + g.capHeight, "#dadada", [0.5, 1]);
      line(ctx, area.x + 1, area.x + area.w - 1, area.y + g.descender, "#dadada", [0.5, 1]);
      const shown = cell.extra ? cell.extra.text : cell.char !== null ? labelFor(cell.char) : "";
      const detail = cell.extra ? cell.extra.name : cell.char !== null ? (glyphNames.get(cell.char) ?? `U+${cell.char.toString(16).toUpperCase().padStart(4, "0")}`) : "";
      text(ctx, ppm, font, shown, label.x + 1.2, label.y + label.h / 2 + 0.2, { size: 3.1, color: "#4d4d4d", align: "left", max: label.w * 0.4 });
      text(ctx, ppm, font, detail, label.x + label.w - 1, label.y + label.h / 2 + 0.2, { size: 1.8, color: "#9a9a9a", align: "right", max: label.w * 0.55 });
    }
    pages.push({ jpeg: await toJpeg(canvas), width, height });
    canvas.width = 0;
    canvas.height = 0;
  }
  return jpegPdf(pages, PAPERS[spec.paper], family);
}
