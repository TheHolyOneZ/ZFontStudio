import { createSignal, freeCodepoints, glyphNameFor, iconCss, iconHtml, iconName, ligatureChars, readIcons, writeIcons, type ExportSummary, type GlyphRecord, type InfoRecord, type LibRecord, type PlistValue, type StudioApi, type TxWriter } from "../../core/api.ts";

export interface ImportReport {
  readonly added: number;
  readonly folder: string;
  readonly unreadable: readonly string[];
  readonly empty: readonly string[];
  readonly strokesKept: number;
}

export interface SheetReport {
  readonly css: string;
  readonly html: string;
}

interface IconsState {
  busy: boolean;
  report: ImportReport | null;
  sheet: SheetReport | null;
  sheetFailed: string | null;
  exportPending: boolean;
  listening: boolean;
  readonly signal: ReturnType<typeof createSignal>;
}

const states = new WeakMap<StudioApi, IconsState>();

export function iconsState(api: StudioApi): IconsState {
  let s = states.get(api);
  if (!s) {
    s = { busy: false, report: null, sheet: null, sheetFailed: null, exportPending: false, listening: false, signal: createSignal() };
    states.set(api, s);
  }
  if (!s.listening) {
    s.listening = true;
    const state = s;
    api.events.on("export:done", (summary) => {
      if (!state.exportPending) return;
      state.exportPending = false;
      void writeSheet(api, summary);
    });
    api.events.on("export:failed", () => {
      state.exportPending = false;
    });
  }
  return s;
}

const baseName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;
const stemOf = (path: string) => baseName(path).replace(/\.[^.]+$/, "");

function number(fields: InfoRecord["fields"] | undefined, key: string): number | null {
  const v = fields?.[key];
  return v && (v.t === "integer" || v.t === "real") ? v.v : null;
}

export function masterId(api: StudioApi): string | null {
  return api.master.get() ?? api.project.current()?.sources[0] ?? null;
}

function libOf(tx: TxWriter, api: StudioApi, sid: string): LibRecord {
  return tx.get<LibRecord>(api.keys.lib(sid)) ?? { kind: "lib", value: {} };
}

function emptyGlyph(name: string, unicode: number | null, width: number): GlyphRecord {
  return { kind: "glyph", name, width, height: 0, unicodes: unicode === null ? [] : [unicode], contours: [], components: [], anchors: [], guidelines: [], lib: {} };
}

export async function importIcons(api: StudioApi): Promise<void> {
  const s = iconsState(api);
  const sid = masterId(api);
  const project = api.project.current();
  if (!sid || !project) return;
  const picked = await api.files.openFolderTexts(api.t("icons.pickFolder"), ["svg"]);
  if (!picked) return;
  s.busy = true;
  s.report = null;
  s.signal.notify();
  const fields = api.document.get<InfoRecord>(api.keys.info(sid))?.fields;
  const upm = number(fields, "unitsPerEm") ?? 1000;
  const target = { bottom: number(fields, "descender") ?? -Math.round(upm * 0.25), top: number(fields, "ascender") ?? Math.round(upm * 0.75) };
  const layer = api.glyphs.defaultLayer(sid);
  const rows = layer ? api.glyphs.ordered(sid, layer) : [];
  const taken = new Set(rows.map((r) => r.name));
  const used = new Set(rows.flatMap((r) => (r.unicode === null ? [] : [r.unicode])));
  const made: { name: string; contours: GlyphRecord["contours"]; width: number }[] = [];
  const unreadable: string[] = [];
  const empty: string[] = [];
  let strokesKept = 0;
  for (const file of picked.files) {
    try {
      const result = await api.outlines.importSvg(file.text, target);
      strokesKept += result.strokes;
      if (result.contours.length === 0) {
        empty.push(baseName(file.path));
        continue;
      }
      const name = iconName(stemOf(file.path), taken);
      taken.add(name);
      made.push({ name, contours: result.contours, width: result.width > 0 ? result.width : upm });
    } catch {
      unreadable.push(baseName(file.path));
    }
  }
  const codes = freeCodepoints(used, made.length);
  const icons = made.slice(0, codes.length);
  if (icons.length > 0) {
    api.transact({ key: "edit.importIcons", vars: { count: icons.length } }, (tx) => {
      for (const source of project.sources) {
        const lay = api.glyphs.defaultLayer(source);
        if (!lay) continue;
        const present = new Set(api.glyphs.ordered(source, lay).map((r) => r.name));
        const byUnicode = new Map(api.glyphs.ordered(source, lay).flatMap((r) => (r.unicode === null ? [] : [[r.unicode, r.name] as const])));
        const added: string[] = [];
        icons.forEach((icon, i) => {
          tx.set(api.keys.glyph(source, lay, icon.name), { ...emptyGlyph(icon.name, codes[i], icon.width), contours: icon.contours });
          added.push(icon.name);
        });
        for (const cp of ligatureChars(icons.map((i) => i.name))) {
          if (byUnicode.has(cp)) continue;
          const name = glyphNameFor(cp);
          if (present.has(name) || added.includes(name)) continue;
          tx.set(api.keys.glyph(source, lay, name), emptyGlyph(name, cp, 0));
          added.push(name);
        }
        const lib = libOf(tx, api, source);
        const known = readIcons(lib.value);
        for (const icon of icons) known.set(icon.name, icon.name);
        let value = writeIcons(lib.value, known);
        const order = value["public.glyphOrder"];
        if (order?.t === "array") {
          const listed = new Set(order.v.flatMap((v) => (v.t === "string" ? [v.v] : [])));
          const extra: PlistValue[] = added.filter((n) => !listed.has(n)).map((v) => ({ t: "string", v }));
          value = { ...value, "public.glyphOrder": { t: "array", v: [...order.v, ...extra] } };
        }
        tx.set(api.keys.lib(source), { ...lib, value });
      }
    });
  }
  s.busy = false;
  s.report = { added: icons.length, folder: picked.folder, unreadable: [...unreadable, ...made.slice(codes.length).map((m) => m.name)], empty, strokesKept: api.outlines.available() ? 0 : strokesKept };
  s.signal.notify();
}

