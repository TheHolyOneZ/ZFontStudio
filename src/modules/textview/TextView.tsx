import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  createSignal,
  glyphBounds,
  glyphChar,
  groupLabel,
  kernLookup,
  sidebearings,
  withLeftSidebearing,
  withRightSidebearing,
  type DesignspaceRecord,
  type GlyphLookup,
  type GlyphRecord,
  type Location,
  type MasterSpace,
  type ProjectRecord,
  type SlotProps,
  type SourceRecord,
  type StudioApi,
  type TKey,
} from "../../core/api.ts";
import { AlignHorizontalSpaceBetween, AlignVerticalSpaceBetween, type LucideIcon } from "lucide-react";
import { glyphPath } from "../../ui/glyphPath.ts";
import { useObservable, useRecord, useRevision, useSetting } from "../../ui/hooks.ts";
import { defaultText, kernChange, stepOf } from "./edits.ts";
import { layout, tokenize, type Placed } from "./layout.ts";
import { Proofs } from "./Proofs.tsx";
import { Select } from "../../ui/Select.tsx";

export type TextMode = "text" | "spacing" | "kerning" | "waterfall" | "compare";
const MODES: readonly TextMode[] = ["text", "spacing", "kerning", "waterfall", "compare"];
export const TEXT_VIEW = "textview.text";

export type Place = { readonly kind: "master" } | { readonly kind: "instance"; readonly index: number } | { readonly kind: "custom"; readonly user: Readonly<Record<string, number>> };

interface TextState {
  text: string | null;
  selected: number;
  exception: boolean;
  focusTick: number;
  place: Place;
  readonly signal: ReturnType<typeof createSignal>;
}

const states = new WeakMap<StudioApi, TextState>();

export function textState(api: StudioApi): TextState {
  let s = states.get(api);
  if (!s) {
    s = { text: null, selected: 0, exception: false, focusTick: 0, place: { kind: "master" }, signal: createSignal() };
    states.set(api, s);
  }
  return s;
}

export function setText(api: StudioApi, text: string, selected = 0, focus = false) {
  const s = textState(api);
  s.text = text;
  s.selected = selected;
  if (focus) s.focusTick++;
  s.signal.notify();
}

const PAD = 24;

export function placeLocation(api: StudioApi, space: MasterSpace | string, place: Place): Location | null {
  if (typeof space === "string" || place.kind === "master") return null;
  if (place.kind === "instance") return api.document.get<DesignspaceRecord>(api.keys.designspace())?.instances[place.index]?.location ?? null;
  return Object.fromEntries(space.axes.map((a) => [a.name, api.interpolation.userToDesign(a, place.user[a.name] ?? a.default)]));
}

function glyphTitle(name: string, char: string): string {
  return char && char !== name ? `${name} (${char})` : name;
}
const LABEL = 18;

interface Look {
  readonly ink: string;
  readonly muted: string;
  readonly faint: string;
  readonly line: string;
  readonly accent: string;
  readonly accentRgb: string;
  readonly font: string;
}

function readLook(el: Element): Look {
  const css = getComputedStyle(el);
  const v = (n: string) => css.getPropertyValue(n).trim();
  return {
    ink: v("--text-primary"),
    muted: v("--text-secondary"),
    faint: v("--text-tertiary"),
    line: v("--line-strong"),
    accent: v("--accent"),
    accentRgb: v("--accent-rgb") || "157, 143, 244",
    font: v("--font-ui"),
  };
}

function TextNumber({ api, setting, label, min, max, icon: Icon }: { api: StudioApi; setting: string; label: TKey; min: number; max: number; icon: LucideIcon }) {
  const value = useSetting<number>(api, setting);
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const n = Number(draft.replace(",", "."));
    if (draft.trim() !== "" && Number.isFinite(n)) api.settings.set(setting, Math.round(Math.min(max, Math.max(min, n))));
    setDraft(null);
  };
  return (
    <label className="tv-number" title={api.t(label)}>
      <Icon className="tv-number-icon" size={14} aria-hidden="true" />
      <span className="tv-number-label">{api.t(label)}</span>
      <input className="zs-field-input zs-field-number" aria-label={api.t(label)} inputMode="numeric" value={draft ?? String(value)} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} />
    </label>
  );
}

