import { useRef, useSyncExternalStore } from "react";
import { Anchor, MousePointer2, PenTool, X } from "lucide-react";
import {
  balanceCurves,
  cubicToQuadratic,
  decomposeComponents,
  harmonize,
  quadraticToCubic,
  type Guideline,
  type InfoRecord,
  type TxWriter,
  type GlyphRecord,
  type TKey,
  nextAnchorName,
  placeAnchor,
  type CommandContribution,
  type ModuleManifest,
  type ShortcutContribution,
  type SlotProps,
  type StudioApi,
  dashedLib,
} from "../../core/api.ts";
import { backgroundWith, deleteSelection, itemsOf, moveSelection, parseRef, selectAll } from "./geometry.ts";
import { BACKGROUND, fontGuides, guidesValue } from "./extras.ts";
import { savedContext, setContext, type ContextText } from "./context.ts";
import { ComponentDialog, canMakeComponent, askComponentName } from "./MakeComponent.tsx";
import { edgesShown, toggleEdges } from "./edges.ts";
import { isLocked } from "./layers.ts";
import { LayersPanel } from "./LayersPanel.tsx";
import { editable, editOutline, listenForPaste, outlineCommands, outlineShortcuts, selectedContours } from "./outline.ts";
import { useSetting } from "../../ui/hooks.ts";
import { useIndicator } from "../../ui/motion.ts";
import { TransformPanel } from "./Transform.tsx";
import { GlyphEditor } from "./Editor.tsx";
import { PreviewStrip } from "./PreviewStrip.tsx";
import { GlyphList } from "./GlyphList.tsx";
import { currentGlyph, editorActive, GLYPH_VIEW, glyphKey, PEN_TOOL, SELECT_TOOL, sessionFor } from "./session.ts";
import { zoomAt } from "./view.ts";
import { issuesOf } from "./checks.ts";
import "./glyphs.css";

const hasProject = (api: StudioApi) => api.document.has(api.keys.project());

function canEdit(api: StudioApi) {
  return editable(api) && sessionFor(api).selection.size > 0;
}

function nudge(api: StudioApi, dx: number, dy: number) {
  const key = glyphKey(api);
  const g = currentGlyph(api);
  const s = sessionFor(api);
  if (!key || !g || s.selection.size === 0) return;
  api.transact({ key: "edit.nudge", vars: { count: s.selection.size } }, (tx) => tx.set(key, moveSelection(g, s.selection, dx, dy)));
}

function selectedOnCurves(api: StudioApi): { x: number; y: number }[] {
  const g = currentGlyph(api);
  if (!g) return [];
  const out: { x: number; y: number }[] = [];
  for (const id of sessionFor(api).selection) {
    const { contour, point } = parseRef(id);
    const p = g.contours[contour]?.points[point];
    if (p && p.type !== "offcurve") out.push({ x: p.x, y: p.y });
  }
  return out;
}

function viewCentre(api: StudioApi): [number, number] {
  const s = sessionFor(api);
  const g = currentGlyph(api);
  if (!s.view) return [Math.round((g?.width ?? 0) / 2), 0];
  return [Math.round((s.size[0] / 2 - s.view.ox) / s.view.scale), Math.round((s.view.oy - s.size[1] / 2) / s.view.scale)];
}

function addGuide(api: StudioApi, vertical: boolean) {
  const key = glyphKey(api);
  const g = currentGlyph(api);
  if (!key || !g) return;
  const pts = selectedOnCurves(api);
  let guide: Guideline;
  if (!vertical && pts.length === 2 && (pts[0].x !== pts[1].x || pts[0].y !== pts[1].y)) {
    let angle = (Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x) * 180) / Math.PI;
    if (angle < 0) angle += 180;
    if (angle >= 180) angle -= 180;
    guide = { x: pts[0].x, y: pts[0].y, angle: Math.round(angle * 100) / 100 };
  } else {
    const [cx, cy] = pts.length > 0 ? [pts[0].x, pts[0].y] : viewCentre(api);
    guide = vertical ? { x: cx } : { y: cy };
  }
  api.transact({ key: "edit.addGuide" }, (tx) => tx.set(key, { ...g, guidelines: [...g.guidelines, guide] }));
  const s = sessionFor(api);
  s.guide = { scope: "glyph", index: g.guidelines.length };
  s.notify();
}

