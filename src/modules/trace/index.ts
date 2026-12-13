import type { CanvasFrame, ModuleManifest, StudioApi } from "../../core/api.ts";
import { currentSession, placementOf, startTrace, traceState } from "./state.ts";
import { TraceBar } from "./TraceBar.tsx";

const GLYPH_VIEW = "glyphs.editor";
const IMAGE_TYPES = ["png", "jpg", "jpeg", "webp", "bmp", "gif"];

const canTrace = (api: StudioApi) => api.view.get() === GLYPH_VIEW && api.glyph.get() !== null;

function typing(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
}

const previews = new WeakMap<object, Path2D>();

function drawTrace(ctx: CanvasRenderingContext2D, api: StudioApi, frame: CanvasFrame) {
  const session = currentSession(api);
  if (!session) return;
  const place = placementOf(api, session);
  const vs = frame.scale;
  if (session.settings.showImage) {
    const left = frame.ox + place.x * vs;
    const top = frame.oy - (place.y + session.height * place.scale) * vs;
    ctx.globalAlpha = 0.42;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(session.image, left, top, session.width * place.scale * vs, session.height * place.scale * vs);
    ctx.globalAlpha = 1;
  }
  if (session.added !== null || session.preview.length === 0) return;
  let path = previews.get(session.preview);
  if (!path) {
    path = new Path2D();
    for (const c of session.preview) {
      const pts = c.points;
      const start = pts.findIndex((p) => p.type !== "offcurve");
      if (start < 0) continue;
      const seq = [...pts.slice(start), ...pts.slice(0, start)];
      path.moveTo(seq[0].x, seq[0].y);
      let buf: { x: number; y: number }[] = [];
      for (let i = 1; i <= seq.length; i++) {
        const p = seq[i % seq.length];
        if (p.type === "offcurve") {
          buf.push(p);
          continue;
        }
        if (buf.length === 2) path.bezierCurveTo(buf[0].x, buf[0].y, buf[1].x, buf[1].y, p.x, p.y);
        else path.lineTo(p.x, p.y);
        buf = [];
      }
      path.closePath();
    }
    previews.set(session.preview, path);
  }
  ctx.save();
  ctx.setTransform(ctx.getTransform().multiply(new DOMMatrix([vs, 0, 0, -vs, frame.ox, frame.oy])));
  ctx.lineWidth = 1.5 / vs;
  ctx.strokeStyle = frame.accent;
  ctx.stroke(path);
  ctx.restore();
}

const manifest: ModuleManifest = {
  id: "trace",
  name: "module.trace",
  modes: ["designer", "beginner"],
  activate(api) {
    if (typeof window === "undefined") return;
    window.addEventListener("paste", (e) => {
      if (!canTrace(api) || typing(e.target)) return;
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/") && f.type !== "image/svg+xml");
      if (!file) return;
      e.preventDefault();
      void startTrace(api, file).then((ok) => {
        if (ok) void api.commands.execute("glyphs.fit");
      });
    });
  },
  contributes: {
    commands: [
      {
        id: "trace.image",
        title: "command.traceImage",
        enabled: (api) => canTrace(api) && api.files.available(),
        run: async (api) => {
          const file = await api.files.openBinary(api.t("trace.pick"), IMAGE_TYPES);
          if (file && (await startTrace(api, new Blob([file.bytes as BlobPart])))) void api.commands.execute("glyphs.fit");
        },
      },
    ],
    notices: [{ id: "trace.bar", component: TraceBar, order: 2 }],
    canvasLayers: [
      {
        id: "trace.image",
        draw: drawTrace,
        subscribe: (api, listener) => traceState(api).signal.subscribe(listener),
        bounds: (api) => {
          const session = currentSession(api);
          if (!session) return null;
          const p = placementOf(api, session);
          return { xMin: p.x, yMin: p.y, xMax: p.x + session.width * p.scale, yMax: p.y + session.height * p.scale };
        },
      },
    ],
  },
};

export default manifest;
