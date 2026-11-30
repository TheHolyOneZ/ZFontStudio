import {
  addExtremes,
  correctDirections,
  flipContours,
  reverseContour,
  roundCoordinates,
  tidyPaths,
  toggleSmooth,
  type CombineOp,
  type CommandContribution,
  type Contour,
  type GlyphRecord,
  type ShortcutContribution,
  type StudioApi,
  type TKey,
} from "../../core/api.ts";
import { copyFragment, deleteSelection, fragmentText, parseFragment, parseRef, pasteFragment, pointCount, selectedContourSet } from "./geometry.ts";
import { isLocked } from "./layers.ts";
import { currentGlyph, editorActive, glyphKey, sessionFor } from "./session.ts";

export const editable = (api: StudioApi) => editorActive(api) && !isLocked(api);

export const hasOutline = (api: StudioApi) => editable(api) && (currentGlyph(api)?.contours.length ?? 0) > 0;

export function selectedContours(api: StudioApi): Set<number> | null {
  const out = selectedContourSet(sessionFor(api).selection);
  return out.size > 0 ? out : null;
}

function select(api: StudioApi, selection: ReadonlySet<string>) {
  const s = sessionFor(api);
  s.selection = selection;
  s.notify();
}

export function editOutline(api: StudioApi, label: TKey, change: (g: GlyphRecord) => GlyphRecord, keepSelection = true) {
  const key = glyphKey(api);
  const g = currentGlyph(api);
  if (!key || !g) return;
  const next = change(g);
  if (next === g) return;
  if (!keepSelection) select(api, new Set());
  api.transact({ key: label, vars: { glyph: g.name } }, (tx) => tx.set(key, next));
}

async function removeOverlap(api: StudioApi) {
  const key = glyphKey(api);
  const g = currentGlyph(api);
  if (!key || !g) return;
  const merged = await api.outlines.removeOverlap(g.contours);
  if (!merged || api.document.get<GlyphRecord>(key) !== g) return;
  select(api, new Set());
  api.transact({ key: "edit.removeOverlap", vars: { glyph: g.name } }, (tx) => tx.set(key, { ...g, contours: merged }));
}

const COMBINE_LABEL: Readonly<Record<CombineOp, TKey>> = { union: "edit.union", subtract: "edit.subtract", intersect: "edit.intersect", exclude: "edit.exclude" };

function operands(api: StudioApi): { a: Contour[]; b: Contour[] } | null {
  const g = currentGlyph(api);
  if (!g) return null;
  const picked = selectedContourSet(sessionFor(api).selection);
  const usable = (c: Contour) => c.points.length > 2 && c.points[0].type !== "move";
  const a = g.contours.filter((c, i) => !picked.has(i) && usable(c));
  const b = g.contours.filter((c, i) => picked.has(i) && usable(c));
  return a.length > 0 && b.length > 0 ? { a, b } : null;
}

export const canCombine = (api: StudioApi) => editable(api) && api.outlines.available() && operands(api) !== null;

export async function combine(api: StudioApi, op: CombineOp) {
  const key = glyphKey(api);
  const g = currentGlyph(api);
  const sets = operands(api);
  if (!key || !g || !sets) return;
  const kept = g.contours.filter((c) => !sets.a.includes(c) && !sets.b.includes(c));
  const merged = await api.outlines.combine(op, sets.a, sets.b);
  if (!merged || api.document.get<GlyphRecord>(key) !== g) return;
  select(api, new Set());
  api.transact({ key: COMBINE_LABEL[op], vars: { glyph: g.name } }, (tx) => tx.set(key, { ...g, contours: [...merged, ...kept] }));
}

export function toggleSmoothSelection(api: StudioApi) {
  const refs = [...sessionFor(api).selection].filter((id) => /^\d/.test(id)).map(parseRef);
  editOutline(api, "edit.toggleSmooth", (g) => toggleSmooth(g, refs));
}

function copy(api: StudioApi): boolean {
  const g = currentGlyph(api);
  const s = sessionFor(api);
  const fragment = g ? copyFragment(g, s.selection) : null;
  if (!fragment) return false;
  const text = fragmentText(fragment);
  s.clipboard = text;
  void navigator.clipboard?.writeText(text).then(
    () => {
      if (s.clipboard === text) s.clipboard = null;
    },
    () => {},
  );
  return true;
}

function cutSelection(api: StudioApi) {
  if (!copy(api)) return;
  const g = currentGlyph(api)!;
  const picked = selectedContourSet(sessionFor(api).selection);
  const whole = new Set([...sessionFor(api).selection].filter((id) => !/^\d/.test(id)));
  g.contours.forEach((c, i) => {
    if (picked.has(i)) c.points.forEach((_, j) => whole.add(`${i}:${j}`));
  });
  editOutline(api, "edit.cut", (now) => deleteSelection(now, whole), false);
}