export function writeFontGuides(api: StudioApi, tx: TxWriter, source: string, list: readonly Guideline[]) {
  const ik = api.keys.info(source);
  const info = tx.get<InfoRecord>(ik) ?? { kind: "info", fields: {} };
  const fields = { ...info.fields };
  if (list.length === 0) delete fields.guidelines;
  else fields.guidelines = guidesValue(list);
  tx.set(ik, { ...info, fields });
}

function deleteGuide(api: StudioApi): boolean {
  const s = sessionFor(api);
  const key = glyphKey(api);
  const g = currentGlyph(api);
  const ref = api.glyph.get();
  if (!s.guide || !key || !g || !ref) return false;
  const { scope, index } = s.guide;
  api.transact({ key: "edit.deleteGuide" }, (tx) => {
    if (scope === "glyph") {
      const list = g.guidelines.filter((_, i) => i !== index);
      tx.set(key, { ...g, guidelines: list, lib: dashedLib(list, g.lib) });
    } else writeFontGuides(api, tx, ref.source, fontGuides(api, ref.source).filter((_, i) => i !== index));
  });
  s.guide = null;
  s.notify();
  return true;
}

function moveGuideScope(api: StudioApi) {
  const s = sessionFor(api);
  const key = glyphKey(api);
  const g = currentGlyph(api);
  const ref = api.glyph.get();
  if (!s.guide || !key || !g || !ref) return;
  const font = fontGuides(api, ref.source);
  if (s.guide.scope === "glyph") {
    const guide = g.guidelines[s.guide.index];
    if (!guide) return;
    api.transact({ key: "edit.guideGlobal" }, (tx) => {
      const list = g.guidelines.filter((_, i) => i !== s.guide!.index);
      tx.set(key, { ...g, guidelines: list, lib: dashedLib(list, g.lib) });
      writeFontGuides(api, tx, ref.source, [...font, guide]);
    });
    s.guide = { scope: "font", index: font.length };
  } else {
    const guide = font[s.guide.index];
    if (!guide) return;
    api.transact({ key: "edit.guideLocal" }, (tx) => {
      writeFontGuides(api, tx, ref.source, font.filter((_, i) => i !== s.guide!.index));
      const list = [...g.guidelines, guide];
      tx.set(key, { ...g, guidelines: list, lib: dashedLib(list, g.lib) });
    });
    s.guide = { scope: "glyph", index: g.guidelines.length };
  }
  s.notify();
}

const useLocked = (api: StudioApi) => {
  useSyncExternalStore(api.glyph.subscribe, api.glyph.get);
  return useSyncExternalStore(api.document.subscribe, () => isLocked(api));
};

const inForeground = (api: StudioApi) => editorActive(api) && api.glyph.get()?.layer !== BACKGROUND;

function backgroundKey(api: StudioApi): string | null {
  const ref = api.glyph.get();
  return ref ? api.keys.glyph(ref.source, BACKGROUND, ref.glyph) : null;
}

function copyToBackground(api: StudioApi) {
  const key = glyphKey(api);
  const bk = backgroundKey(api);
  const g = currentGlyph(api);
  const ref = api.glyph.get();
  if (!key || !bk || !g || !ref) return;
  api.transact({ key: "edit.copyToBackground", vars: { glyph: g.name } }, (tx) => tx.set(bk, backgroundWith(tx.get<GlyphRecord>(bk), g)));
}

