import { useEffect, useRef, useSyncExternalStore } from "react";
import {
  componentBounds,
  contourBounds,
  correctDirections,
  cubicToQuadratic,
  dragTunni,
  glyphChar,
  insertPoint,
  nearestOutline,
  snap,
  toggleSmooth,
  tunniLines,
  type Box as FontBox,
  type CanvasPointer,
  type CanvasToolContext,
  type CanvasToolHandlers,
  type Gesture,
  type GlyphRecord,
  type Guideline,
  type InfoRecord,
  type OutlineHit,
  type SlotProps,
  type SnapTargets,
  type StudioApi,
  type TunniLine,
  dashedLib,
} from "../../core/api.ts";
import { drawGuides, drawSnapLines, drawTunni, fontGuides, guidesValue, movedGuide, nearestGuide, snapTargets } from "./extras.ts";
import { writeFontGuides } from "./index.tsx";
import { issuesOf } from "./checks.ts";
import {
  alignedWith,
  anchorId,
  anchorOf,
  componentId,
  constrainAngle,
  isOn,
  itemsOf,
  nearestAnchor,
  pointCount,
  expandSelection,
  moveSelection,
  nearestPoint,
  parseRef,
  penAdd,
  penClose,
  penContinue,
  penDrag,
  penFinish,
  penStart,
  pointsInRect,
  refId,
  selectContour,
  startsContour,
  type PenState,
} from "./geometry.ts";
import { neighboursOf, savedContext, zonesOf } from "./context.ts";
import { isLocked, layersOf, masksOf } from "./layers.ts";
import { toggleSmoothSelection } from "./outline.ts";
import { drawRulers, RULER_PX, rulerHit } from "./rulers.ts";
import { componentPath, componentsPath, GlyphCanvas, glyphFull, readTheme, type Lookup, type Scene, type Theme } from "./renderer.ts";
import { currentGlyph, glyphKey, PEN_TOOL, sessionFor, type EditorSession } from "./session.ts";
import { fit, pan, toFont, toScreen, union, zoomAt, type Box, type Viewport } from "./view.ts";

type Interaction =
  | { kind: "idle" }
  | { kind: "pan"; last: [number, number] }
  | { kind: "drag"; origin: [number, number]; screen: [number, number]; original: GlyphRecord; gesture: Gesture | null; live: Set<number>; count: number; grip: [number, number] | null; targets: SnapTargets | null; hinge: [number, number] | null }
  | { kind: "marquee"; start: [number, number]; now: [number, number]; base: Set<string>; boxes: (FontBox | null)[] }
  | { kind: "pen"; gesture: Gesture; screen: [number, number]; glyph: GlyphRecord; pen: PenState; dragging: boolean }
  | { kind: "guide"; scope: "glyph" | "font"; index: number; origin: [number, number]; screen: [number, number]; list: readonly Guideline[]; gesture: Gesture | null }
  | { kind: "ruler"; axis: "x" | "y"; guide: { x?: number; y?: number; angle?: number } }
  | { kind: "tunni"; line: TunniLine; original: GlyphRecord; gesture: Gesture | null }
  | { kind: "tool"; handlers: CanvasToolHandlers; ctx: CanvasToolContext };

const HIT_PX = 7;
const EDGE_PX = 5;
const SNAP_PX = 6;

function targetsFor(api: StudioApi, g: GlyphRecord, exclude: ReadonlySet<string>): SnapTargets | null {
  const ref = api.glyph.get();
  if (!ref || !api.settings.get<boolean>("glyphs.snap")) return null;
  const t = snapTargets(api, g, ref.source, exclude);
  const zones = zonesOf(api, ref.source).flat();
  const below = masksOf(api).flatMap((m) => m.contours.flatMap((c) => c.points.filter((p) => p.type !== "offcurve").map((p) => [p.x, p.y] as const)));
  const layer = api.glyphs.defaultLayer(ref.source);
  const lookup = layer ? api.glyphs.lookup(ref.source, layer) : null;
  const ctxText = savedContext(api);
  const beside = neighboursOf(api, g, ctxText.before, ctxText.after).flatMap((n) => {
    const other = n.name === g.name ? g : lookup?.(n.name);
    return (other?.contours ?? []).flatMap((c) => c.points.filter((p) => p.type !== "offcurve").map((p) => [p.x + n.x, p.y] as const));
  });
  return { ...t, ys: [...t.ys, ...zones], points: [...t.points, ...below, ...beside] };
}

function pointer(e: { shiftKey: boolean; altKey: boolean }, x: number, y: number): CanvasPointer {
  return { x, y, shift: e.shiftKey, alt: e.altKey };
}

let probe: CanvasRenderingContext2D | null = null;

function componentAt(g: GlyphRecord, lookup: Lookup, x: number, y: number): number | null {
  if (g.components.length === 0) return null;
  probe ??= document.createElement("canvas").getContext("2d");
  if (!probe) return null;
  for (let i = g.components.length - 1; i >= 0; i--) {
    if (probe.isPointInPath(componentPath(g.components[i], lookup), x, y, "nonzero")) return i;
  }
  return null;
}

export function glyphBox(api: StudioApi, g: GlyphRecord, source: string, layer: string): Box {
  const m = api.glyphs.metrics(source);
  let box: Box | null = { xMin: Math.min(0, g.width), yMin: m.descender, xMax: Math.max(g.width, 1), yMax: m.ascender };
  for (const c of g.contours) {
    const b = contourBounds(c);
    if (b) box = union(box, { xMin: b[0], yMin: b[1], xMax: b[2], yMax: b[3] });
  }
  const full = api.glyphs.bounds(source, layer, g.name);
  if (full) box = union(box, full);
  for (const a of g.anchors) box = union(box, { xMin: a.x, yMin: a.y, xMax: a.x, yMax: a.y });
  for (const layer of api.canvasLayers()) box = union(box, layer.bounds?.(api) ?? null);
  return box!;
}

