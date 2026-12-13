import { useState, useSyncExternalStore } from "react";
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  FlipHorizontal2,
  FlipVertical2,
  RotateCcw,
  RotateCw,
  SquaresExclude,
  SquaresIntersect,
  SquaresSubtract,
  SquaresUnite,
  type LucideIcon,
} from "lucide-react";
import { flipContours, rotateAround, scaleAround, skewAround, transformGlyph, translate, type CombineOp, type GlyphRecord, type SlotProps, type StudioApi, type TKey, type Transform as Matrix } from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { alignCount, alignSelection, distributeSelection, expandSelection, parseRef, transformSelection, type AlignMode } from "./geometry.ts";
import { isLocked } from "./layers.ts";
import { canCombine, combine } from "./outline.ts";
import { currentGlyph, glyphKey, sessionFor } from "./session.ts";

const ORIGINS = ["tl", "t", "tr", "l", "c", "r", "bl", "b", "br"] as const;
type Origin = (typeof ORIGINS)[number];

const ALIGN: readonly (readonly [AlignMode, TKey, LucideIcon])[] = [
  ["left", "align.left", AlignStartVertical],
  ["centerX", "align.centerX", AlignCenterVertical],
  ["right", "align.right", AlignEndVertical],
  ["top", "align.top", AlignStartHorizontal],
  ["centerY", "align.centerY", AlignCenterHorizontal],
  ["bottom", "align.bottom", AlignEndHorizontal],
];

const DISTRIBUTE: readonly (readonly ["x" | "y", TKey, LucideIcon])[] = [
  ["x", "align.distributeX", AlignHorizontalDistributeCenter],
  ["y", "align.distributeY", AlignVerticalDistributeCenter],
];

const COMBINE: readonly (readonly [CombineOp, TKey, LucideIcon])[] = [
  ["union", "command.union", SquaresUnite],
  ["subtract", "command.subtract", SquaresSubtract],
  ["intersect", "command.intersect", SquaresIntersect],
  ["exclude", "command.exclude", SquaresExclude],
];

interface Box {
  xMin: number;
  yMin: number;
  xMax: number;
  yMax: number;
}

function selectionBox(api: StudioApi, g: GlyphRecord): Box | null {
  const s = sessionFor(api);
  let b: Box | null = null;
  const add = (x: number, y: number) => {
    b = b ? { xMin: Math.min(b.xMin, x), yMin: Math.min(b.yMin, y), xMax: Math.max(b.xMax, x), yMax: Math.max(b.yMax, y) } : { xMin: x, yMin: y, xMax: x, yMax: y };
  };
  if (s.selection.size > 0) {
    for (const id of expandSelection(g, s.selection)) {
      if (id.startsWith("a:")) {
        const a = g.anchors[Number(id.slice(2))];
        if (a) add(a.x, a.y);
        continue;
      }
      if (id.startsWith("k:")) {
        const c = g.components[Number(id.slice(2))];
        if (c) add(c.transform[4], c.transform[5]);
        continue;
      }
      const { contour, point } = parseRef(id);
      const p = g.contours[contour]?.points[point];
      if (p) add(p.x, p.y);
    }
    return b;
  }
  const ref = api.glyph.get();
  const full = ref ? api.glyphs.bounds(ref.source, ref.layer, g.name) : null;
  if (full) return full;
  for (const c of g.contours) for (const p of c.points) add(p.x, p.y);
  return b ?? { xMin: 0, yMin: 0, xMax: g.width, yMax: 0 };
}

function originOf(box: Box, o: Origin): [number, number] {
  const x = o.endsWith("l") ? box.xMin : o.endsWith("r") ? box.xMax : (box.xMin + box.xMax) / 2;
  const y = o.startsWith("t") ? box.yMax : o.startsWith("b") ? box.yMin : (box.yMin + box.yMax) / 2;
  return [x, y];
}

function parse(text: string): number | null {
  const n = Number(text.trim().replace(",", "."));
  return text.trim() !== "" && Number.isFinite(n) ? n : null;
}

