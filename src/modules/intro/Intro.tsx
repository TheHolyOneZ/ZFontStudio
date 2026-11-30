import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { gsap } from "gsap";
import { DrawSVGPlugin } from "gsap/DrawSVGPlugin";
import type { SlotProps } from "../../core/api.ts";
import { reducedMotion, useStageHold } from "../../ui/motion.ts";
import { BASELINE, MARK_HEIGHT, MARK_TOP, MARK_WIDTH, S_HANDLES, S_NODES, S_PATH, SELECTED, Z_PATH } from "./mark.ts";
import "./intro.css";

gsap.registerPlugin(DrawSVGPlugin);

let played = false;

const NODE = 18;

export function Intro({ api }: SlotProps) {
  const [show, setShow] = useState(() => !played && api.settings.get<boolean>("intro.enabled") && !reducedMotion());
  const root = useRef<HTMLDivElement>(null);
  const timeline = useRef<gsap.core.Timeline | null>(null);
  useStageHold(api.stage, "intro", show);

  useLayoutEffect(() => {
    if (!show || !root.current) return;
    played = true;
    const free = () => api.stage.release("intro");
    const q = gsap.utils.selector(root.current);
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: "power3.out" }, onComplete: () => setShow(false) });
      tl.set(q(".intro-z"), { fillOpacity: 0 })
        .set(q(".intro-mark"), { opacity: 1 })
        .set(q(".intro-node"), { scale: 0, transformOrigin: "50% 50%" })
        .set(q(".intro-dot"), { scale: 0, transformOrigin: "50% 50%" })
        .fromTo(q(".intro-baseline"), { drawSVG: "50% 50%" }, { drawSVG: "0% 100%", duration: 0.6, ease: "power2.inOut" }, 0)
        .fromTo(q(".intro-z"), { drawSVG: "0%" }, { drawSVG: "100%", duration: 0.8, ease: "power2.inOut" }, 0.12)
        .to(q(".intro-z"), { fillOpacity: 1, strokeOpacity: 0, duration: 0.4 }, 0.72)
        .fromTo(q(".intro-s"), { drawSVG: "0%" }, { drawSVG: "100%", duration: 0.9, ease: "power2.inOut" }, 0.4)
        .to(q(".intro-node"), { scale: 1, duration: 0.32, ease: "back.out(2.2)", stagger: 0.025 }, 0.9)
        .fromTo(q(".intro-handle"), { drawSVG: "0%" }, { drawSVG: "100%", duration: 0.3, stagger: 0.03 }, 1.12)
        .to(q(".intro-dot"), { scale: 1, duration: 0.26, ease: "back.out(2)", stagger: 0.03 }, 1.22)
        .to(q(".intro-node-selected"), { fill: "var(--accent)", stroke: "var(--accent)", duration: 0.2 }, 1.5)
        .fromTo(q(".intro-node-selected"), { scale: 1 }, { scale: 1.35, duration: 0.14, yoyo: true, repeat: 1, ease: "power2.out" }, 1.5)
        .fromTo(q(".intro-word"), { autoAlpha: 0, y: 8, fontVariationSettings: "'wght' 150" }, { autoAlpha: 1, y: 0, fontVariationSettings: "'wght' 560", duration: 0.9, ease: "power2.out" }, 1.2)
        .addLabel("out", 2.35)
        .call(free, [], "out")
        .to(q(".intro-mark"), { scale: 1.035, autoAlpha: 0, duration: 0.3, ease: "power2.in" }, "out")
        .to(root.current, { autoAlpha: 0, duration: 0.38, ease: "power1.inOut" }, "out+=0.16");
      timeline.current = tl;
    }, root);
    return () => ctx.revert();
  }, [api, show]);

  useEffect(() => {
    if (!show) return;
    const skip = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      const tl = timeline.current;
      if (tl && tl.time() < tl.labels.out) {
        tl.seek("out");
        api.stage.release("intro");
      }
    };
    const swallow = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", skip, true);
    window.addEventListener("pointerdown", skip, true);
    window.addEventListener("keyup", swallow, true);
    return () => {
      window.removeEventListener("keydown", skip, true);
      window.removeEventListener("pointerdown", skip, true);
      window.removeEventListener("keyup", swallow, true);
    };
  }, [api, show]);

  if (!show) return null;
  return (
    <div ref={root} className="intro" aria-hidden="true">
      <div className="intro-mark">
        <svg className="intro-svg" viewBox={`-60 ${MARK_TOP} ${MARK_WIDTH + 120} ${MARK_HEIGHT}`} preserveAspectRatio="xMidYMid meet">
          <line className="intro-baseline" x1={-60} x2={MARK_WIDTH + 60} y1={BASELINE} y2={BASELINE} />
          <path className="intro-z" d={Z_PATH} />
          <path className="intro-s" d={S_PATH} />
          {S_HANDLES.map(([a, b], i) => (
            <line key={`h${i}`} className="intro-handle" x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />
          ))}
          {S_HANDLES.map(([, b], i) => (
            <circle key={`d${i}`} className="intro-dot" cx={b[0]} cy={b[1]} r={7} />
          ))}
          {S_NODES.map(([x, y], i) => (
            <rect key={`n${i}`} className={`intro-node${i === SELECTED ? " intro-node-selected" : ""}`} x={x - NODE / 2} y={y - NODE / 2} width={NODE} height={NODE} />
          ))}
        </svg>
        <p className="intro-word">{api.t("app.name")}</p>
      </div>
    </div>
  );
}