export function pasteText(api: StudioApi, text: string): boolean {
  const fragment = parseFragment(text);
  const key = glyphKey(api);
  const g = currentGlyph(api);
  if (!fragment || !key || !g) return false;
  const result = pasteFragment(g, { ...fragment, components: fragment.components.filter((c) => c.base !== g.name) });
  if (result.selection.size === 0) return false;
  api.transact({ key: "edit.paste", vars: { glyph: g.name } }, (tx) => tx.set(key, result.glyph));
  select(api, result.selection);
  return true;
}

function duplicate(api: StudioApi) {
  const key = glyphKey(api);
  const g = currentGlyph(api);
  const fragment = g ? copyFragment(g, sessionFor(api).selection) : null;
  if (!key || !g || !fragment) return;
  const result = pasteFragment(g, { ...fragment, anchors: [] }, 20, 20);
  if (result.selection.size === 0) return;
  api.transact({ key: "edit.duplicate", vars: { glyph: g.name } }, (tx) => tx.set(key, result.glyph));
  select(api, result.selection);
}

const typing = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

export function listenForPaste(api: StudioApi) {
  if (typeof window === "undefined") return;
  window.addEventListener("paste", (e) => {
    if (e.defaultPrevented || !editable(api) || typing(e.target) || document.querySelector('[aria-modal="true"]')) return;
    const text = sessionFor(api).clipboard ?? e.clipboardData?.getData("text/plain") ?? "";
    if (pasteText(api, text)) e.preventDefault();
  });
}

const hasSelection = (api: StudioApi) => editorActive(api) && sessionFor(api).selection.size > 0;
const hasPoints = (api: StudioApi) => editable(api) && pointCount(sessionFor(api).selection) > 0;

const combineCommand = (op: CombineOp, title: TKey): CommandContribution => ({ id: `glyphs.${op}`, title, enabled: canCombine, run: (api) => combine(api, op) });

export const outlineCommands: CommandContribution[] = [
  { id: "glyphs.remove-overlap", title: "command.removeOverlap", enabled: (api) => hasOutline(api) && api.outlines.available(), run: (api) => removeOverlap(api) },
  combineCommand("union", "command.union"),
  combineCommand("subtract", "command.subtract"),
  combineCommand("intersect", "command.intersect"),
  combineCommand("exclude", "command.exclude"),
  { id: "glyphs.correct-direction", title: "command.correctDirection", enabled: hasOutline, run: (api) => editOutline(api, "edit.correctDirection", correctDirections) },
  {
    id: "glyphs.reverse",
    title: "command.reverseContours",
    enabled: hasOutline,
    run: (api) => {
      const which = selectedContours(api);
      editOutline(api, "edit.reverseContours", (g) => ({ ...g, contours: g.contours.map((c, i) => (which === null || which.has(i) ? reverseContour(c) : c)) }));
    },
  },
  { id: "glyphs.flip-h", title: "command.flipHorizontal", enabled: hasOutline, run: (api) => editOutline(api, "edit.flipHorizontal", (g) => flipContours(g, selectedContours(api), "x")) },
  { id: "glyphs.flip-v", title: "command.flipVertical", enabled: hasOutline, run: (api) => editOutline(api, "edit.flipVertical", (g) => flipContours(g, selectedContours(api), "y")) },
  { id: "glyphs.toggle-smooth", title: "command.toggleSmooth", enabled: hasPoints, run: toggleSmoothSelection },
  { id: "glyphs.add-extremes", title: "command.addExtremes", enabled: hasOutline, run: (api) => editOutline(api, "edit.addExtremes", (g) => addExtremes(g, selectedContours(api)), false) },
  { id: "glyphs.round", title: "command.roundCoordinates", enabled: editable, run: (api) => editOutline(api, "edit.roundCoordinates", (g) => roundCoordinates(g, selectedContours(api))) },
  { id: "glyphs.tidy", title: "command.tidyPaths", enabled: hasOutline, run: (api) => editOutline(api, "edit.tidyPaths", (g) => tidyPaths(g, selectedContours(api)), false) },
  { id: "glyphs.copy", title: "command.copy", enabled: hasSelection, run: (api) => void copy(api) },
  { id: "glyphs.cut", title: "command.cut", enabled: (api) => hasSelection(api) && editable(api), run: cutSelection },
  { id: "glyphs.duplicate", title: "command.duplicate", enabled: (api) => hasSelection(api) && editable(api), run: duplicate },
];

export const outlineShortcuts: ShortcutContribution[] = [
  { id: "glyphs.copy.keys", command: "glyphs.copy", keys: "Mod+C" },
  { id: "glyphs.cut.keys", command: "glyphs.cut", keys: "Mod+X" },
  { id: "glyphs.duplicate.keys", command: "glyphs.duplicate", keys: "Mod+D" },
];
