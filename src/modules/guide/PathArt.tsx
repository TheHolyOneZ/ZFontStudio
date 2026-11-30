import { forwardRef, useImperativeHandle, useLayoutEffect, useRef } from "react";
import { gsap } from "gsap";
import { DrawSVGPlugin } from "gsap/DrawSVGPlugin";
import { reducedMotion } from "../../ui/motion.ts";
import type { PathId } from "./paths.ts";

gsap.registerPlugin(DrawSVGPlugin);

export interface ArtHandle {
  play(): void;
}

const PIXELS: [number, number][] = [];
for (let y = 12; y <= 84; y += 8) {
  for (let x = 44; x <= 116; x += 8) {
    const d = Math.hypot(x + 4 - 80, y + 4 - 48);
    if (d > 13 && d < 31) PIXELS.push([x, y]);
  }
}

const ICONS = [
  "M0 7c0-4 6-6 8-1 2-5 8-3 8 1 0 5-8 9-8 9S0 12 0 7z",
  "M8 0l2.4 5.2 5.6.6-4.2 3.8 1.2 5.6L8 12.4 3 15.2l1.2-5.6L0 5.8l5.6-.6z",
  "M1 8l7-7 7 7v8H1z M6 16v-5h4v5",
  "M8 0a8 8 0 1 0 0 16A8 8 0 0 0 8 0z M4.5 8.5l2.5 2.5 4.5-5",
  "M0 8h14 M9 3l5 5-5 5",
  "M12 11A7 7 0 0 1 5 1a7 7 0 1 0 7 10z",
];

function timeline(root: SVGSVGElement, kind: PathId): gsap.core.Timeline {
  const q = gsap.utils.selector(root);
  const tl = gsap.timeline({ paused: true, defaults: { ease: "power3.out" } });
  if (kind === "draw") {
    tl.fromTo(q(".pa-curve"), { drawSVG: "0%" }, { drawSVG: "100%", duration: 0.9, ease: "power2.inOut" }, 0)
      .fromTo(q(".pa-node"), { scale: 0 }, { scale: 1, duration: 0.3, ease: "back.out(2.4)", stagger: 0.12, transformOrigin: "50% 50%" }, 0.15)
      .fromTo(q(".pa-handle"), { drawSVG: "50% 50%" }, { drawSVG: "0% 100%", duration: 0.35 }, 0.55)
      .fromTo(q(".pa-dot"), { scale: 0 }, { scale: 1, duration: 0.25, ease: "back.out(2)", transformOrigin: "50% 50%" }, 0.7)
      .fromTo(q(".pa-selected"), { fill: "var(--panel-bg)" }, { fill: "var(--accent)", duration: 0.2 }, 0.85);
  } else if (kind === "handwriting") {
    tl.fromTo(q(".pa-ink"), { drawSVG: "0%" }, { drawSVG: "100%", duration: 1.3, ease: "power1.inOut" }, 0).fromTo(q(".pa-nib"), { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.2 }, 0);
  } else if (kind === "trace") {
    tl.fromTo(q(".pa-pixel"), { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.25, stagger: { each: 0.012, from: "random" } }, 0)
      .fromTo(q(".pa-trace"), { drawSVG: "0%" }, { drawSVG: "100%", duration: 0.8, ease: "power2.inOut", stagger: 0.15 }, 0.55)
      .to(q(".pa-pixel"), { autoAlpha: 0.35, duration: 0.4 }, 0.9);
  } else if (kind === "icons") {
    tl.fromTo(q(".pa-tile"), { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.3, stagger: 0.05 }, 0).fromTo(q(".pa-icon"), { drawSVG: "0%" }, { drawSVG: "100%", duration: 0.6, ease: "power2.inOut", stagger: 0.07 }, 0.12);
  } else {
    tl.fromTo(q(".pa-a-thin"), { drawSVG: "0%" }, { drawSVG: "100%", duration: 0.7, ease: "power2.inOut" }, 0)
      .fromTo(q(".pa-a-bold"), { drawSVG: "0%", strokeWidth: 2 }, { drawSVG: "100%", duration: 0.6, ease: "power2.inOut" }, 0.35)
      .to(q(".pa-a-bold"), { strokeWidth: 9, duration: 0.6, ease: "power2.inOut" }, 0.9);
  }
  return tl;
}

