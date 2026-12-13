import type { StudioApi } from "../../core/api.ts";

const DRAWN = ["glyphs.nodes", "glyphs.handles", "glyphs.anchors"] as const;
const EDGES = [...DRAWN, "glyphs.checks"] as const;

export const edgesShown = (api: StudioApi) => DRAWN.some((id) => api.settings.get<boolean>(id));

export function toggleEdges(api: StudioApi) {
  if (edgesShown(api)) {
    api.settings.set("glyphs.edges-kept", EDGES.filter((id) => api.settings.get<boolean>(id)).join(" "));
    for (const id of EDGES) api.settings.set(id, false);
    return;
  }
  const kept = api.settings.get<string>("glyphs.edges-kept").split(" ");
  const back = DRAWN.some((id) => kept.includes(id)) ? EDGES.filter((id) => kept.includes(id)) : EDGES;
  for (const id of back) api.settings.set(id, true);
}