export function TextView({ api }: SlotProps) {
  const state = textState(api);
  useSyncExternalStore(state.signal.subscribe, state.signal.version);
  const revision = useRevision(api);
  useObservable(api.master);
  const project = useRecord<ProjectRecord>(api, api.keys.project());
  const size = useSetting<number>(api, "textview.size");
  const mode = useSetting<TextMode>(api, "textview.mode");
  const theme = `${useSetting<string>(api, "core.theme")}${useSetting<string>(api, "core.appearance")}`;
  const leading = useSetting<number>(api, "textview.leading") / 100;
  const trackingSetting = useSetting<number>(api, "textview.tracking");
  const allMasters = useSetting<boolean>(api, "textview.all-masters");
  const proof = mode === "waterfall" || mode === "compare";
  const tracking = mode === "text" || proof ? trackingSetting : 0;
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState<[number, number]>([800, 400]);
  const [scroll, setScroll] = useState(0);

  const sources = project?.sources ?? [];
  const chosen = api.master.get();
  const source = chosen && sources.includes(chosen) ? chosen : sources[0];
  const layer = source ? api.glyphs.defaultLayer(source) : null;
  const lookup = useMemo(() => (source && layer ? api.glyphs.lookup(source, layer) : () => undefined), [api, source, layer]);
  const byUnicode = useMemo(() => {
    const map = new Map<number, string>();
    if (source && layer) for (const r of api.glyphs.ordered(source, layer)) for (const u of lookup(r.name)?.unicodes ?? []) if (!map.has(u)) map.set(u, r.name);
    return map;
  }, [api, source, layer, lookup, revision]);
  const text = state.text ?? defaultText(byUnicode.has(0x61));
  const metrics = source ? api.glyphs.metrics(source) : null;
  const scale = metrics ? size / metrics.unitsPerEm : 1;
  const table = source ? api.glyphs.kerning(source) : null;
  const space = api.interpolation.space();
  const location = placeLocation(api, space, state.place);
  const locationKey = location ? JSON.stringify(location) : "";
  const editable = location === null;
  const view: GlyphLookup = useMemo(() => (location ? api.interpolation.ruled(location) : lookup), [api, locationKey, lookup, revision]);
  const kernAt = useMemo(
    () => (l: string, r: string) => (location ? api.interpolation.kern(l, r, location, (sid) => api.glyphs.kerning(sid)) : table ? (kernLookup(table, l, r)?.value ?? 0) : 0),
    [api, locationKey, table, revision],
  );

  const lines = useMemo(() => {
    if (!metrics || !table) return [];
    const tokens = tokenize(text, byUnicode, (n) => !!lookup(n));
    return layout(tokens, {
      advance: (n) => view(n)?.width ?? 0,
      kern: (l, r) => (mode === "spacing" ? 0 : kernAt(l, r) + tracking),
      missingWidth: Math.round(metrics.unitsPerEm * 0.5),
      maxWidth: Math.max(metrics.unitsPerEm, (box[0] - PAD * 2) / scale),
      isSpace: (n) => (lookup(n)?.unicodes ?? []).some((u) => /\s/u.test(String.fromCodePoint(u))),
    });
  }, [text, byUnicode, lookup, view, kernAt, table, metrics, box, scale, revision, mode, tracking]);

  const placed = lines.flat();
  const selectedIndex = placed.some((p) => p.index === state.selected) ? state.selected : (placed[0]?.index ?? 0);
  const order = placed.map((p) => p.index);
  const lineHeight = metrics ? (metrics.ascender - metrics.descender) * scale * leading + (mode === "text" ? 0 : LABEL * 2) : 0;
  const total = PAD * 2 + lines.length * lineHeight;

  useEffect(() => {
    if (state.focusTick > 0) hostRef.current?.focus({ preventScroll: true });
  }, [state.focusTick]);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox([el.clientWidth, el.clientHeight]));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !metrics) return;
    const dpr = window.devicePixelRatio || 1;
    const [w, h] = box;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const look = readLook(canvas);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    lines.forEach((line, li) => {
      const top = PAD + li * lineHeight - scroll + (mode === "kerning" ? LABEL : 0);
      const baseline = top + metrics.ascender * scale;
      if (top > h || top + lineHeight < 0) return;
      for (let i = 0; i < line.length; i++) {
        const p = line[i];
        const left = PAD + p.x * scale;
        const right = left + p.advance * scale;
        const selected = p.index === selectedIndex;
        const next = line[i + 1];
        if (selected) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.fillStyle = `rgba(${look.accentRgb}, 0.14)`;
          ctx.fillRect(left, top, Math.max(1, right - left), (metrics.ascender - metrics.descender) * scale);
        }
        if (mode !== "text") {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.strokeStyle = look.line;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(Math.round(left) + 0.5, top);
          ctx.lineTo(Math.round(left) + 0.5, top + (metrics.ascender - metrics.descender) * scale);
          ctx.stroke();
        }
        const g = p.name ? (view(p.name) as GlyphRecord | undefined) : undefined;
        if (g && p.name) {
          const drawn = glyphPath(g, view);
          ctx.setTransform(dpr * scale, 0, 0, -dpr * scale, dpr * left, dpr * baseline);
          const layers = source ? api.color.layers(source, p.name) : null;
          if (layers) {
            for (const l of layers) {
              const part = view(l.glyph) as GlyphRecord | undefined;
              if (!part) continue;
              ctx.fillStyle = l.css ?? look.ink;
              ctx.fill(glyphPath(part, view).path, "nonzero");
            }
          } else {
            ctx.fillStyle = look.ink;
            ctx.fill(drawn.path, "nonzero");
          }
          if (mode === "spacing") {
            const sb = sidebearings(g, editable && source && layer ? api.glyphs.bounds(source, layer, p.name) : glyphBounds(g, view));
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.font = `11px ${look.font}`;
            ctx.textBaseline = "top";
            ctx.fillStyle = selected ? look.ink : look.muted;
            const y = top + (metrics.ascender - metrics.descender) * scale + 4;
            if (sb) {
              ctx.textAlign = "left";
              ctx.fillText(String(Math.round(sb.left)), left + 2, y);
              ctx.textAlign = "right";
              ctx.fillText(String(Math.round(sb.right)), right - 2, y);
            }
            ctx.textAlign = "center";
            ctx.fillStyle = look.faint;
            ctx.fillText(String(Math.round(g.width)), (left + right) / 2, y + 14);
          }
        } else if (!g) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.strokeStyle = look.faint;
          ctx.setLineDash([3, 3]);
          ctx.strokeRect(left + 2, top + 2, Math.max(4, right - left - 4), (metrics.ascender - metrics.descender) * scale - 4);
          ctx.setLineDash([]);
          ctx.fillStyle = look.muted;
          ctx.font = `12px ${look.font}`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(p.label, (left + right) / 2, baseline - (metrics.ascender * scale) / 2);
        }
        if (mode === "kerning" && next && next.kern !== 0) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.font = `11px ${look.font}`;
          ctx.textAlign = "center";
          ctx.textBaseline = "bottom";
          ctx.fillStyle = selected ? look.accent : look.muted;
          ctx.fillText(String(Math.round(next.kern)), PAD + next.x * scale, top - 3);
        }
        if (mode === "kerning" && selected && next) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.fillStyle = look.accent;
          ctx.fillRect(PAD + next.x * scale - 1, top - 2, 2, (metrics.ascender - metrics.descender) * scale + 4);
        }
      }
    });
  }, [lines, box, scroll, scale, metrics, selectedIndex, mode, view, editable, theme, source, layer, api, revision, lineHeight]);

  if (!source || !layer || !metrics || !table) return null;

  const select = (index: number) => {
    state.selected = index;
    state.signal.notify();
    const p = placed.find((q) => q.index === index);
    if (p?.name) api.glyph.set({ source, layer, glyph: p.name });
  };

  const hit = (e: React.PointerEvent | React.MouseEvent): Placed | null => {
    const r = canvasRef.current!.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top + scroll;
    const li = Math.floor((y - PAD) / lineHeight);
    const line = lines[li];
    if (!line) return null;
    return line.find((p) => x >= PAD + p.x * scale && x < PAD + (p.x + p.advance) * scale) ?? null;
  };

  const editGlyph = (name: string, side: "left" | "right", delta: number) => {
    const key = api.keys.glyph(source, layer, name);
    const g = lookup(name);
    if (!g) return;
    const bounds = api.glyphs.bounds(source, layer, name);
    const sb = sidebearings(g, bounds);
    if (!sb) return;
    const next = side === "left" ? withLeftSidebearing(g, bounds, sb.left + delta) : withRightSidebearing(g, bounds, sb.right + delta);
    api.transact({ key: side === "left" ? "edit.lsb" : "edit.rsb", vars: { glyph: name } }, (tx) => tx.set(key, next));
  };

  const editKern = (left: string, right: string, delta: number) => {
    const targets = allMasters ? sources : [source];
    api.transact({ key: "edit.kern", vars: { pair: `${left} ${right}` } }, (tx) => {
      for (const sid of targets) {
        const own = sid === source ? table : api.glyphs.kerning(sid);
        const change = kernChange(own, left, right, delta, state.exception);
        const key = api.keys.kern(sid, change.first, change.second);
        if (change.value === null) tx.delete(key);
        else tx.set(key, { kind: "kern", first: change.first, second: change.second, value: change.value });
      }
    });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const at = order.indexOf(selectedIndex);
    const mod = api.platform === "mac" ? e.metaKey : e.ctrlKey;
    const p = placed[at];
    const horizontal = e.key === "ArrowLeft" || e.key === "ArrowRight";
    const sign = e.key === "ArrowRight" ? 1 : -1;
    if (horizontal && mode !== "text" && !editable && (e.altKey || mod)) {
      e.preventDefault();
      return;
    }
    if (horizontal && mode === "spacing" && p?.name && (e.altKey || mod)) {
      e.preventDefault();
      editGlyph(p.name, e.altKey ? "left" : "right", sign * stepOf(e));
      return;
    }
    if (horizontal && mode === "kerning" && e.altKey && p?.name) {
      const next = placed[at + 1];
      if (next?.name) {
        e.preventDefault();
        editKern(p.name, next.name, sign * stepOf(e));
      }
      return;
    }
    if (horizontal && !e.altKey && !mod) {
      e.preventDefault();
      const n = Math.max(0, Math.min(order.length - 1, at + sign));
      if (order[n] !== undefined) select(order[n]);
      return;
    }
    if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      if (order.length) select(order[e.key === "Home" ? 0 : order.length - 1]);
      return;
    }
    if (e.key === "Enter" && p?.name) {
      e.preventDefault();
      api.glyph.set({ source, layer, glyph: p.name });
      void api.commands.execute("glyphs.edit");
    }
  };

  const sel = placed.find((q) => q.index === selectedIndex);
  const nextAfter = sel ? placed[placed.indexOf(sel) + 1] : undefined;
  const pairInfo = mode === "kerning" && editable && sel?.name && nextAfter?.name ? kernLookup(table, sel.name, nextAfter.name) : null;
  const designspace = api.document.get<DesignspaceRecord>(api.keys.designspace());
  const placeValue = state.place.kind === "master" ? `m:${source}` : state.place.kind === "instance" ? `i:${state.place.index}` : "c";
  const setPlace = (place: Place) => {
    state.place = place;
    state.signal.notify();
  };
  const customUser = state.place.kind === "custom" ? state.place.user : null;

  return (
    <div className="tv">
      <div className="tv-bar">
        <div className="tv-modes" role="group" aria-label={api.t("textview.mode")}>
          {MODES.map((m) => (
            <button key={m} type="button" className="tv-mode" aria-pressed={mode === m} onClick={() => api.settings.set("textview.mode", m)}>
              {api.t(`textview.${m}`)}
            </button>
          ))}
        </div>
        {sources.length > 1 && (
          <Select
            className="tv-field"
            aria-label={api.t("textview.place")}
            value={placeValue}
            options={[
              ...sources.map((sid) => ({ value: `m:${sid}`, label: api.document.get<SourceRecord>(api.keys.source(sid))?.name ?? sid, group: api.t("textview.masters") })),
              ...(typeof space !== "string" ? (designspace?.instances ?? []).map((inst, i) => ({ value: `i:${i}`, label: inst.styleName ?? inst.name, group: api.t("textview.instances") })) : []),
              ...(typeof space !== "string" ? [{ value: "c", label: api.t("textview.custom"), group: api.t("textview.other") }] : []),
            ]}
            onChange={(v) => {
              if (v.startsWith("m:")) {
                api.master.set(v.slice(2));
                setPlace({ kind: "master" });
              } else if (v.startsWith("i:")) setPlace({ kind: "instance", index: Number(v.slice(2)) });
              else if (typeof space !== "string") {
                const start = location ?? Object.fromEntries(space.axes.map((a) => [a.name, api.interpolation.userToDesign(a, a.default)]));
                setPlace({ kind: "custom", user: Object.fromEntries(space.axes.map((a) => [a.name, Math.round(api.interpolation.designToUser(a, start[a.name] ?? a.default))])) });
              }
            }}
          />
        )}
        {(mode === "text" || proof) && (
          <>
            <TextNumber api={api} setting="textview.leading" label="textview.leading" min={60} max={300} icon={AlignVerticalSpaceBetween} />
            <TextNumber api={api} setting="textview.tracking" label="textview.tracking" min={-200} max={1000} icon={AlignHorizontalSpaceBetween} />
          </>
        )}
        <label className="tv-size" data-off={mode === "waterfall" || undefined}>
          <span className="tv-size-label">{api.t("textview.size")}</span>
          <input type="range" aria-label={api.t("textview.size")} min={16} max={400} step={4} value={size} onChange={(e) => api.settings.set("textview.size", Number(e.target.value))} />
        </label>
      </div>
      {customUser && typeof space !== "string" && (
        <div className="tv-axes" role="group" aria-label={api.t("textview.custom")}>
          {space.axes
            .filter((a) => !a.hidden)
            .map((a) => {
              const value = customUser[a.name] ?? a.default;
              const span = a.maximum - a.minimum;
              return (
                <label key={a.name} className="tv-axis">
                  <span className="tv-axis-name">{a.name}</span>
                  <input
                    type="range"
                    min={a.minimum}
                    max={a.maximum}
                    step={span >= 50 ? 1 : span / 500}
                    value={value}
                    onChange={(e) => setPlace({ kind: "custom", user: { ...customUser, [a.name]: Number(e.target.value) } })}
                  />
                  <span className="tv-axis-value">{span >= 50 ? Math.round(value) : value.toFixed(1)}</span>
                </label>
              );
            })}
        </div>
      )}
      {typeof space === "string" && space !== "single" && <p className="tv-note">{api.t(space === "noDefault" ? "textview.noDefault" : "textview.duplicate")}</p>}
      <textarea
        className="tv-input"
        value={text}
        rows={2}
        spellCheck={false}
        aria-label={api.t("textview.input")}
        onChange={(e) => setText(api, e.target.value, state.selected)}
      />
      {mode !== "text" && !editable && (
        <div className="tv-pair">
          <span>{api.t("textview.pickMaster")}</span>
        </div>
      )}
      {mode === "kerning" && editable && (
        <div className="tv-pair" aria-live="polite">
          {sel?.name && nextAfter?.name ? (
            <span>
              {pairInfo
                ? api.t("textview.pairKern", { left: sel.name, right: nextAfter.name, value: pairInfo.value, first: groupLabel(pairInfo.first), second: groupLabel(pairInfo.second) })
                : api.t("textview.pairNone", { left: sel.name, right: nextAfter.name })}
            </span>
          ) : (
            <span>{api.t("textview.pickPair")}</span>
          )}
          <label className="tv-check">
            <input
              type="checkbox"
              checked={state.exception}
              onChange={(e) => {
                state.exception = e.target.checked;
                state.signal.notify();
              }}
            />
            {api.t("textview.exception")}
          </label>
          {sources.length > 1 && (
            <label className="tv-check">
              <input type="checkbox" checked={allMasters} onChange={(e) => api.settings.set("textview.all-masters", e.target.checked)} />
              {api.t("textview.allMasters")}
            </label>
          )}
          <span className="tv-hint">{api.t(api.platform === "mac" ? "textview.kernHintMac" : "textview.kernHint")}</span>
        </div>
      )}
      {mode === "spacing" && editable && (
        <div className="tv-pair">
          <span>{sel?.name ? glyphTitle(sel.name, glyphChar(lookup(sel.name)?.unicodes[0] ?? null)) : api.t("textview.pickGlyph")}</span>
          <span className="tv-hint">{api.t(api.platform === "mac" ? "textview.spacingHintMac" : "textview.spacingHint")}</span>
        </div>
      )}
      {proof && <Proofs api={api} kind={mode} text={text} byUnicode={byUnicode} source={source} sources={sources} view={view} kern={kernAt} size={size} tracking={tracking} leading={leading} />}
      <div
        ref={hostRef}
        hidden={proof}
        className="tv-stage"
        tabIndex={0}
        role="application"
        aria-label={api.t("textview.stage")}
        onKeyDown={onKeyDown}
        onWheel={(e) => setScroll((s) => Math.max(0, Math.min(Math.max(0, total - box[1]), s + e.deltaY)))}
        onPointerDown={(e) => {
          const p = hit(e);
          if (p) select(p.index);
        }}
        onDoubleClick={(e) => {
          const p = hit(e);
          if (p?.name) {
            api.glyph.set({ source, layer, glyph: p.name });
            void api.commands.execute("glyphs.edit");
          }
        }}
      >
        <canvas ref={canvasRef} className="tv-canvas" />
      </div>
    </div>
  );
}