export function iconEntries(api: StudioApi): { name: string; code: number }[] {
  const sid = masterId(api);
  const layer = sid ? api.glyphs.defaultLayer(sid) : null;
  if (!sid || !layer) return [];
  const lib = api.document.get<LibRecord>(api.keys.lib(sid))?.value ?? {};
  const icons = readIcons(lib);
  const out: { name: string; code: number }[] = [];
  for (const name of icons.keys()) {
    const g = api.document.get<GlyphRecord>(api.keys.glyph(sid, layer, name));
    const code = g?.unicodes[0];
    if (g && code !== undefined) out.push({ name, code });
  }
  return out;
}

export function hasIcons(api: StudioApi): boolean {
  return iconEntries(api).length > 0;
}

export function exportIcons(api: StudioApi) {
  const s = iconsState(api);
  s.sheet = null;
  s.sheetFailed = null;
  s.exportPending = true;
  s.signal.notify();
  void api.commands.execute("export.static-woff2");
}

async function writeSheet(api: StudioApi, summary: ExportSummary) {
  const s = iconsState(api);
  const font = summary.fonts.find((f) => f.path.toLowerCase().endsWith(".woff2"));
  if (!font) return;
  const sep = font.path.includes("\\") && !font.path.includes("/") ? "\\" : "/";
  const folder = font.path.slice(0, font.path.length - baseName(font.path).length).replace(/[\\/]$/, "");
  const stem = stemOf(font.path);
  const family = api.project.current()?.name ?? stem;
  const icons = iconEntries(api);
  const cssName = `${stem}.css`;
  const htmlName = `${stem}.html`;
  try {
    await api.files.writeText(`${folder}${sep}${cssName}`, iconCss(family, baseName(font.path), icons));
    await api.files.writeText(
      `${folder}${sep}${htmlName}`,
      iconHtml(cssName, icons, { title: /\bicons?$/i.test(family.trim()) ? family : api.t("icons.sheetTitle", { family }), intro: api.t("icons.sheetIntro"), name: api.t("icons.sheetName"), code: api.t("icons.sheetCode"), className: api.t("icons.sheetClass") }, document.documentElement.lang || "en"),
    );
    s.sheet = { css: cssName, html: htmlName };
  } catch (e) {
    s.sheetFailed = e instanceof Error ? e.message : String(e);
  }
  s.signal.notify();
}

export function dismiss(api: StudioApi) {
  const s = iconsState(api);
  s.report = null;
  s.sheet = null;
  s.sheetFailed = null;
  s.signal.notify();
}
