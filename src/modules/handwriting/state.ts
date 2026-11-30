import { createSignal, glyphNameFor, handwritingExtras, specFromPlist, specToPlist, TEMPLATE_KEY, templateChars, templateLayout, type CellSize, type ExtraOptions, type GlyphRecord, type LibRecord, type Paper, type PlistValue, type StudioApi, type TemplateSpec } from "../../core/api.ts";
import type { ReadReply } from "./read.worker.ts";
import { renderPdf } from "./render.ts";

export type Failure = "markers" | "code" | "template" | "image" | "noTemplate";

export interface ReadReport {
  pages: number[];
  traced: number;
  empty: number;
  missing: number;
  failures: { readonly file: string; readonly reason: Failure }[];
}

interface HandwritingState {
  dialog: boolean;
  busy: { done: number; total: number } | null;
  saving: boolean;
  saved: string | null;
  saveFailed: string | null;
  report: ReadReport | null;
  readonly signal: ReturnType<typeof createSignal>;
}

const states = new WeakMap<StudioApi, HandwritingState>();

export function handwritingState(api: StudioApi): HandwritingState {
  let s = states.get(api);
  if (!s) {
    s = { dialog: false, busy: null, saving: false, saved: null, saveFailed: null, report: null, signal: createSignal() };
    states.set(api, s);
  }
  return s;
}

export function sourceId(api: StudioApi): string | null {
  return api.master.get() ?? api.project.current()?.sources[0] ?? null;
}

function libOf(api: StudioApi, sid: string): LibRecord {
  return api.document.get<LibRecord>(api.keys.lib(sid)) ?? { kind: "lib", value: {} };
}

export function storedSpec(api: StudioApi): TemplateSpec | null {
  const sid = sourceId(api);
  return sid ? specFromPlist(libOf(api, sid).value[TEMPLATE_KEY]) : null;
}

const LETTER_REGIONS = new Set(["US", "CA", "MX", "PH", "CL", "CO", "VE"]);

export function defaultPaper(): Paper {
  const region = (navigator.language.split("-")[1] ?? "").toUpperCase();
  return LETTER_REGIONS.has(region) ? "letter" : "a4";
}

export function draftSpec(api: StudioApi, paper: Paper, cell: CellSize, options: ExtraOptions = { alternates: 0, ligatures: false }): TemplateSpec | null {
  const sid = sourceId(api);
  const layer = sid ? api.glyphs.defaultLayer(sid) : null;
  if (!sid || !layer) return null;
  const rows = api.glyphs.ordered(sid, layer);
  const chars = templateChars(rows.map((r) => ({ name: r.name, unicodes: r.unicode === null ? [] : [r.unicode] })));
  const m = api.glyphs.metrics(sid);
  const upm = m.unitsPerEm;
  const byCode = new Map(rows.flatMap((r) => (r.unicode === null ? [] : [[r.unicode, r.name] as const])));
  const extras = handwritingExtras(chars, (cp) => byCode.get(cp) ?? glyphNameFor(cp), options);
  const spec: TemplateSpec = { paper, cell, chars, metrics: { ascender: m.ascender, descender: m.descender, xHeight: m.xHeight ?? Math.round(upm * 0.5), capHeight: m.capHeight ?? Math.round(upm * 0.7), upm } };
  return extras.length > 0 ? { ...spec, extras } : spec;
}

export function familyName(api: StudioApi): string {
  return api.project.current()?.name ?? "Font";
}

export function openDialog(api: StudioApi) {
  const s = handwritingState(api);
  s.dialog = true;
  s.saved = null;
  s.saveFailed = null;
  s.signal.notify();
}

export function closeDialog(api: StudioApi) {
  const s = handwritingState(api);
  s.dialog = false;
  s.signal.notify();
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : typeof e === "string" ? e : String(e));

export async function saveTemplate(api: StudioApi, spec: TemplateSpec): Promise<void> {
  const s = handwritingState(api);
  const sid = sourceId(api);
  if (!sid || spec.chars.length === 0) return;
  s.saving = true;
  s.saveFailed = null;
  s.signal.notify();
  try {
    const family = familyName(api);
    const pdf = await renderPdf(api, spec, templateLayout(spec), family);
    const path = await api.files.saveBinary({ title: api.t("handwriting.saveTitle"), name: `${family} ${api.t("handwriting.fileName")}.pdf`, extensions: ["pdf"] }, pdf);
    if (path) {
      const stored = storedSpec(api);
      if (!stored || JSON.stringify(stored) !== JSON.stringify(spec)) {
        api.transact({ key: "edit.handwritingTemplate" }, (tx) => {
          for (const source of api.project.current()?.sources ?? []) {
            const lib = tx.get<LibRecord>(api.keys.lib(source)) ?? { kind: "lib", value: {} };
            tx.set(api.keys.lib(source), { ...lib, value: { ...lib.value, [TEMPLATE_KEY]: specToPlist(spec) } });
          }
        });
      }
      s.saved = path;
      s.dialog = false;
    }
  } catch (e) {
    s.saveFailed = errorText(e);
  }
  s.saving = false;
  s.signal.notify();
}