function swapBackground(api: StudioApi) {
  const key = glyphKey(api);
  const bk = backgroundKey(api);
  const g = currentGlyph(api);
  const ref = api.glyph.get();
  if (!key || !bk || !g || !ref) return;
  const back = api.document.get<GlyphRecord>(bk);
  api.transact({ key: "edit.swapBackground", vars: { glyph: g.name } }, (tx) => {
    tx.set(bk, backgroundWith(back, g));
    tx.set(key, { ...g, contours: back?.contours ?? [], components: back?.components ?? [] });
  });
  const s = sessionFor(api);
  s.selection = new Set();
  s.notify();
}

function clearBackground(api: StudioApi) {
  const bk = backgroundKey(api);
  const g = currentGlyph(api);
  const back = bk ? api.document.get<GlyphRecord>(bk) : undefined;
  if (!bk || !g || !back) return;
  api.transact({ key: "edit.clearBackground", vars: { glyph: g.name } }, (tx) => tx.set(bk, { ...back, contours: [], components: [] }));
}

const hasBackground = (api: StudioApi) => {
  const bk = backgroundKey(api);
  const back = bk ? api.document.get<GlyphRecord>(bk) : undefined;
  return inForeground(api) && !!back && (back.contours.length > 0 || back.components.length > 0);
};

const hasCurves = (api: StudioApi, type: "curve" | "qcurve") => editable(api) && (currentGlyph(api)?.contours.some((c) => c.points.some((p) => p.type === type)) ?? false);

function mapContours(api: StudioApi, label: TKey, change: (c: GlyphRecord["contours"][number]) => GlyphRecord["contours"][number]) {
  const which = selectedContours(api);
  editOutline(api, label, (g) => {
    let changed = false;
    const contours = g.contours.map((c, i) => {
      if (which !== null && !which.has(i)) return c;
      const next = change(c);
      if (next !== c) changed = true;
      return next;
    });
    return changed ? { ...g, contours } : g;
  });
  const s = sessionFor(api);
  s.selection = new Set();
  s.notify();
}

const toggle = (id: string) => (api: StudioApi) => void api.settings.set(id, !api.settings.get<boolean>(id));

const layerCommands: CommandContribution[] = [
  { id: "glyphs.copy-to-background", title: "command.copyToBackground", enabled: inForeground, run: copyToBackground },
  { id: "glyphs.swap-background", title: "command.swapBackground", enabled: (api) => inForeground(api) && editable(api), run: swapBackground },
  { id: "glyphs.clear-background", title: "command.clearBackground", enabled: hasBackground, run: clearBackground },
  { id: "glyphs.toggle-background", title: "command.toggleBackground", run: toggle("glyphs.background") },
  { id: "glyphs.toggle-nodes", title: "command.toggleNodes", run: toggle("glyphs.nodes") },
  { id: "glyphs.toggle-handles", title: "command.toggleHandles", run: toggle("glyphs.handles") },
  { id: "glyphs.toggle-anchors", title: "command.toggleAnchors", run: toggle("glyphs.anchors") },
  {
    id: "glyphs.toggle-edges",
    title: "command.toggleEdges",
    run: toggleEdges,
  },
  { id: "glyphs.toggle-preview", title: "command.togglePreview", enabled: editorActive, run: toggle("glyphs.preview") },
  { id: "glyphs.toggle-preview-strip", title: "command.togglePreviewStrip", run: toggle("glyphs.preview-strip") },
  { id: "glyphs.make-component", title: "command.makeComponent", enabled: canMakeComponent, run: askComponentName },
  { id: "glyphs.toggle-snap", title: "command.toggleSnap", run: toggle("glyphs.snap") },
  { id: "glyphs.toggle-tunni", title: "command.toggleTunni", run: toggle("glyphs.tunni") },
  { id: "glyphs.add-guide", title: "command.addGuide", enabled: editorActive, run: (api) => addGuide(api, false) },
  { id: "glyphs.add-vertical-guide", title: "command.addVerticalGuide", enabled: editorActive, run: (api) => addGuide(api, true) },
  { id: "glyphs.toggle-rulers", title: "command.toggleRulers", run: (api) => { api.settings.set("glyphs.rulers", api.settings.get<boolean>("glyphs.rulers") === false); } },
  { id: "glyphs.toggle-guides", title: "command.toggleGuides", run: (api) => { api.settings.set("glyphs.guides", api.settings.get<boolean>("glyphs.guides") === false); } },
  { id: "glyphs.guide-global", title: "command.guideGlobal", enabled: (api) => editorActive(api) && sessionFor(api).guide?.scope === "glyph", run: moveGuideScope },
  { id: "glyphs.guide-local", title: "command.guideLocal", enabled: (api) => editorActive(api) && sessionFor(api).guide?.scope === "font", run: moveGuideScope },
  { id: "glyphs.balance", title: "command.balance", enabled: (api) => hasCurves(api, "curve"), run: (api) => editOutline(api, "edit.balance", (g) => balanceCurves(g, selectedContours(api))) },
  { id: "glyphs.harmonize", title: "command.harmonize", enabled: (api) => hasCurves(api, "curve"), run: (api) => editOutline(api, "edit.harmonize", (g) => harmonize(g, selectedContours(api))) },
  { id: "glyphs.to-quadratic", title: "command.toQuadratic", enabled: (api) => hasCurves(api, "curve"), run: (api) => mapContours(api, "edit.toQuadratic", (c) => cubicToQuadratic(c)) },
  { id: "glyphs.to-cubic", title: "command.toCubic", enabled: (api) => hasCurves(api, "qcurve"), run: (api) => mapContours(api, "edit.toCubic", quadraticToCubic) },
];

