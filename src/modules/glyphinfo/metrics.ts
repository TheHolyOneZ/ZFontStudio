import { applyMetricsKeys, type GlyphRecord, type MetricsProblem, type StudioApi, type TxWriter } from "../../core/api.ts";

export function applyKeysEverywhere(api: StudioApi, tx: TxWriter, names: readonly string[]): { changed: number; problems: MetricsProblem[] } {
  const project = api.project.current();
  let changed = 0;
  const problems: MetricsProblem[] = [];
  for (const sid of project?.sources ?? []) {
    const layer = api.glyphs.defaultLayer(sid);
    if (!layer) continue;
    const lookup = (n: string) => tx.get<GlyphRecord>(api.keys.glyph(sid, layer, n));
    const result = applyMetricsKeys(names, lookup);
    for (const [name, g] of result.updates) {
      tx.set(api.keys.glyph(sid, layer, name), g);
      changed++;
    }
    for (const p of result.problems) if (!problems.some((q) => q.glyph === p.glyph && q.side === p.side)) problems.push(p);
  }
  return { changed, problems };
}

export function keyTargets(api: StudioApi): string[] {
  const selection = api.glyphSelection.get();
  if (selection.length > 0) return [...selection];
  const project = api.project.current();
  const sid = api.master.get() ?? project?.sources[0];
  const layer = sid ? api.glyphs.defaultLayer(sid) : null;
  return sid && layer ? api.glyphs.ordered(sid, layer).map((r) => r.name) : [];
}
