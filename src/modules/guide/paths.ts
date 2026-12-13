import { isComposed, TEMPLATE_KEY, type GlyphRecord, type LibRecord, type StudioApi, type TKey } from "../../core/api.ts";

export type PathId = "draw" | "handwriting" | "trace" | "icons" | "licence";
export const PATH_IDS: readonly PathId[] = ["draw", "handwriting", "trace", "icons", "licence"];

export interface Step {
  readonly id: string;
  readonly title: TKey;
  readonly body: TKey;
  readonly action?: { readonly command: string; readonly label: TKey; readonly args?: unknown };
  readonly done?: (api: StudioApi, ctx: GuideContext) => boolean;
}

export interface GuideContext {
  readonly exported: boolean;
}

function currentGlyphs(api: StudioApi): GlyphRecord[] {
  const sid = api.master.get() ?? api.project.current()?.sources[0];
  const layer = sid ? api.glyphs.defaultLayer(sid) : null;
  if (!sid || !layer) return [];
  return api.document.list(api.keys.glyphsOf(sid, layer)).flatMap((k) => {
    const g = api.document.get<GlyphRecord>(k);
    return g ? [g] : [];
  });
}

const drawn = (g: GlyphRecord) => g.components.length > 0 || g.contours.some((c) => c.points.length > 2 && c.points[0].type !== "move");

export function drawnCount(api: StudioApi): number {
  return currentGlyphs(api).filter((g) => g.name !== ".notdef" && drawn(g)).length;
}

const hasTemplate = (api: StudioApi) => {
  const sid = api.master.get() ?? api.project.current()?.sources[0];
  return !!sid && TEMPLATE_KEY in (api.document.get<LibRecord>(api.keys.lib(sid))?.value ?? {});
};
const hasAccents = (api: StudioApi) => currentGlyphs(api).some((g) => g.unicodes.some(isComposed) && drawn(g));
const saved = (api: StudioApi) => !!api.project.current() && api.project.unsaved.count() === 0;
const noErrors = (api: StudioApi) => !!api.project.current() && api.audit().errors === 0;
const opened = (api: StudioApi) => !!api.project.current();

const FIRST_LETTERS = ["n", "o", "h", "d", "p", "a", "e", "c", "s", "H", "O", "N", "D", "E", "S", "A"];

const TEST: Step = { id: "test", title: "guide.step.test", body: "guide.step.testBody", action: { command: "textview.show", label: "guide.action.test" } };
const ACCENTS: Step = { id: "accents", title: "guide.step.accents", body: "guide.step.accentsBody", action: { command: "composites.add", label: "guide.action.accents" }, done: hasAccents };
const CHECK: Step = { id: "check", title: "guide.step.check", body: "guide.step.checkBody", action: { command: "report.show", label: "guide.action.check" }, done: (api) => drawnCount(api) > 0 && noErrors(api) };
const SAVE: Step = { id: "save", title: "guide.step.save", body: "guide.step.saveBody", action: { command: "project.save", label: "guide.action.save" }, done: (api) => saved(api) && drawnCount(api) > 0 };
const EXPORT: Step = { id: "export", title: "guide.step.export", body: "guide.step.exportBody", action: { command: "export.static-ttf", label: "guide.action.export" }, done: (_api, ctx) => ctx.exported };

export const PATHS: Readonly<Record<PathId, readonly Step[]>> = {
  draw: [
    { id: "create", title: "guide.step.create", body: "guide.step.createBody", action: { command: "project.new", label: "guide.action.create" }, done: opened },
    { id: "first", title: "guide.step.firstLetter", body: "guide.step.firstLetterBody", action: { command: "glyphs.edit", label: "guide.action.draw", args: { prefer: FIRST_LETTERS } }, done: (api) => drawnCount(api) >= 1 },
    { id: "more", title: "guide.step.moreLetters", body: "guide.step.moreLettersBody", action: { command: "glyphs.edit", label: "guide.action.next", args: { prefer: FIRST_LETTERS, undrawn: true } }, done: (api) => drawnCount(api) >= 10 },
    TEST,
    ACCENTS,
    CHECK,
    SAVE,
    EXPORT,
  ],
  handwriting: [
    { id: "create", title: "guide.step.create", body: "guide.step.createHandBody", action: { command: "project.new", label: "guide.action.create" }, done: opened },
    { id: "template", title: "guide.step.template", body: "guide.step.templateBody", action: { command: "handwriting.template", label: "guide.action.template" }, done: hasTemplate },
    { id: "fill", title: "guide.step.fill", body: "guide.step.fillBody", done: (api) => drawnCount(api) >= 5 },
    { id: "scan", title: "guide.step.scan", body: "guide.step.scanBody", action: { command: "handwriting.import", label: "guide.action.scan" }, done: (api) => drawnCount(api) >= 5 },
    { id: "fix", title: "guide.step.fix", body: "guide.step.fixBody", action: { command: "fontview.show", label: "guide.action.fix" } },
    TEST,
    ACCENTS,
    SAVE,
    EXPORT,
  ],
  trace: [
    { id: "create", title: "guide.step.create", body: "guide.step.createTraceBody", action: { command: "project.new", label: "guide.action.create" }, done: opened },
    { id: "pick", title: "guide.step.pickGlyph", body: "guide.step.pickGlyphBody", action: { command: "glyphs.edit", label: "guide.action.draw" } },
    { id: "trace", title: "guide.step.trace", body: "guide.step.traceBody", action: { command: "trace.image", label: "guide.action.trace" }, done: (api) => drawnCount(api) >= 1 },
    TEST,
    SAVE,
    EXPORT,
  ],
  icons: [
    { id: "create", title: "guide.step.create", body: "guide.step.createIconsBody", action: { command: "project.new", label: "guide.action.create", args: { charset: "empty" } }, done: opened },
    { id: "import", title: "guide.step.iconsImport", body: "guide.step.iconsImportBody", action: { command: "icons.import", label: "guide.action.iconsImport" }, done: (api) => drawnCount(api) >= 1 },
    { id: "review", title: "guide.step.iconsReview", body: "guide.step.iconsReviewBody", action: { command: "fontview.show", label: "guide.action.fix" } },
    SAVE,
    { id: "export", title: "guide.step.iconsExport", body: "guide.step.iconsExportBody", action: { command: "icons.export", label: "guide.action.iconsExport" }, done: (_api, ctx) => ctx.exported },
  ],
  licence: [
    { id: "open", title: "guide.step.openFont", body: "guide.step.openFontBody", action: { command: "project.open-font", label: "guide.action.openFont" }, done: opened },
    { id: "rename", title: "guide.step.rename", body: "guide.step.renameBody", action: { command: "fontinfo.show", label: "guide.action.rename" } },
    { id: "change", title: "guide.step.change", body: "guide.step.changeBody", action: { command: "glyphs.edit", label: "guide.action.draw" } },
    TEST,
    SAVE,
    EXPORT,
  ],
};