function zoom(api: StudioApi, factor: number) {
  const s = sessionFor(api);
  if (!s.view) return;
  s.view = zoomAt(s.view, factor, s.size[0] / 2, s.size[1] / 2);
  s.notify();
}

const DIRECTIONS = [
  ["left", -1, 0, "Left"],
  ["right", 1, 0, "Right"],
  ["up", 0, 1, "Up"],
  ["down", 0, -1, "Down"],
] as const;

const STEPS = [
  [1, "", ""],
  [10, "Shift+", "10"],
  [100, "Mod+", "100"],
] as const;

const nudgeCommands: CommandContribution[] = DIRECTIONS.flatMap(([dir, x, y]) =>
  STEPS.map(([amount, , suffix]) => ({
    id: `glyphs.nudge-${dir}${suffix ? `-${suffix}` : ""}`,
    title: `command.nudge.${dir}${suffix}` as CommandContribution["title"],
    enabled: canEdit,
    palette: false,
    run: (api: StudioApi) => nudge(api, x * amount, y * amount),
  })),
);

const nudgeShortcuts: ShortcutContribution[] = DIRECTIONS.flatMap(([dir, , , key]) =>
  STEPS.map(([, mod, suffix]) => {
    const id = `glyphs.nudge-${dir}${suffix ? `-${suffix}` : ""}`;
    return { id: `${id}.keys`, command: id, keys: `${mod}${key}` };
  }),
);

function ContextField({ api, side, label }: { api: StudioApi; side: keyof ContextText; label: TKey }) {
  useSyncExternalStore(api.settings.subscribe, () => api.settings.version());
  const saved = savedContext(api);
  return (
    <label className="ge-context">
      <span>{api.t(label)}</span>
      <input
        className="zs-field-input"
        spellCheck={false}
        value={side === "before" ? saved.before : saved.after}
        onChange={(e) => setContext(api, side, e.target.value)}
      />
    </label>
  );
}

function ClearContext({ api }: { api: StudioApi }) {
  useSyncExternalStore(api.settings.subscribe, () => api.settings.version());
  const saved = savedContext(api);
  if (saved.before === "" && saved.after === "") return null;
  const label = api.t("editor.clear");
  return (
    <button
      type="button"
      className="ge-clear"
      aria-label={label}
      title={label}
      onClick={() => {
        setContext(api, "before", "");
        setContext(api, "after", "");
      }}
    >
      <X size={12} aria-hidden="true" />
    </button>
  );
}

