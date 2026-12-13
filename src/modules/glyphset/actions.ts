import { addGlyphs, deleteGlyphs, duplicateGlyphs, glyphNames, isComposed, renameGlyph, ruleUses, type GlyphRecord, type PlannedGlyph, type ProjectRecord, type StudioApi } from "../../core/api.ts";
import { report } from "./state.ts";

const layerOf = (api: StudioApi) => (source: string) => api.glyphs.defaultLayer(source);

export function sourcesOf(api: StudioApi): readonly string[] {
  return api.document.get<ProjectRecord>(api.keys.project())?.sources ?? [];
}

export function currentSource(api: StudioApi): string | null {
  const sources = sourcesOf(api);
  const focus = api.glyph.get()?.source ?? api.master.get();
  return focus && sources.includes(focus) ? focus : (sources[0] ?? null);
}

export function encodedIn(api: StudioApi): Set<number> {
  const source = currentSource(api);
  const layer = source ? api.glyphs.defaultLayer(source) : null;
  const out = new Set<number>();
  if (!source || !layer) return out;
  for (const row of api.glyphs.ordered(source, layer)) for (const u of api.document.get<GlyphRecord>(api.keys.glyph(source, layer, row.name))?.unicodes ?? []) out.add(u);
  return out;
}

export function targets(api: StudioApi): readonly string[] {
  const picked = api.glyphSelection.get();
  const focus = api.glyph.get()?.glyph;
  if (api.view.get() === "glyphs.editor") return focus ? [focus] : [];
  return picked.length > 0 ? picked : focus ? [focus] : [];
}

export function focusOn(api: StudioApi, name: string) {
  const source = currentSource(api);
  const layer = source ? api.glyphs.defaultLayer(source) : null;
  if (!source || !layer) return;
  api.glyphSelection.set([name]);
  api.glyph.set({ source, layer, glyph: name });
}

export function add(api: StudioApi, plan: readonly PlannedGlyph[]) {
  if (plan.length === 0) return;
  api.transact({ key: "edit.addGlyphs", vars: { count: plan.length } }, (tx) => addGlyphs(api.document, tx, plan, layerOf(api), (source) => api.glyphs.metrics(source).unitsPerEm));
  const names = plan.map((g) => g.name);
  const source = currentSource(api);
  const layer = source ? api.glyphs.defaultLayer(source) : null;
  if (source && layer) api.glyph.set({ source, layer, glyph: names[0] });
  api.glyphSelection.set(names);
  report(api, null);
}

export function composable(plan: readonly PlannedGlyph[]): number {
  return plan.filter((g) => g.unicode !== null && isComposed(g.unicode)).length;
}

export function duplicate(api: StudioApi) {
  const names = targets(api);
  if (names.length === 0) return;
  let made: string[] = [];
  api.transact({ key: "edit.duplicateGlyphs", vars: { count: names.length } }, (tx) => {
    made = duplicateGlyphs(api.document, tx, names, glyphNames(api.document));
  });
  if (made.length > 0) {
    focusOn(api, made[0]);
    api.glyphSelection.set(made);
  }
}

export function remove(api: StudioApi) {
  const names = targets(api);
  if (names.length === 0) return;
  const source = currentSource(api);
  const layer = source ? api.glyphs.defaultLayer(source) : null;
  const rows = source && layer ? api.glyphs.ordered(source, layer).map((r) => r.name) : [];
  const first = rows.indexOf(names[0]);
  const gone = new Set(names);
  const next = rows.slice(first + 1).find((n) => !gone.has(n)) ?? rows.slice(0, Math.max(0, first)).reverse().find((n) => !gone.has(n)) ?? null;
  const rules = names.filter((n) => ruleUses(api.document, n));
  let decomposed = 0;
  api.transact({ key: "edit.deleteGlyphs", vars: { count: names.length } }, (tx) => {
    decomposed = deleteGlyphs(api.document, tx, names).decomposed;
  });
  if (source && layer && next) {
    api.glyph.set({ source, layer, glyph: next });
    api.glyphSelection.set([next]);
  } else {
    api.glyph.set(null);
    api.glyphSelection.set([]);
  }
  report(api, decomposed > 0 || rules.length > 0 ? { kind: "deleted", names, decomposed, rules } : null);
}

export function rename(api: StudioApi, from: string, to: string) {
  const rule = ruleUses(api.document, from);
  let result = { components: 0, features: 0 };
  const ref = api.glyph.get();
  if (ref?.glyph === from) api.glyph.set({ ...ref, glyph: to });
  api.transact({ key: "edit.renameGlyph", vars: { from, to } }, (tx) => {
    result = renameGlyph(api.document, tx, from, to);
  });
  api.glyphSelection.set(api.glyphSelection.get().map((n) => (n === from ? to : n)));
  report(api, result.components > 0 || result.features > 0 || rule ? { kind: "renamed", from, to, ...result, rule } : null);
}