const MAX_SIDE = 3600;

async function decode(bytes: Uint8Array) {
  const image = await createImageBitmap(new Blob([bytes as BlobPart]));
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(image, 0, 0, width, height);
  image.close();
  const data = ctx.getImageData(0, 0, width, height).data;
  const luminance = new Uint8Array(width * height);
  for (let i = 0, j = 0; i < luminance.length; i++, j += 4) luminance[i] = Math.round(0.2126 * data[j] + 0.7152 * data[j + 1] + 0.0722 * data[j + 2]);
  return { width, height, luminance };
}

function readPage(job: { bitmap: { width: number; height: number; luminance: Uint8Array }; layout: ReturnType<typeof templateLayout>; sidebearing: number }): Promise<ReadReply> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./read.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<ReadReply>) => {
      worker.terminate();
      resolve(e.data);
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message));
    };
    worker.postMessage(job, [job.bitmap.luminance.buffer]);
  });
}

const baseName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

export async function importScans(api: StudioApi): Promise<void> {
  const s = handwritingState(api);
  const spec = storedSpec(api);
  if (!spec) {
    s.report = { pages: [], traced: 0, empty: 0, missing: 0, failures: [{ file: "", reason: "noTemplate" }] };
    s.signal.notify();
    return;
  }
  const files = await api.files.openBinaries(api.t("handwriting.pickScans"), ["png", "jpg", "jpeg", "webp", "bmp"]);
  if (!files || files.length === 0) return;
  const layout = templateLayout(spec);
  const sidebearing = Math.round(spec.metrics.upm * 0.05);
  const report: ReadReport = { pages: [], traced: 0, empty: 0, missing: 0, failures: [] };
  s.report = null;
  s.saved = null;
  s.busy = { done: 0, total: files.length };
  s.signal.notify();
  for (const file of files) {
    let reply: ReadReply;
    try {
      reply = await readPage({ bitmap: await decode(file.bytes), layout, sidebearing });
    } catch {
      report.failures.push({ file: baseName(file.path), reason: "image" });
      s.busy = { done: s.busy!.done + 1, total: files.length };
      s.signal.notify();
      continue;
    }
    if (!reply.ok) report.failures.push({ file: baseName(file.path), reason: reply.reason });
    else {
      const written = applyPage(api, reply.page, reply.glyphs);
      report.pages.push(reply.page + 1);
      report.traced += written;
      report.missing += reply.glyphs.length - written;
      report.empty += reply.empty;
    }
    s.busy = { done: s.busy!.done + 1, total: files.length };
    s.signal.notify();
  }
  report.pages.sort((a, b) => a - b);
  s.busy = null;
  s.report = report;
  s.signal.notify();
}

function applyPage(api: StudioApi, page: number, glyphs: readonly { char: number | null; name: string | null; contours: GlyphRecord["contours"]; width: number }[]): number {
  const sid = sourceId(api);
  const layer = sid ? api.glyphs.defaultLayer(sid) : null;
  if (!sid || !layer || glyphs.length === 0) return 0;
  const byUnicode = new Map<number, string>();
  for (const row of api.glyphs.ordered(sid, layer)) if (row.unicode !== null && !byUnicode.has(row.unicode)) byUnicode.set(row.unicode, row.name);
  const added: string[] = [];
  const writes = glyphs.flatMap((g) => {
    const name = g.name ?? (g.char !== null ? byUnicode.get(g.char) : undefined);
    if (!name) return [];
    const key = api.keys.glyph(sid, layer, name);
    const record = api.document.get<GlyphRecord>(key);
    if (record) return [{ key, record: { ...record, contours: g.contours, components: [], width: g.width } }];
    if (!g.name) return [];
    added.push(name);
    const fresh: GlyphRecord = { kind: "glyph", name, width: g.width, height: 0, unicodes: [], contours: g.contours, components: [], anchors: [], guidelines: [], lib: {} };
    return [{ key, record: fresh }];
  });
  if (writes.length === 0) return 0;
  api.transact({ key: "edit.handwriting", vars: { count: writes.length, page: page + 1 } }, (tx) => {
    for (const w of writes) tx.set(w.key, w.record);
    if (added.length > 0) {
      const lib = tx.get<LibRecord>(api.keys.lib(sid)) ?? { kind: "lib", value: {} };
      const order = lib.value["public.glyphOrder"];
      if (order?.t === "array") {
        const listed = new Set(order.v.flatMap((v) => (v.t === "string" ? [v.v] : [])));
        const extra: PlistValue[] = added.filter((n) => !listed.has(n)).map((v) => ({ t: "string", v }));
        if (extra.length > 0) tx.set(api.keys.lib(sid), { ...lib, value: { ...lib.value, "public.glyphOrder": { t: "array", v: [...order.v, ...extra] } } });
      }
    }
  });
  return writes.length;
}

export function dismissReport(api: StudioApi) {
  const s = handwritingState(api);
  s.report = null;
  s.saved = null;
  s.saveFailed = null;
  s.signal.notify();
}
