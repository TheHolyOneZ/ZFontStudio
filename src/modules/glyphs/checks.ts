import { outlineIssues, type GlyphRecord, type Issue } from "../../core/api.ts";

const cache = new WeakMap<GlyphRecord, readonly Issue[]>();

export function issuesOf(g: GlyphRecord): readonly Issue[] {
  let hit = cache.get(g);
  if (!hit) {
    hit = outlineIssues(g);
    cache.set(g, hit);
  }
  return hit;
}