export function fitView(api: StudioApi, s: EditorSession, width: number, height: number) {
  const g = currentGlyph(api);
  const ref = api.glyph.get();
  if (!g || !ref || width <= 0 || height <= 0) return;
  s.view = fit(width, height, glyphBox(api, g, ref.source, ref.layer));
  s.viewFor = glyphKey(api);
}

function lookupFor(api: StudioApi): Lookup {
  const ref = api.glyph.get();
  return (name) => {
    if (!ref) return undefined;
    return api.document.get<GlyphRecord>(api.keys.glyph(ref.source, ref.layer, name));
  };
}

function referenceOf(g: GlyphRecord): string | null {
  if (g.components.length > 0 || g.unicodes.length === 0) return null;
  const c = glyphChar(g.unicodes[0]);
  return c && !c.startsWith("◌") && c.trim() ? c : null;
}

export function GlyphEditor({ api }: SlotProps) {
  const session = sessionFor(api);
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<GlyphCanvas | null>(null);
  const interaction = useRef<Interaction>({ kind: "idle" });
  const frame = useRef<{ back: boolean; fill: boolean; base: boolean; overlay: boolean; id: number }>({ back: false, fill: false, base: false, overlay: false, id: 0 });
  const themeRef = useRef<Theme | null>(null);
  const spaceDown = useRef(false);
  const ownChange = useRef(false);
  const penRightClick = useRef(false);
  const shownGlyph = useRef("");
  const key = useSyncExternalStore(api.glyph.subscribe, () => glyphKey(api));
  const fill = useSyncExternalStore(api.settings.subscribe, () => api.settings.get<boolean>("glyphs.fill"));
  const tool = useSyncExternalStore(api.tool.subscribe, () => api.tool.get());

  useEffect(() => {
    session.mounted++;
    session.notify();
    const host = hostRef.current!;
    const canvas = new GlyphCanvas(host);
    canvasRef.current = canvas;
    const ro = new ResizeObserver(() => {
      const r = host.getBoundingClientRect();
      canvas.resize(r.width, r.height, window.devicePixelRatio || 1);
      session.size = [r.width, r.height];
      if (!session.view || session.viewFor !== glyphKey(api)) fitView(api, session, r.width, r.height);
      request("all");
    });
    ro.observe(host);
    return () => {
      ro.disconnect();
      canvas.destroy();
      canvasRef.current = null;
      cancelAnimationFrame(frame.current.id);
      frame.current.id = 0;
      session.mounted--;
      session.notify();
    };
  }, [api]);

  useEffect(() => api.tool.subscribe(() => api.settings.set("glyphs.preview", false)), [api]);

  function scene(): Scene | null {
    const g = currentGlyph(api);
    const ref = api.glyph.get();
    if (!g || !ref) return null;
    const lookup = lookupFor(api);
    const base = api.glyphs.defaultLayer(ref.source);
    const others = base ? api.glyphs.lookup(ref.source, base) : lookup;
    const ctxText = savedContext(api);
    return {
      glyph: g,
      metrics: api.glyphs.metrics(ref.source),
      labelInset: api.settings.get<boolean>("glyphs.rulers") !== false ? RULER_PX : 0,
      components: componentsPath(g, lookup),
      fill: api.settings.get<boolean>("glyphs.fill"),
      masks: masksOf(api).map((m) => glyphFull(m, lookup)),
      neighbours: neighboursOf(api, g, ctxText.before, ctxText.after).flatMap((n) => {
        const other = n.name === g.name ? g : others(n.name);
        return other ? [{ path: glyphFull(other, others), x: n.x }] : [];
      }),
      zones: zonesOf(api, ref.source),
      nodes: api.settings.get<boolean>("glyphs.nodes"),
      handles: api.settings.get<boolean>("glyphs.handles"),
      anchors: api.settings.get<boolean>("glyphs.anchors"),
      outline:
        api.settings.get<boolean>("glyphs.nodes") ||
        api.settings.get<boolean>("glyphs.handles") ||
        api.settings.get<boolean>("glyphs.anchors"),
      preview: api.settings.get<boolean>("glyphs.preview"),
      reference: api.settings.get<string>("core.mode") === "beginner" && api.settings.get<boolean>("glyphs.guide-letter") && session.sketching === glyphKey(api) ? referenceOf(g) : null,
      labels: {
        ascender: api.t("editor.metric.ascender"),
        capHeight: api.t("editor.metric.capHeight"),
        xHeight: api.t("editor.metric.xHeight"),
        baseline: api.t("editor.metric.baseline"),
        descender: api.t("editor.metric.descender"),
      },
    };
  }

  function draw() {
    const f = frame.current;
    f.id = 0;
    const canvas = canvasRef.current;
    const sc = scene();
    const v = session.view;
    if (!canvas) return;
    if (f.base || !themeRef.current) themeRef.current = readTheme(hostRef.current!);
    const theme = themeRef.current;
    if (!sc || !v) {
      for (const c of canvas.layers()) c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
      f.back = f.fill = f.base = f.overlay = false;
      return;
    }
    const ref = api.glyph.get();
    if (f.back && ref) canvas.drawBack(api.canvasLayers(), api, { glyph: ref, record: sc.glyph, scale: v.scale, ox: v.ox, oy: v.oy, accent: theme.accent, ink: theme.ink });
    const it = interaction.current;
    const live = it.kind === "drag" && it.gesture ? it.live : new Set<number>();
    if (f.fill) canvas.drawFill(sc, v, theme);
    if (f.base && ref) {
      canvas.drawBase(sc, v, theme, live);
      const bctx = canvas.base.getContext("2d")!;
      bctx.setTransform(canvas.dpr, 0, 0, canvas.dpr, 0, 0);
      if (!sc.preview && api.settings.get<boolean>("glyphs.guides") !== false) drawGuides(bctx, v, sc.glyph.guidelines, fontGuides(api, ref.source), theme, canvas.width, canvas.height, null);
      if (it.kind === "ruler") drawGuides(bctx, v, [it.guide], [], theme, canvas.width, canvas.height, null);
    }
    if (sc.preview) {
      const top = canvas.overlay.getContext("2d")!;
      top.setTransform(1, 0, 0, 1, 0, 0);
      top.clearRect(0, 0, canvas.overlay.width, canvas.overlay.height);
      if (api.settings.get<boolean>("glyphs.rulers") !== false) {
        top.setTransform(canvas.dpr, 0, 0, canvas.dpr, 0, 0);
        drawRulers(top, v, session.size[0], session.size[1], session.cursor, theme);
        top.setTransform(1, 0, 0, 1, 0, 0);
      }
    } else if (f.overlay || f.base) {
      const pen = session.pen;
      const penContour = pen ? sc.glyph.contours[pen.contour] : undefined;
      const last = penContour ? [...penContour.points].reverse().find((p) => p.type !== "offcurve") : undefined;
      const penFrom = it.kind !== "pen" && last && session.cursor && api.tool.get() === PEN_TOOL ? ([last.x, last.y] as const) : null;
      const marquee = it.kind === "marquee" ? ([it.start[0], it.start[1], it.now[0], it.now[1]] as const) : null;
      canvas.drawOverlay(sc, v, theme, {
        selection: session.selection,
        live,
        marquee,
        hover: it.kind === "idle" ? session.hover : null,
        penFrom,
        penTo: penFrom ? session.cursor : null,
        issues: it.kind === "idle" && api.settings.get<boolean>("glyphs.checks") ? issuesOf(sc.glyph) : [],
        anchors: itemsOf(session.selection, "a"),
        components: [...itemsOf(session.selection, "k")].flatMap((i) => (sc.glyph.components[i] ? [componentPath(sc.glyph.components[i], lookupFor(api))] : [])),
      });
      const octx = canvas.overlay.getContext("2d")!;
      octx.save();
      octx.setTransform(canvas.dpr, 0, 0, canvas.dpr, 0, 0);
      if (api.settings.get<boolean>("glyphs.tunni") && (it.kind === "idle" || it.kind === "tunni")) drawTunni(octx, v, sc.glyph, theme);
      if (session.snapLines) drawSnapLines(octx, v, session.snapLines, theme, canvas.width, canvas.height);
      const custom = api.canvasTool();
      if (custom?.draw) {
        const view = v;
        custom.draw(octx, { scale: view.scale, width: canvas.width, height: canvas.height, accent: theme.accent, ink: theme.ink, font: theme.font, glyph: sc.glyph, toScreen: (x, y) => toScreen(view, x, y) });
      }
      if (api.settings.get<boolean>("glyphs.rulers") !== false) drawRulers(octx, v, session.size[0], session.size[1], session.cursor, theme);
      octx.restore();
    }
    f.back = f.fill = f.base = f.overlay = false;
  }

  function request(part: "all" | "back" | "fill" | "overlay" | "drag") {
    const f = frame.current;
    if (part === "all") f.back = f.fill = f.base = f.overlay = true;
    else if (part === "back") f.back = true;
    else if (part === "fill") f.fill = true;
    else if (part === "drag") f.fill = f.overlay = true;
    else f.overlay = true;
    if (!f.id) f.id = requestAnimationFrame(draw);
  }

  useEffect(() => {
    finishPen();
    session.selection = new Set();
    session.guide = null;
    session.hover = null;
    const opened = currentGlyph(api);
    session.sketching = key && opened && opened.contours.length === 0 && opened.components.length === 0 ? key : null;
    api.canvasTool()?.reset?.();
    const host = hostRef.current;
    const shown = api.glyph.get();
    const same = shown !== null && shownGlyph.current === `${shown.source}/${shown.glyph}`;
    shownGlyph.current = shown ? `${shown.source}/${shown.glyph}` : "";
    if (host && !(same && session.view)) {
      const r = host.getBoundingClientRect();
      fitView(api, session, r.width, r.height);
    } else session.viewFor = key;
    session.notify();
    request("all");
    if (!key) return;
    const at = api.glyph.get();
    const extra = at ? [api.document.subscribeKey(api.keys.info(at.source), () => request("all")), api.document.subscribeKey(api.keys.lib(at.source), () => request("all")), ...layersOf(api, at.source).filter((l) => l !== at.layer).map((l) => api.document.subscribeKey(api.keys.glyph(at.source, l, at.glyph), () => request("all")))] : [];
    const off = api.document.subscribeKey(key, () => {
      const g = currentGlyph(api);
      if (!ownChange.current) {
        session.pen = null;
        session.penKey = null;
        if (g) session.selection = new Set([...session.selection].filter((id) => {
          const { contour, point } = parseRef(id);
          return g.contours[contour]?.points[point] !== undefined;
        }));
      }
      const it = interaction.current;
      request(it.kind === "drag" && it.gesture ? "drag" : "all");
    });
    return () => {
      off();
      for (const o of extra) o();
    };
  }, [key]);

  useEffect(() => {
    let lastFits = session.fitRequests;
    let lastView = session.view;
    let lastSelection = session.selection;
    let lastMasks = session.masks;
    const off = session.subscribe(() => {
      if (session.fitRequests !== lastFits) {
        lastFits = session.fitRequests;
        const r = hostRef.current?.getBoundingClientRect();
        if (r) fitView(api, session, r.width, r.height);
      }
      if (session.view !== lastView) {
        lastView = session.view;
        lastSelection = session.selection;
        request("all");
      } else if (session.masks !== lastMasks) {
        lastMasks = session.masks;
        request("all");
      } else if (session.selection !== lastSelection) {
        lastSelection = session.selection;
        request("overlay");
      }
    });
    const offSettings = api.settings.subscribe(() => request("all"));
    const offLayers = api.canvasLayers().map((layer) => layer.subscribe?.(api, () => request("back")) ?? (() => {}));
    return () => {
      off();
      offSettings();
      for (const offLayer of offLayers) offLayer();
    };
  }, [api]);

  useEffect(() => {
    if (tool !== PEN_TOOL) finishPen();
    const active = api.canvasTool();
    return () => active?.reset?.();
  }, [tool]);

  useEffect(() => {
    request("overlay");
  }, [tool, fill]);

  function setGlyph(g: GlyphRecord) {
    const k = glyphKey(api);
    const it = interaction.current;
    const gesture = it.kind === "pen" || it.kind === "drag" || it.kind === "tunni" ? it.gesture : null;
    if (!k || !gesture) return;
    ownChange.current = true;
    try {
      gesture.update((tx) => tx.set(k, g));
    } finally {
      ownChange.current = false;
    }
  }

  function finishPen() {
    const pen = session.pen;
    const k = session.penKey;
    session.pen = null;
    session.penKey = null;
    const g = k ? api.document.get<GlyphRecord>(k) : undefined;
    if (!pen || !k || !g) return;
    let next = penFinish(g, pen);
    if (next === g && api.settings.get<boolean>("glyphs.quadratic") && g.contours[pen.contour]) next = quadraticContour(g, pen.contour);
    if (next !== g) {
      ownChange.current = true;
      api.transact({ key: "edit.drawContour" }, (tx) => tx.set(k, next));
      ownChange.current = false;
    }
  }

  function quadraticContour(g: GlyphRecord, index: number): GlyphRecord {
    const c = g.contours[index];
    if (!c || !c.points.some((p) => p.type === "curve")) return g;
    const contours = g.contours.slice();
    contours[index] = cubicToQuadratic(c);
    return { ...g, contours };
  }

  function writeGuide(it: Extract<Interaction, { kind: "guide" }>, guide: Guideline) {
    const ref = api.glyph.get();
    const k = glyphKey(api);
    if (!ref || !k || !it.gesture) return;
    const list = it.list.slice();
    list[it.index] = guide;
    ownChange.current = true;
    try {
      it.gesture.update((tx) => {
        if (it.scope === "glyph") {
          const g = tx.get<GlyphRecord>(k);
          if (g) tx.set(k, { ...g, guidelines: list });
        } else {
          const ik = api.keys.info(ref.source);
          const info = tx.get<InfoRecord>(ik) ?? { kind: "info", fields: {} };
          tx.set(ik, { ...info, fields: { ...info.fields, guidelines: guidesValue(list) } });
        }
      });
    } finally {
      ownChange.current = false;
    }
  }

  function toolDown(handlers: CanvasToolHandlers, g: GlyphRecord, v: Viewport, fx: number, fy: number, e: React.PointerEvent) {
    const k = glyphKey(api);
    if (!k) return;
    let gesture: Gesture | null = null;
    const targets = targetsFor(api, g, new Set());
    const ctx: CanvasToolContext = {
      api,
      glyph: g,
      key: k,
      scale: v.scale,
      begin(label) {
        if (!isLocked(api)) gesture ??= api.gesture(label);
      },
      update(record) {
        if (!gesture) return;
        const active = gesture;
        ownChange.current = true;
        try {
          active.update((tx) => tx.set(k, record));
        } finally {
          ownChange.current = false;
        }
      },
      commit() {
        gesture?.commit();
        gesture = null;
      },
      cancel() {
        gesture?.cancel();
        gesture = null;
      },
      redraw: () => request("overlay"),
      snap(x, y) {
        if (!targets) return [x, y];
        const r = snap(x, y, targets, SNAP_PX / v.scale);
        return [r.x, r.y];
      },
    };
    interaction.current = { kind: "tool", handlers, ctx };
    handlers.down(ctx, pointer(e, fx, fy));
  }

  function local(e: { clientX: number; clientY: number }): [number, number] {
    const r = hostRef.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    penRightClick.current = false;
    const host = hostRef.current!;
    const v = session.view;
    const g = currentGlyph(api);
    if (!v || !g) return;
    host.setPointerCapture(e.pointerId);
    const s = local(e);
    if (e.button === 0 && !spaceDown.current && api.settings.get<boolean>("glyphs.preview")) api.settings.set("glyphs.preview", false);
    if (e.button === 1 || spaceDown.current) {
      interaction.current = { kind: "pan", last: s };
      host.dataset.panning = "true";
      return;
    }
    if (e.button === 0 && api.settings.get<boolean>("glyphs.rulers") !== false) {
      const strip = rulerHit(s[0], s[1]);
      if (strip) {
        const [rx, ry] = toFont(v, s[0], s[1]);
        interaction.current = { kind: "ruler", axis: strip, guide: strip === "x" ? { y: ry } : { x: rx } };
        request("all");
        return;
      }
    }
    if (e.button === 2 && session.pen) {
      e.preventDefault();
      penRightClick.current = true;
      finishPen();
      return;
    }
    if (e.button !== 0) return;
    const [fx, fy] = toFont(v, s[0], s[1]);
    const custom = api.canvasTool();
    if (custom) return toolDown(custom, g, v, fx, fy, e);
    const locked = isLocked(api);
    if (api.tool.get() === PEN_TOOL) return locked ? undefined : penDown(g, fx, fy, s, v);
    if (session.guide) {
      session.guide = null;
      request("all");
    }
    const hit = nearestPoint(g, fx, fy, HIT_PX / v.scale);
    if (hit) {
      const id = refId(hit.contour, hit.point);
      if (e.detail >= 2 && !locked) {
        const key = glyphKey(api);
        const next = toggleSmooth(g, [hit]);
        if (key && next !== g) api.transact({ key: "edit.toggleSmooth", vars: { glyph: g.name } }, (tx) => tx.set(key, next));
        return;
      }
      if (e.shiftKey) {
        const next = new Set(session.selection);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        session.selection = next;
      } else if (!session.selection.has(id)) session.selection = new Set([id]);
      session.notify();
      if (!session.selection.has(id)) return;
      const moving = expandSelection(g, session.selection);
      const live = new Set([...moving].map((x) => parseRef(x).contour));
      if (locked) return;
      const c = g.contours[hit.contour];
      const p = c.points[hit.point];
      const at = !isOn(p) && session.selection.size === 1 ? anchorOf(c, hit.point) : null;
      const t = targetsFor(api, g, moving);
      const near = alignedWith(g, hit);
      const targets = t && session.selection.size === 1 ? { ...t, xs: [...t.xs, ...near.xs], ys: [...t.ys, ...near.ys] } : t;
      interaction.current = { kind: "drag", origin: [fx, fy], screen: s, original: g, gesture: null, live, count: session.selection.size, grip: [p.x, p.y], targets, hinge: at !== null ? [c.points[at].x, c.points[at].y] : null };
      return;
    }
    if (api.settings.get<boolean>("glyphs.tunni") && !locked) {
      const line = tunniLines(g).find((l) => Math.hypot(l.t[0] - fx, l.t[1] - fy) <= HIT_PX / v.scale);
      if (line) {
        interaction.current = { kind: "tunni", line, original: g, gesture: null };
        return;
      }
    }
    const lookup = lookupFor(api);
    const anchor = nearestAnchor(g, fx, fy, HIT_PX / v.scale);
    const edge = anchor === null ? nearestOutline(g, fx, fy, EDGE_PX / v.scale) : null;
    if (edge) {
      if (e.altKey && !locked) {
        addPoint(g, edge);
        return;
      }
      if (e.detail >= 2) {
        session.selection = new Set(selectContour(g, edge.contour));
        session.notify();
        return;
      }
      const ends = [refId(edge.contour, edge.start), refId(edge.contour, edge.end)];
      const all = ends.every((id) => session.selection.has(id));
      if (e.shiftKey) session.selection = new Set(all ? [...session.selection].filter((id) => !ends.includes(id)) : [...session.selection, ...ends]);
      else if (!all) session.selection = new Set(ends);
      session.notify();
      if (locked || !ends.every((id) => session.selection.has(id))) return;
      const moving = expandSelection(g, session.selection);
      const p = g.contours[edge.contour].points[edge.end];
      const live = new Set([...moving].map((x) => parseRef(x).contour).filter((c) => Number.isInteger(c)));
      interaction.current = { kind: "drag", origin: [fx, fy], screen: s, original: g, gesture: null, live, count: pointCount(session.selection), grip: [p.x, p.y], targets: targetsFor(api, g, moving), hinge: null };
      return;
    }
    const comp = anchor === null ? componentAt(g, lookup, fx, fy) : null;
    const item = anchor !== null ? anchorId(anchor) : comp !== null ? componentId(comp) : null;
    if (item) {
      if (comp !== null && e.detail >= 2) {
        const ref = api.glyph.get();
        const target = g.components[comp].base;
        if (ref && lookup(target)) api.glyph.set({ ...ref, glyph: target });
        return;
      }
      if (e.shiftKey) {
        const next = new Set(session.selection);
        if (next.has(item)) next.delete(item);
        else next.add(item);
        session.selection = next;
      } else if (!session.selection.has(item)) session.selection = new Set([item]);
      session.notify();
      if (locked || !session.selection.has(item)) return;
      const moving = expandSelection(g, session.selection);
      const live = new Set([...moving].map((x) => parseRef(x).contour).filter((c) => Number.isInteger(c)));
      const a = anchor !== null ? g.anchors[anchor] : null;
      interaction.current = { kind: "drag", origin: [fx, fy], screen: s, original: g, gesture: null, live, count: session.selection.size, grip: a ? [a.x, a.y] : null, targets: a ? targetsFor(api, g, moving) : null, hinge: null };
      request("overlay");
      return;
    }
    const ref = api.glyph.get();
    if (ref) {
      const tol = HIT_PX / v.scale;
      const font = fontGuides(api, ref.source);
      const gi = nearestGuide(g.guidelines, fx, fy, tol);
      const fi = gi === null ? nearestGuide(font, fx, fy, tol) : null;
      if (gi !== null || fi !== null) {
        const scope = gi !== null ? "glyph" : "font";
        const index = (gi ?? fi)!;
        session.guide = { scope, index };
        if (!e.shiftKey) session.selection = new Set();
        session.notify();
        interaction.current = { kind: "guide", scope, index, origin: [fx, fy], screen: s, list: scope === "glyph" ? g.guidelines : font, gesture: null };
        request("all");
        return;
      }
    }
    const base = e.shiftKey ? new Set(session.selection) : new Set<string>();
    if (!e.shiftKey && session.selection.size > 0) {
      session.selection = new Set();
      session.notify();
    }
    interaction.current = { kind: "marquee", start: s, now: s, base, boxes: g.components.map((c) => componentBounds(c, lookup)) };
  }

  function addPoint(g: GlyphRecord, at: OutlineHit) {
    const key = glyphKey(api);
    const added = insertPoint(g, at);
    if (!key || !added) return;
    ownChange.current = true;
    api.transact({ key: "edit.insertPoint", vars: { glyph: g.name } }, (tx) => tx.set(key, added.glyph));
    ownChange.current = false;
    session.selection = new Set([refId(added.contour, added.point)]);
    session.notify();
    request("all");
  }

  function penDown(g: GlyphRecord, fx: number, fy: number, s: [number, number], v: Viewport) {
    const targets = targetsFor(api, g, new Set());
    const snapped = targets ? snap(fx, fy, targets, SNAP_PX / v.scale) : null;
    const x = Math.round(snapped ? snapped.x : fx);
    const y = Math.round(snapped ? snapped.y : fy);
    const pen = session.pen && g.contours[session.pen.contour] ? session.pen : null;
    if (pen && startsContour(g, pen, fx, fy, HIT_PX / v.scale)) {
      let closed = penClose(g, pen);
      if (api.settings.get<boolean>("glyphs.quadratic")) closed = quadraticContour(closed, pen.contour);
      const turned = correctDirections(closed).contours[pen.contour];
      closed = { ...closed, contours: closed.contours.map((c, i) => (i === pen.contour ? turned : c)) };
      session.pen = null;
      session.penKey = null;
      const k = glyphKey(api)!;
      ownChange.current = true;
      api.transact({ key: "edit.closeContour" }, (tx) => tx.set(k, closed));
      ownChange.current = false;
      session.notify();
      return;
    }
    if (!pen) {
      const end = nearestPoint(g, fx, fy, HIT_PX / v.scale);
      const resumed = end ? penContinue(g, end) : null;
      if (resumed) {
        const k = glyphKey(api);
        if (k && resumed.glyph !== g) {
          ownChange.current = true;
          api.transact({ key: "edit.reverseContours", vars: { glyph: g.name } }, (tx) => tx.set(k, resumed.glyph));
          ownChange.current = false;
        }
        session.pen = resumed.pen;
        session.penKey = k;
        session.notify();
        request("all");
        return;
      }
      const edge = end ? null : nearestOutline(g, fx, fy, EDGE_PX / v.scale);
      if (edge) {
        addPoint(g, edge);
        return;
      }
    }
    const gesture = api.gesture({ key: pen ? "edit.addPoint" : "edit.drawContour" });
    const result = pen ? penAdd(g, pen, x, y) : penStart(g, x, y);
    interaction.current = { kind: "pen", gesture, screen: s, glyph: result.glyph, pen: result.pen, dragging: false };
    session.pen = result.pen;
    session.penKey = glyphKey(api);
    setGlyph(result.glyph);
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const v = session.view;
    const g = currentGlyph(api);
    if (!v) return;
    const s = local(e);
    const [fx, fy] = toFont(v, s[0], s[1]);
    session.cursor = [Math.round(fx), Math.round(fy)];
    if (interaction.current.kind === "idle" && api.settings.get<boolean>("glyphs.rulers") !== false) request("overlay");
    const it = interaction.current;
    if (it.kind === "pan") {
      session.view = pan(v, s[0] - it.last[0], s[1] - it.last[1]);
      it.last = s;
      request("all");
    } else if (it.kind === "ruler") {
      const [rx, ry] = toFont(v, s[0], s[1]);
      it.guide = it.axis === "x" ? { y: ry } : { x: rx };
      request("all");
    } else if (it.kind === "drag") {
      if (!it.gesture && Math.hypot(s[0] - it.screen[0], s[1] - it.screen[1]) < 3) return;
      if (!it.gesture) {
        const points = pointCount(session.selection);
        it.gesture = api.gesture(points === session.selection.size ? { key: "edit.move", vars: { count: it.count } } : { key: "edit.moveSelection" });
        request("all");
      }
      let dx = fx - it.origin[0];
      let dy = fy - it.origin[1];
      if (e.shiftKey && it.hinge && it.grip) {
        const [hx, hy] = constrainAngle(it.hinge[0], it.hinge[1], it.grip[0] + dx, it.grip[1] + dy);
        session.snapLines = null;
        setGlyph(moveSelection(it.original, session.selection, hx - it.grip[0], hy - it.grip[1]));
        session.notify();
        return;
      }
      const lockY = e.shiftKey && Math.abs(dx) >= Math.abs(dy);
      const lockX = e.shiftKey && !lockY;
      if (lockY) dy = 0;
      if (lockX) dx = 0;
      session.snapLines = null;
      if (it.grip && it.targets) {
        const r = snap(it.grip[0] + dx, it.grip[1] + dy, it.targets, SNAP_PX / v.scale);
        if (!lockX) dx = r.x - it.grip[0];
        if (!lockY) dy = r.y - it.grip[1];
        const lx = lockX ? null : r.lineX;
        const ly = lockY ? null : r.lineY;
        if (lx !== null || ly !== null) session.snapLines = { x: lx, y: ly };
      }
      setGlyph(moveSelection(it.original, session.selection, Math.round(dx), Math.round(dy)));
    } else if (it.kind === "marquee") {
      it.now = s;
      if (g) {
        const [ax, ay] = toFont(v, it.start[0], it.start[1]);
        session.selection = new Set([...it.base, ...pointsInRect(g, ax, ay, fx, fy, it.boxes)]);
      }
      request("overlay");
    } else if (it.kind === "guide") {
      if (!it.gesture && Math.hypot(s[0] - it.screen[0], s[1] - it.screen[1]) < 3) return;
      it.gesture ??= api.gesture({ key: "edit.moveGuide" });
      const g0 = it.list[it.index];
      if (g0) writeGuide(it, movedGuide(g0, (g0.x ?? 0) + fx - it.origin[0], (g0.y ?? 0) + fy - it.origin[1]));
      request("all");
    } else if (it.kind === "tunni") {
      it.gesture ??= api.gesture({ key: "edit.tunni" });
      setGlyph(dragTunni(it.original, it.line, fx, fy));
    } else if (it.kind === "tool") {
      it.handlers.move(it.ctx, pointer(e, fx, fy));
      request("overlay");
    } else if (it.kind === "pen") {
      if (!it.dragging && Math.hypot(s[0] - it.screen[0], s[1] - it.screen[1]) < 3) return;
      it.dragging = true;
      const result = penDrag(it.glyph, it.pen, Math.round(fx), Math.round(fy));
      session.pen = result.pen;
      setGlyph(result.glyph);
    } else if (g && !api.canvasTool()) {
      const hit = nearestPoint(g, fx, fy, HIT_PX / v.scale);
      const changed = (hit?.contour ?? -1) !== (session.hover?.contour ?? -1) || (hit?.point ?? -1) !== (session.hover?.point ?? -1);
      session.hover = hit;
      if (changed || session.pen) request("overlay");
    }
    session.notify();
  }

  function toggleGuideDash(scope: "glyph" | "font", index: number) {
    const ref = api.glyph.get();
    if (!ref) return;
    const k = glyphKey(api);
    const ik = api.keys.info(ref.source);
    api.transact({ key: "edit.toggleGuideDash" }, (tx) => {
      if (scope === "glyph") {
        if (!k) return;
        const g = tx.get<GlyphRecord>(k);
        if (!g) return;
        const list = g.guidelines.map((gd, i) => (i === index ? { ...gd, dashed: !gd.dashed } : gd));
        tx.set(k, { ...g, guidelines: list, lib: dashedLib(list, g.lib) });
      } else {
        const info = tx.get<InfoRecord>(ik) ?? { kind: "info", fields: {} };
        const list = fontGuides(api, ref.source).map((gd, i) => (i === index ? { ...gd, dashed: !gd.dashed } : gd));
        const fields = { ...info.fields };
        if (list.length === 0) delete fields.guidelines;
        else fields.guidelines = guidesValue(list);
        tx.set(ik, { ...info, fields });
      }
    });
  }

  function deleteGuideDrag(it: Extract<Interaction, { kind: "guide" }>) {
    const ref = api.glyph.get();
    const k = glyphKey(api);
    if (!ref || !k || !it.gesture) return;
    const list = it.list.filter((_, i) => i !== it.index);
    ownChange.current = true;
    try {
      it.gesture.update((tx) => {
        if (it.scope === "glyph") {
          const g = tx.get<GlyphRecord>(k);
          if (g) tx.set(k, { ...g, guidelines: list, lib: dashedLib(list, g.lib) });
        } else {
          const ik = api.keys.info(ref.source);
          const info = tx.get<InfoRecord>(ik) ?? { kind: "info", fields: {} };
          const fields = { ...info.fields };
          if (list.length === 0) delete fields.guidelines;
          else fields.guidelines = guidesValue(list);
          tx.set(ik, { ...info, fields });
        }
      });
      it.gesture.commit();
    } finally {
      ownChange.current = false;
    }
    session.guide = null;
  }

  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    const host = hostRef.current!;
    if (host.hasPointerCapture(e.pointerId)) host.releasePointerCapture(e.pointerId);
    const it = interaction.current;
    interaction.current = { kind: "idle" };
    delete host.dataset.panning;
    if (it.kind === "drag" && it.gesture) it.gesture.commit();
    if (it.kind === "pen") it.gesture.commit();
    if (it.kind === "guide" && it.gesture) {
      const s2 = local(e);
      if (s2[0] < RULER_PX || s2[1] < RULER_PX) deleteGuideDrag(it);
      else it.gesture.commit();
    }
    if (it.kind === "tunni" && it.gesture) it.gesture.commit();
    if (it.kind === "ruler") {
      const s2 = local(e);
      const gk = glyphKey(api);
      const gr = currentGlyph(api);
      if (gk && gr && !rulerHit(s2[0], s2[1])) {
        api.transact({ key: "edit.addGuide" }, (tx) => tx.set(gk, { ...gr, guidelines: [...gr.guidelines, it.guide] }));
        session.guide = { scope: "glyph", index: gr.guidelines.length };
        session.notify();
      }
      request("all");
    }
    if (it.kind === "tool") {
      const v = session.view;
      if (v) {
        const [fx, fy] = toFont(v, ...local(e));
        it.handlers.up(it.ctx, pointer(e, fx, fy));
      }
      it.ctx.commit();
    }
    session.snapLines = null;
    session.notify();
    request("all");
  }

  useEffect(() => {
    const host = hostRef.current!;
    const onWheel = (e: WheelEvent) => {
      const v = session.view;
      if (!v) return;
      e.preventDefault();
      const r = host.getBoundingClientRect();
      const s: [number, number] = [e.clientX - r.left, e.clientY - r.top];
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? r.height : 1;
      const dx = e.deltaX * unit;
      const dy = e.deltaY * unit;
      if (e.ctrlKey || e.metaKey) session.view = zoomAt(v, Math.exp(-dy * 0.0025), s[0], s[1]);
      else session.view = pan(v, e.shiftKey ? -dy : -dx, e.shiftKey ? 0 : -dy);
      session.notify();
    };
    host.addEventListener("wheel", onWheel, { passive: false });
    return () => host.removeEventListener("wheel", onWheel);
  }, [api]);

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === " " && !e.repeat) {
      spaceDown.current = true;
      hostRef.current!.dataset.space = "true";
      e.preventDefault();
    } else if (e.key === "Escape" && api.settings.get<boolean>("glyphs.preview")) {
      api.settings.set("glyphs.preview", false);
      e.preventDefault();
    } else if (e.key === "Escape" || e.key === "Enter") {
      const it = interaction.current;
      if (it.kind === "tool" && e.key === "Escape") {
        it.ctx.cancel();
        it.handlers.reset?.();
        interaction.current = { kind: "idle" };
        request("all");
      } else if (session.pen) finishPen();
      else if (e.key === "Enter") toggleSmoothSelection(api);
      else if (e.key === "Escape") {
        api.canvasTool()?.reset?.();
        session.selection = new Set();
        session.guide = null;
        request("all");
      }
      session.notify();
      e.preventDefault();
    }
  }

  function onKeyUp(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === " ") {
      spaceDown.current = false;
      delete hostRef.current!.dataset.space;
    }
  }

  const ref = api.glyph.get();
  return (
    <div
      ref={hostRef}
      className="glyph-editor"
      data-tool={tool ?? ""}
      data-canvas-tool={api.canvasTool() ? "" : undefined}
      tabIndex={0}
      role="application"
      aria-roledescription={api.t("editor.role")}
      aria-label={ref ? api.t("editor.label", { name: ref.glyph }) : api.t("editor.role")}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onContextMenu={(e) => {
        const handled = penRightClick.current;
        penRightClick.current = false;
        if (handled || session.pen) {
          e.preventDefault();
          return;
        }
        const g = currentGlyph(api);
        const ref = api.glyph.get();
        const view = session.view;
        if (!g || !ref || !view) return;
        const s = local(e as unknown as React.PointerEvent<HTMLDivElement>);
        const [fx, fy] = toFont(view, s[0], s[1]);
        const tol = HIT_PX / view.scale;
        const font = fontGuides(api, ref.source);
        const gi = nearestGuide(g.guidelines, fx, fy, tol);
        const fi = gi === null ? nearestGuide(font, fx, fy, tol) : null;
        if (gi === null && fi === null) return;
        e.preventDefault();
        const scope: "glyph" | "font" = gi !== null ? "glyph" : "font";
        const index = (gi ?? fi)!;
        const key = glyphKey(api);
        document.querySelectorAll("[data-guide-menu]").forEach((n) => n.remove());
        const menu = document.createElement("div");
        menu.setAttribute("data-guide-menu", "1");
        menu.style.cssText =
          "position:fixed;z-index:1000;min-width:180px;background:#1b1b1f;border:1px solid #3a3a42;border-radius:6px;padding:4px;box-shadow:0 6px 18px rgba(0,0,0,.5);font:12px system-ui;color:#d6d6de;";
        const detach = () => {
          document.removeEventListener("pointerdown", close, true);
          document.removeEventListener("keydown", close, true);
        };
        const close = (ev: Event) => {
          if (ev.type === "keydown") {
            menu.remove();
            detach();
            return;
          }
          if (!menu.contains((ev as PointerEvent).target as Node)) {
            menu.remove();
            detach();
          }
        };
        const mk = (label: string, fn: () => void) => {
          const b = document.createElement("button");
          b.textContent = label;
          b.style.cssText =
            "display:block;width:100%;text-align:left;background:none;border:0;color:inherit;padding:6px 10px;border-radius:4px;cursor:pointer;font:inherit;";
          b.onmouseenter = () => {
            b.style.background = "#2e2e36";
          };
          b.onmouseleave = () => {
            b.style.background = "none";
          };
          b.onclick = () => {
            menu.remove();
            detach();
            fn();
          };
          menu.appendChild(b);
        };
        mk(api.t("edit.deleteGuide"), () => {
          api.transact({ key: "edit.deleteGuide" }, (tx) => {
            if (scope === "glyph" && key) {
              const list = g.guidelines.filter((_, i) => i !== index);
              tx.set(key, { ...g, guidelines: list, lib: dashedLib(list, g.lib) });
            } else {
              writeFontGuides(api, tx, ref.source, fontGuides(api, ref.source).filter((_, i) => i !== index));
            }
          });
          session.guide = null;
          session.notify();
          request("all");
        });
        mk(api.t("edit.clearGuides"), () => {
          if (!g.guidelines.length && !fontGuides(api, ref.source).length) return;
          api.transact({ key: "edit.clearGuides" }, (tx) => {
            if (key) tx.set(key, { ...g, guidelines: [], lib: dashedLib([], g.lib) });
            writeFontGuides(api, tx, ref.source, []);
          });
          session.guide = null;
          session.notify();
          request("all");
        });
        document.body.appendChild(menu);
        menu.style.left = Math.min(e.clientX, window.innerWidth - 190) + "px";
        menu.style.top = Math.min(e.clientY, window.innerHeight - 90) + "px";
        window.setTimeout(() => {
          document.addEventListener("pointerdown", close, true);
          document.addEventListener("keydown", close, true);
        }, 0);
      }}
      onDoubleClick={(e) => {
        if (!e.altKey) return;
        const g = currentGlyph(api);
        const ref = api.glyph.get();
        const view = session.view;
        if (!g || !ref || !view) return;
        const s = local(e as unknown as React.PointerEvent<HTMLDivElement>);
        const [fx, fy] = toFont(view, s[0], s[1]);
        const tol = HIT_PX / view.scale;
        const font = fontGuides(api, ref.source);
        const gi = nearestGuide(g.guidelines, fx, fy, tol);
        const fi = gi === null ? nearestGuide(font, fx, fy, tol) : null;
        if (gi === null && fi === null) return;
        toggleGuideDash(gi !== null ? "glyph" : "font", gi ?? fi!);
        request("all");
      }}
      onPointerLeave={() => {
        session.cursor = null;
        session.hover = null;
        session.notify();
      }}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
    />
  );
}