function ToolStrip({ api }: { api: StudioApi }) {
  const tool = useSyncExternalStore(api.tool.subscribe, api.tool.get);
  useSetting<string>(api, "core.mode");
  const edgesOn = useSyncExternalStore(
    api.settings.subscribe,
    () =>
      api.settings.get<boolean>("glyphs.nodes") ||
      api.settings.get<boolean>("glyphs.handles") ||
      api.settings.get<boolean>("glyphs.anchors"),
  );
  const rail = useRef<HTMLElement>(null);
  const tools = api.tools();
  useIndicator(rail, '.tool[data-tool][aria-pressed="true"]', `${tool}|${tools.length}`);
  if (tools.length === 0) return null;
  const edgeKeys = api.commands.shortcutLabel("glyphs.toggle-edges");
  const edgeName = api.t(edgesOn ? "editor.hideEdges" : "editor.showEdges");
  const edgeLabel = edgeKeys ? `${edgeName} (${edgeKeys})` : edgeName;
  return (
    <nav ref={rail} className="ge-tools" aria-label={api.t("shell.tools")}>
      <span className="zs-indicator tool-indicator" aria-hidden="true" />
      {tools.map((t) => {
        const command = t.id.replace(".", ".tool-");
        const keys = api.commands.isEnabled(command) ? api.commands.shortcutLabel(command) : null;
        const label = keys ? `${api.t(t.title)} (${keys})` : api.t(t.title);
        return (
          <button key={t.id} data-tool="" className="tool" aria-pressed={t.id === tool} aria-label={label} title={label} onClick={() => api.tool.set(t.id)}>
            <t.icon size={14} />
          </button>
        );
      })}
      <button
        type="button"
        className="tool tool-edges"
        aria-pressed={!edgesOn}
        aria-label={edgeLabel}
        title={edgeLabel}
        onClick={() => void api.commands.execute("glyphs.toggle-edges")}
      >
        <Anchor size={14} aria-hidden="true" />
      </button>
    </nav>
  );
}

function GlyphView({ api }: SlotProps) {
  const ref = useSyncExternalStore(api.glyph.subscribe, api.glyph.get);
  useSyncExternalStore(api.document.subscribe, api.document.structure);
  const locked = useLocked(api);
  const showPreview = useSetting<boolean>(api, "glyphs.preview-strip");
  if (ref && currentGlyph(api))
    return (
      <div className="ge">
        <div className="ge-stage">
          <GlyphEditor api={api} />
          <CanvasNotes api={api} />
        </div>
        {showPreview && <PreviewStrip api={api} />}
        <div className="ge-strip">
          <div className="ge-strip-context">
            <ContextField api={api} side="before" label="editor.before" />
            <ContextField api={api} side="after" label="editor.after" />
            <ClearContext api={api} />
          </div>
          <ToolStrip api={api} />
          {locked && <span className="ge-locked">{api.t("editor.locked")}</span>}
        </div>
      </div>
    );
  return (
    <div className="glyph-empty">
      <p className="glyph-empty-title">{api.t("glyphs.pick")}</p>
      <p className="glyph-empty-body">{api.t("glyphs.pickHint")}</p>
    </div>
  );
}

function openPreferred(api: StudioApi, args: unknown) {
  const wish = args && typeof args === "object" ? (args as { prefer?: unknown; undrawn?: unknown }) : {};
  const names = Array.isArray(wish.prefer) ? wish.prefer.filter((n): n is string => typeof n === "string") : [];
  const source = api.glyph.get()?.source ?? api.master.get();
  const layer = source ? api.glyphs.defaultLayer(source) : null;
  if (source && layer && names.length > 0) {
    const records = names.flatMap((n) => {
      const g = api.document.get<GlyphRecord>(api.keys.glyph(source, layer, n));
      return g ? [g] : [];
    });
    const blank = records.find((g) => g.contours.length === 0 && g.components.length === 0);
    const pick = wish.undrawn ? blank : (blank ?? records[0]);
    if (pick) api.glyph.set({ source, layer, glyph: pick.name });
  }
  api.view.set(GLYPH_VIEW);
}

