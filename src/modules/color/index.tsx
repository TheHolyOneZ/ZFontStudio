import type { CanvasFrame, GlyphRecord, ModuleManifest, StudioApi } from "../../core/api.ts";
import { glyphPath } from "../../ui/glyphPath.ts";
import { ColorPanel } from "./ColorPanel.tsx";
import { makeColorFont } from "./edit.ts";

const GLYPH_VIEW = "glyphs.editor";
const hasProject = (api: StudioApi) => !!api.project.current();
const firstSource = (api: StudioApi) => api.glyph.get()?.source ?? api.project.current()?.sources[0] ?? null;
const isColor = (api: StudioApi) => {
  const sid = firstSource(api);
  return !!sid && api.color.isColorFont(sid);
};

function drawLayers(ctx: CanvasRenderingContext2D, api: StudioApi, frame: CanvasFrame) {
  const layers = api.color.layers(frame.glyph.source, frame.glyph.glyph);
  if (!layers) return;
  const lookup = api.glyphs.lookup(frame.glyph.source, frame.glyph.layer);
  ctx.save();
  ctx.setTransform(ctx.getTransform().multiply(new DOMMatrix([frame.scale, 0, 0, -frame.scale, frame.ox, frame.oy])));
  ctx.globalAlpha = 0.9;
  for (const l of layers) {
    const part = lookup(l.glyph) as GlyphRecord | undefined;
    if (!part) continue;
    ctx.fillStyle = l.css ?? frame.ink;
    ctx.fill(glyphPath(part, lookup).path, "nonzero");
  }
  ctx.restore();
}

const manifest: ModuleManifest = {
  id: "color",
  name: "module.color",
  modes: ["designer"],
  contributes: {
    panels: [{ id: "color.panel", title: "panel.color", slot: "right", component: ColorPanel, views: [GLYPH_VIEW], when: (api) => hasProject(api) && isColor(api), order: 5 }],
    commands: [
      {
        id: "color.make",
        title: "command.makeColor",
        enabled: (api) => hasProject(api) && !isColor(api),
        run: (api) => {
          makeColorFont(api);
          api.view.set(GLYPH_VIEW);
        },
      },
    ],
    canvasLayers: [{ id: "color.layers", draw: drawLayers, subscribe: (api, listener) => api.document.subscribe(listener) }],
  },
};

export default manifest;