function Input({ label, value, onChange, onEnter, suffix }: { label: string; value: string; onChange: (v: string) => void; onEnter: () => void; suffix?: string }) {
  return (
    <label className="tf-input">
      <span className="tf-input-label">{label}</span>
      <span className="tf-input-box">
        <input className="zs-field-input zs-field-number" data-suffix={suffix ? "" : undefined} inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => e.key === "Enter" && onEnter()} />
        {suffix && <span className="tf-input-suffix">{suffix}</span>}
      </span>
    </label>
  );
}

export function TransformPanel({ api }: SlotProps) {
  const session = sessionFor(api);
  useSyncExternalStore(session.subscribe, session.version);
  useSyncExternalStore(api.document.subscribe, () => currentGlyph(api));
  const [origin, setOrigin] = useState<Origin>("c");
  const [mx, setMx] = useState("0");
  const [my, setMy] = useState("0");
  const [sx, setSx] = useState("100");
  const [sy, setSy] = useState("");
  const [angle, setAngle] = useState("15");
  const [skew, setSkew] = useState("10");
  const g = currentGlyph(api);
  if (!g || session.mounted === 0) return <p className="tf-empty">{api.t("transform.none")}</p>;
  const count = session.selection.size;
  const locked = isLocked(api);
  const movable = locked ? 0 : alignCount(g, session.selection);
  const arrange = (label: TKey, change: (now: GlyphRecord) => GlyphRecord) => {
    const key = glyphKey(api);
    const now = currentGlyph(api);
    if (!key || !now || isLocked(api)) return;
    const next = change(now);
    if (next !== now) api.transact({ key: label, vars: { glyph: now.name } }, (tx) => tx.set(key, next));
  };

  const apply = (label: TKey, build: (ox: number, oy: number) => Matrix | null) => {
    const key = glyphKey(api);
    const now = currentGlyph(api);
    if (!key || !now || isLocked(api)) return;
    const box = selectionBox(api, now);
    if (!box) return;
    const [ox, oy] = originOf(box, origin);
    const m = build(ox, oy);
    if (!m) return;
    const next = sessionFor(api).selection.size > 0 ? transformSelection(now, sessionFor(api).selection, m) : transformGlyph(now, null, m);
    api.transact({ key: label, vars: { glyph: now.name } }, (tx) => tx.set(key, next));
  };

  const move = () => apply("edit.moveBy", () => {
    const dx = parse(mx) ?? 0;
    const dy = parse(my) ?? 0;
    return dx === 0 && dy === 0 ? null : translate(dx, dy);
  });
  const scale = () => apply("edit.scale", (ox, oy) => {
    const x = parse(sx);
    const y = parse(sy) ?? x;
    if (x === null || y === null || x === 0 || y === 0 || (x === 100 && y === 100)) return null;
    return scaleAround(x / 100, y / 100, ox, oy);
  });
  const rotate = (dir: 1 | -1) => apply("edit.rotate", (ox, oy) => {
    const a = parse(angle);
    return a === null || a === 0 ? null : rotateAround(a * dir, ox, oy);
  });
  const slant = () => apply("edit.skew", (ox, oy) => {
    const a = parse(skew);
    return a === null || a === 0 || Math.abs(a) >= 89 ? null : skewAround(a, ox, oy);
  });
  const flip = (axis: "x" | "y") => {
    const key = glyphKey(api);
    const now = currentGlyph(api);
    if (!key || !now || isLocked(api)) return;
    if (sessionFor(api).selection.size > 0) {
      apply(axis === "x" ? "edit.flipHorizontal" : "edit.flipVertical", (ox, oy) => (axis === "x" ? scaleAround(-1, 1, ox, oy) : scaleAround(1, -1, ox, oy)));
      return;
    }
    const next = flipContours(now, null, axis);
    if (next !== now) api.transact({ key: axis === "x" ? "edit.flipHorizontal" : "edit.flipVertical", vars: { glyph: now.name } }, (tx) => tx.set(key, next));
  };

  return (
    <div className="tf">
      <p className="tf-scope">{count > 0 ? api.t("transform.scopeSelection", { count }) : api.t("transform.scopeGlyph")}</p>
      <div className="tf-origin-row">
        <div className="tf-origin" role="radiogroup" aria-label={api.t("transform.origin")}>
          {ORIGINS.map((o) => (
            <button key={o} type="button" role="radio" aria-checked={origin === o} aria-label={api.t(`transform.origin.${o}` as TKey)} className="tf-origin-dot" onClick={() => setOrigin(o)} />
          ))}
        </div>
        <span className="tf-origin-label">{api.t("transform.origin")}</span>
      </div>
      <div className="tf-row">
        <Input label="X" value={mx} onChange={setMx} onEnter={move} />
        <Input label="Y" value={my} onChange={setMy} onEnter={move} />
        <Button onClick={move}>{api.t("transform.move")}</Button>
      </div>
      <div className="tf-row">
        <Input label="X" value={sx} onChange={setSx} onEnter={scale} suffix="%" />
        <Input label="Y" value={sy} onChange={setSy} onEnter={scale} suffix="%" />
        <Button onClick={scale}>{api.t("transform.scale")}</Button>
      </div>
      <div className="tf-row">
        <Input label={api.t("transform.angle")} value={angle} onChange={setAngle} onEnter={() => rotate(1)} suffix="°" />
        <Button className="tf-icon" aria-label={api.t("transform.rotateLeft")} title={api.t("transform.rotateLeft")} onClick={() => rotate(1)}>
          <RotateCcw size={14} />
        </Button>
        <Button className="tf-icon" aria-label={api.t("transform.rotateRight")} title={api.t("transform.rotateRight")} onClick={() => rotate(-1)}>
          <RotateCw size={14} />
        </Button>
      </div>
      <div className="tf-row">
        <Input label={api.t("transform.angle")} value={skew} onChange={setSkew} onEnter={slant} suffix="°" />
        <Button onClick={slant}>{api.t("transform.skew")}</Button>
      </div>
      <div className="tf-row tf-row-end">
        <Button className="tf-icon" aria-label={api.t("command.flipHorizontal")} title={api.t("command.flipHorizontal")} onClick={() => flip("x")}>
          <FlipVertical2 size={14} />
        </Button>
        <Button className="tf-icon" aria-label={api.t("command.flipVertical")} title={api.t("command.flipVertical")} onClick={() => flip("y")}>
          <FlipHorizontal2 size={14} />
        </Button>
      </div>
      <div className="tf-section">
        <span className="tf-label">{api.t("transform.align")}</span>
        <div className="tf-grid">
          {ALIGN.map(([mode, label, Icon]) => (
            <Button key={mode} className="tf-icon" aria-label={api.t(label)} title={api.t(label)} disabled={movable < 2} onClick={() => arrange("edit.align", (now) => alignSelection(now, session.selection, mode))}>
              <Icon size={14} />
            </Button>
          ))}
          {DISTRIBUTE.map(([axis, label, Icon]) => (
            <Button key={axis} className="tf-icon" aria-label={api.t(label)} title={api.t(label)} disabled={movable < 3} onClick={() => arrange("edit.distribute", (now) => distributeSelection(now, session.selection, axis))}>
              <Icon size={14} />
            </Button>
          ))}
        </div>
      </div>
      <div className="tf-section">
        <span className="tf-label">{api.t("transform.combine")}</span>
        <div className="tf-grid">
          {COMBINE.map(([op, label, Icon]) => (
            <Button key={op} className="tf-icon" aria-label={api.t(label)} title={api.t(label)} disabled={!canCombine(api)} onClick={() => void combine(api, op)}>
              <Icon size={14} />
            </Button>
          ))}
        </div>
        <p className="tf-note">{api.t("transform.combineHint")}</p>
      </div>
    </div>
  );
}