const EMPTY_HINTS: Readonly<Record<string, TKey>> = {
  [SELECT_TOOL]: "editor.empty.select",
  [PEN_TOOL]: "editor.empty.pen",
  "shapes.rectangle": "editor.empty.rectangle",
  "shapes.ellipse": "editor.empty.ellipse",
};

function CanvasNotes({ api }: SlotProps) {
  const glyph = useSyncExternalStore(api.document.subscribe, () => currentGlyph(api));
  const tool = useSyncExternalStore(api.tool.subscribe, api.tool.get);
  const preview = useSetting<boolean>(api, "glyphs.preview");
  const mode = useSetting<string>(api, "core.mode");
  const empty = !!glyph && glyph.contours.length === 0 && glyph.components.length === 0;
  const hint = empty && tool ? EMPTY_HINTS[tool] : undefined;
  return (
    <>
      {preview && (
        <p className="ge-badge" role="status">
          {api.t("editor.preview")}
        </p>
      )}
      {!preview && hint && (
        <div className="ge-hint" role="note">
          <p>{api.t(hint)}</p>
          {mode === "beginner" && !!glyph?.unicodes.length && <p className="ge-hint-sub">{api.t("editor.empty.guide")}</p>}
        </div>
      )}
    </>
  );
}

function GlyphStatus({ api }: SlotProps) {
  const session = sessionFor(api);
  useSyncExternalStore(session.subscribe, session.version);
  const ref = useSyncExternalStore(api.glyph.subscribe, api.glyph.get);
  if (!ref || session.mounted === 0) return null;
  const zoomPct = session.view ? Math.round(session.view.scale * 100) : null;
  const g = currentGlyph(api);
  const issues = g && api.settings.get<boolean>("glyphs.checks") ? issuesOf(g).length : 0;
  return (
    <>
      <span className="status-strong">{ref.glyph}</span>
      {session.selection.size > 0 && <span>{api.t("status.selected", { count: session.selection.size })}</span>}
      {zoomPct !== null && <span>{api.t("status.zoom", { value: zoomPct })}</span>}
      {issues > 0 && <span className="status-warn">{api.t("status.issues", { count: issues })}</span>}
      {session.cursor && <span className="status-coords">{api.t("status.cursor", { x: session.cursor[0], y: session.cursor[1] })}</span>}
    </>
  );
}

function GlyphEdgesStatus({ api }: SlotProps) {
  const session = sessionFor(api);
  useSyncExternalStore(session.subscribe, session.version);
  const edgesOn = useSyncExternalStore(api.settings.subscribe, () => edgesShown(api));
  if (session.mounted === 0) return null;
  const label = api.commands.shortcutLabel("glyphs.toggle-edges");
  return (
    <button
      type="button"
      className={`status-anchor${edgesOn ? " is-on" : ""}`}
      aria-pressed={edgesOn}
      aria-label={api.t("command.toggleEdges")}
      title={label ? `${api.t("command.toggleEdges")} (${label})` : api.t("command.toggleEdges")}
      onClick={() => void api.commands.execute("glyphs.toggle-edges")}
    >
      <Anchor size={12} aria-hidden="true" />
    </button>
  );
}

