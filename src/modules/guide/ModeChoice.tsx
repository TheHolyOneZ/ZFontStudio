import { useRef } from "react";
import { gsap } from "gsap";
import { ArrowRight } from "lucide-react";
import type { Mode, SlotProps } from "../../core/api.ts";
import { useModalFocus } from "../../ui/Dialog.tsx";
import { useSetting } from "../../ui/hooks.ts";
import { ModeSketch } from "../../ui/ModeSketch.tsx";
import { reducedMotion, useEntrance, useStageHold } from "../../ui/motion.ts";
import "./guide.css";

const HOLD = "mode-choice";

export function ModeChoice({ api }: SlotProps) {
  const chosen = useSetting<boolean>(api, "core.modeChosen");
  const ref = useRef<HTMLElement>(null);
  const leaving = useRef(false);
  const open = !chosen;
  useModalFocus(ref, open);
  useStageHold(api.stage, HOLD, open);
  useEntrance(
    api.stage,
    ref,
    (tl) => {
      tl.from(ref.current, { autoAlpha: 0, y: 10, duration: 0.5 }, 0).from(".gd-mode-option", { autoAlpha: 0, y: 14, duration: 0.6, stagger: 0.08 }, 0.12);
    },
    HOLD,
  );
  if (!open) return null;

  const pick = (mode: Mode) => {
    if (leaving.current) return;
    leaving.current = true;
    api.setMode(mode);
    const commit = () => api.settings.set("core.modeChosen", true);
    if (reducedMotion() || !ref.current) return commit();
    gsap.to(ref.current, { autoAlpha: 0, y: -6, scale: 0.985, duration: 0.24, ease: "power2.in", onComplete: commit });
  };

  return (
    <div className="gd-choice-scrim">
      <section ref={ref} className="gd-mode" role="dialog" aria-modal="true" aria-labelledby="gd-mode-title">
        <header className="gd-mode-head">
          <h2 id="gd-mode-title" className="gd-mode-title">
            {api.t("mode.question")}
          </h2>
          <p className="gd-mode-lead">{api.t("mode.lead")}</p>
        </header>
        <div className="gd-mode-options">
          {(["beginner", "designer"] as const).map((mode) => (
            <div key={mode} className="gd-mode-shell">
              <button type="button" className="gd-mode-option" onClick={() => pick(mode)} autoFocus={mode === "beginner"}>
                <span className="gd-mode-art">
                  <ModeSketch kind={mode} />
                </span>
                <span className="gd-mode-text">
                  <span className="gd-mode-name">{api.t(`mode.${mode}`)}</span>
                  <span className="gd-mode-desc">{api.t(mode === "beginner" ? "mode.beginnerDesc" : "mode.designerDesc")}</span>
                </span>
                <span className="gd-mode-go" aria-hidden="true">
                  <ArrowRight size={14} strokeWidth={1.75} />
                </span>
              </button>
            </div>
          ))}
        </div>
        <p className="gd-mode-note">{api.t("mode.note")}</p>
      </section>
    </div>
  );
}
