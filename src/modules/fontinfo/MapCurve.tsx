import { useRef, useState } from "react";
import type { AxisRecord, StudioApi } from "../../core/api.ts";
import { curvePoints, movePointTo, withoutPoint, withPointAt, type MapPair } from "./axes.ts";

const W = 320;
const H = 150;
const PAD = 14;

export function MapCurve({ api, axis, onChange }: { api: StudioApi; axis: AxisRecord; onChange: (map: readonly MapPair[]) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ index: number; pairs: readonly MapPair[] } | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const pairs = drag?.pairs ?? curvePoints(axis);
  const lo = Math.min(...pairs.map((p) => p[1]));
  const hi = Math.max(...pairs.map((p) => p[1]));
  const span = hi - lo || 1;
  const x = (u: number) => PAD + ((u - axis.minimum) / (axis.maximum - axis.minimum || 1)) * (W - PAD * 2);
  const y = (d: number) => H - PAD - ((d - lo) / span) * (H - PAD * 2);
  const at = (e: { clientX: number; clientY: number }): MapPair => {
    const r = svg.current!.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const py = ((e.clientY - r.top) / r.height) * H;
    return [axis.minimum + ((px - PAD) / (W - PAD * 2)) * (axis.maximum - axis.minimum), lo + ((H - PAD - py) / (H - PAD * 2)) * span];
  };
  const commit = (next: readonly MapPair[]) => onChange(next);
  const onKey = (e: React.KeyboardEvent, i: number) => {
    const step = e.shiftKey ? 10 : 1;
    const [u, d] = pairs[i];
    const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
    if (move) {
      e.preventDefault();
      commit(movePointTo(pairs, i, u + move[0], d + move[1]));
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      commit(withoutPoint(pairs, i));
    }
  };
  const current = drag?.index ?? focused;
  return (
    <figure className="fi-curve">
      <svg
        ref={svg}
        viewBox={`0 0 ${W} ${H}`}
        role="group"
        aria-label={api.t("fontinfo.curve", { axis: axis.name })}
        onDoubleClick={(e) => {
          const [u] = at(e);
          commit(withPointAt(pairs, u));
        }}
        onPointerMove={(e) => {
          if (!drag) return;
          const [u, d] = at(e);
          setDrag({ index: drag.index, pairs: movePointTo(drag.pairs, drag.index, u, d) });
        }}
        onPointerUp={() => {
          if (drag) commit(drag.pairs);
          setDrag(null);
        }}
        onPointerCancel={() => setDrag(null)}
      >
        <line className="fi-curve-base" x1={x(axis.minimum)} y1={y(lo)} x2={x(axis.maximum)} y2={y(hi)} />
        <polyline className="fi-curve-line" points={pairs.map(([u, d]) => `${x(u)},${y(d)}`).join(" ")} />
        {pairs.map(([u, d], i) => (
          <circle
            key={i}
            className="fi-curve-point"
            cx={x(u)}
            cy={y(d)}
            r={5}
            tabIndex={0}
            role="slider"
            aria-label={api.t("fontinfo.curvePoint", { user: Math.round(u * 100) / 100 })}
            aria-valuenow={d}
            onFocus={() => setFocused(i)}
            onBlur={() => setFocused(null)}
            onKeyDown={(e) => onKey(e, i)}
            onDoubleClick={(e) => {
              e.stopPropagation();
              commit(withoutPoint(pairs, i));
            }}
            onPointerDown={(e) => {
              if (e.button !== 0 || e.detail > 1) return;
              e.currentTarget.ownerSVGElement?.setPointerCapture(e.pointerId);
              setDrag({ index: i, pairs });
            }}
          />
        ))}
      </svg>
      <figcaption className="fi-note">
        {current !== null && pairs[current] ? `${Math.round(pairs[current][0] * 100) / 100} = ${Math.round(pairs[current][1] * 100) / 100}` : api.t("fontinfo.curveHint")}
      </figcaption>
    </figure>
  );
}