export const PathArt = forwardRef<ArtHandle, { kind: PathId; delay?: number; autoplay: boolean }>(function PathArt({ kind, delay = 0, autoplay }, ref) {
  const svg = useRef<SVGSVGElement>(null);
  const tl = useRef<gsap.core.Timeline | null>(null);

  useLayoutEffect(() => {
    if (!svg.current || reducedMotion()) return;
    const ctx = gsap.context(() => {
      tl.current = timeline(svg.current!, kind);
    }, svg);
    return () => {
      ctx.revert();
      tl.current = null;
    };
  }, [kind]);

  useLayoutEffect(() => {
    if (!autoplay || !tl.current) return;
    const call = gsap.delayedCall(delay, () => tl.current?.play(0));
    return () => {
      call.kill();
    };
  }, [autoplay, delay]);

  useImperativeHandle(ref, () => ({ play: () => tl.current?.play(0) }), []);

  return (
    <svg ref={svg} className={`pa pa-${kind}`} viewBox="0 0 160 96" aria-hidden="true">
      {kind === "draw" && (
        <>
          <line className="pa-metric" x1={8} x2={152} y1={78} y2={78} />
          <line className="pa-metric pa-faint" x1={8} x2={152} y1={18} y2={18} />
          <path className="pa-curve" d="M30 78 C30 34 58 18 82 18 S132 34 132 78" />
          <line className="pa-handle" x1={58} y1={18} x2={106} y2={18} />
          <circle className="pa-dot" cx={58} cy={18} r={2.6} />
          <circle className="pa-dot" cx={106} cy={18} r={2.6} />
          <rect className="pa-node" x={26.5} y={74.5} width={7} height={7} />
          <rect className="pa-node pa-selected" x={78.5} y={14.5} width={7} height={7} />
          <rect className="pa-node" x={128.5} y={74.5} width={7} height={7} />
        </>
      )}
      {kind === "handwriting" && (
        <>
          <line className="pa-metric" x1={8} x2={152} y1={70} y2={70} />
          <line className="pa-metric pa-faint" x1={8} x2={152} y1={44} y2={44} />
          <path className="pa-ink" d="M20 62 C26 42 40 40 40 54 C40 68 26 72 26 60 C26 48 42 44 46 60 C48 70 54 70 58 58 C64 38 68 18 64 18 C58 18 58 52 62 64 C64 72 78 72 80 60 C82 48 68 46 66 58 C70 68 84 70 90 58 C94 50 96 44 100 44 C96 52 96 70 104 68 C110 66 112 50 116 46 C114 56 116 70 124 68 C130 66 134 58 138 50" />
          <path className="pa-nib" d="M138 50 l10 -16 l4 3 l-10 16 z" />
        </>
      )}
      {kind === "trace" && (
        <>
          {PIXELS.map(([x, y]) => (
            <rect key={`${x}-${y}`} className="pa-pixel" x={x} y={y} width={7} height={7} />
          ))}
          <circle className="pa-trace" cx={80} cy={48} r={31} />
          <circle className="pa-trace" cx={80} cy={48} r={13} />
        </>
      )}
      {kind === "icons" &&
        ICONS.map((d, i) => (
          <g key={i} transform={`translate(${30 + (i % 3) * 42} ${16 + Math.floor(i / 3) * 40})`}>
            <rect className="pa-tile" x={-6} y={-6} width={28} height={28} rx={5} />
            <path className="pa-icon" d={d} />
          </g>
        ))}
      {kind === "licence" && (
        <>
          <line className="pa-metric" x1={8} x2={152} y1={78} y2={78} />
          <path className="pa-a-thin" d="M22 78 L46 18 L70 78 M31 57 L61 57" />
          <path className="pa-a-bold" d="M90 78 L114 18 L138 78 M99 57 L129 57" />
        </>
      )}
    </svg>
  );
});