const manifest: ModuleManifest = {
  id: "glyphs",
  name: "module.glyphs",
  modes: ["designer", "beginner"],
  activate(api) {
    if (api.tool.get() === null) api.tool.set(SELECT_TOOL);
    listenForPaste(api);
  },
  contributes: {
    views: [{ id: GLYPH_VIEW, title: "view.glyph", component: GlyphView, order: 2, when: hasProject, undoScope: "glyph" }],
    panels: [
      { id: "glyphs.list", title: "panel.glyphs", slot: "left", component: GlyphList, fill: true, views: [GLYPH_VIEW], when: hasProject },
      { id: "glyphs.transform", title: "panel.transform", slot: "right", component: TransformPanel, views: [GLYPH_VIEW], when: hasProject, order: 3, modes: ["designer"] },
      { id: "glyphs.layers", title: "panel.layers", slot: "right", component: LayersPanel, views: [GLYPH_VIEW], when: hasProject, order: 4, modes: ["designer"] },
    ],
    overlays: [{ id: "glyphs.make-component", component: ComponentDialog }],
    tools: [
      { id: SELECT_TOOL, title: "tool.select", icon: MousePointer2, shortcut: "V", order: 0 },
      { id: PEN_TOOL, title: "tool.pen", icon: PenTool, shortcut: "P", order: 1 },
    ],
    settings: [
      { id: "glyphs.fill", title: "setting.fill", type: "boolean", default: true },
      { id: "glyphs.checks", title: "setting.checks", type: "boolean", default: true },
      { id: "glyphs.nodes", title: "setting.nodes", type: "boolean", default: true },
      { id: "glyphs.handles", title: "setting.handles", type: "boolean", default: true },
      { id: "glyphs.anchors", title: "setting.anchors", type: "boolean", default: true },
      { id: "glyphs.edges-kept", title: "command.toggleEdges", type: "string", default: "", internal: true },
      { id: "glyphs.guide-letter", title: "setting.guideLetter", type: "boolean", default: true },
      { id: "glyphs.preview-strip", title: "setting.previewStrip", type: "boolean", default: true },
      { id: "glyphs.preview", title: "command.togglePreview", type: "boolean", default: false, internal: true, session: true },
      { id: "glyphs.context-map", title: "editor.before", type: "string", default: "", internal: true },
      { id: "glyphs.snap", title: "setting.snap", type: "boolean", default: true },
      { id: "glyphs.background", title: "setting.background", type: "boolean", default: true },
      { id: "glyphs.tunni", title: "setting.tunni", type: "boolean", default: false },
      { id: "glyphs.quadratic", title: "setting.quadratic", type: "boolean", default: false },
      { id: "glyphs.rulers", title: "setting.rulers", type: "boolean", default: true },
      { id: "glyphs.guides", title: "setting.guides", type: "boolean", default: true },
    ],
    commands: [
      { id: "glyphs.edit", title: "command.editGlyph", enabled: hasProject, run: (api, args) => openPreferred(api, args) },
      {
        id: "glyphs.decompose",
        title: "command.decompose",
        enabled: (api) => (currentGlyph(api)?.components.length ?? 0) > 0,
        run(api) {
          const key = glyphKey(api);
          const g = currentGlyph(api);
          const ref = api.glyph.get();
          if (!key || !g || !ref) return;
          const picked = itemsOf(sessionFor(api).selection, "k");
          const which = picked.size > 0 && editorActive(api) ? picked : undefined;
          api.transact({ key: "edit.decompose", vars: { count: which?.size ?? g.components.length } }, (tx) =>
            tx.set(key, decomposeComponents(g, api.glyphs.lookup(ref.source, ref.layer), which)),
          );
          const s = sessionFor(api);
          s.selection = new Set();
          s.notify();
        },
      },
      {
        id: "glyphs.add-anchor",
        title: "command.addAnchor",
        enabled: (api) => currentGlyph(api) !== undefined,
        run(api) {
          const key = glyphKey(api);
          const g = currentGlyph(api);
          const ref = api.glyph.get();
          if (!key || !g || !ref) return;
          const name = nextAnchorName(g);
          api.transact({ key: "edit.addAnchor", vars: { name } }, (tx) => tx.set(key, placeAnchor(g, name, api.glyphs.metrics(ref.source))));
        },
      },
      { id: "glyphs.tool-select", title: "tool.select", run: (api) => api.tool.set(SELECT_TOOL) },
      { id: "glyphs.tool-pen", title: "tool.pen", run: (api) => api.tool.set(PEN_TOOL) },
      ...nudgeCommands,
      ...outlineCommands,
      ...layerCommands,
      {
        id: "glyphs.delete",
        title: "command.deletePoints",
        enabled: (api) => canEdit(api) || (editorActive(api) && sessionFor(api).guide !== null),
        run(api) {
          if (deleteGuide(api)) return;
          const key = glyphKey(api);
          const g = currentGlyph(api);
          const s = sessionFor(api);
          if (!key || !g) return;
          const count = s.selection.size;
          api.transact({ key: "edit.delete", vars: { count } }, (tx) => tx.set(key, deleteSelection(g, s.selection)));
          s.selection = new Set();
          s.notify();
        },
      },
      {
        id: "glyphs.select-all",
        title: "command.selectAll",
        enabled: editorActive,
        run(api) {
          const g = currentGlyph(api);
          if (!g) return;
          const s = sessionFor(api);
          s.selection = new Set(selectAll(g));
          s.notify();
        },
      },
      {
        id: "glyphs.fit",
        title: "command.fit",
        enabled: editorActive,
        run(api) {
          const s = sessionFor(api);
          s.fitRequests++;
          s.notify();
        },
      },
      { id: "glyphs.zoom-in", title: "command.zoomIn", enabled: editorActive, run: (api) => zoom(api, 1.5) },
      { id: "glyphs.zoom-out", title: "command.zoomOut", enabled: editorActive, run: (api) => zoom(api, 1 / 1.5) },
      { id: "glyphs.toggle-fill", title: "command.toggleFill", run: (api) => void api.settings.set("glyphs.fill", !api.settings.get<boolean>("glyphs.fill")) },
      { id: "glyphs.toggle-checks", title: "command.toggleChecks", run: (api) => void api.settings.set("glyphs.checks", !api.settings.get<boolean>("glyphs.checks")) },
    ],
    shortcuts: [
      { id: "glyphs.edit.keys", command: "glyphs.edit", keys: "Mod+2" },
      { id: "glyphs.edit.ctrl-g", command: "glyphs.edit", keys: "Ctrl+G" },
      { id: "glyphs.tool-select.keys", command: "glyphs.tool-select", keys: "V" },
      { id: "glyphs.tool-pen.keys", command: "glyphs.tool-pen", keys: "P" },
      ...nudgeShortcuts,
      ...outlineShortcuts,
      { id: "glyphs.toggle-preview.keys", command: "glyphs.toggle-preview", keys: "W" },
      { id: "glyphs.toggle-edges.ctrl-h", command: "glyphs.toggle-edges", keys: "Ctrl+H" },
      { id: "glyphs.delete.keys", command: "glyphs.delete", keys: "Delete" },
      { id: "glyphs.delete.backspace", command: "glyphs.delete", keys: "Backspace" },
      { id: "glyphs.select-all.keys", command: "glyphs.select-all", keys: "Mod+A" },
      { id: "glyphs.fit.keys", command: "glyphs.fit", keys: "Mod+0" },
      { id: "glyphs.zoom-in.keys", command: "glyphs.zoom-in", keys: "Mod+=" },
      { id: "glyphs.zoom-in.plus", command: "glyphs.zoom-in", keys: "Mod+Plus" },
      { id: "glyphs.zoom-in.shift-plus", command: "glyphs.zoom-in", keys: "Mod+Shift+Plus" },
      { id: "glyphs.zoom-out.keys", command: "glyphs.zoom-out", keys: "Mod+Minus" },
      { id: "glyphs.toggle-fill.keys", command: "glyphs.toggle-fill", keys: "Mod+Shift+F" },
      { id: "glyphs.toggle-rulers.ctrl-r", command: "glyphs.toggle-rulers", keys: "Ctrl+R" },
    ],
    status: [
      { id: "glyphs.status", align: "end", component: GlyphStatus },
      { id: "glyphs.status-edges", align: "center", component: GlyphEdgesStatus },
    ],
  },
};

export default manifest;
