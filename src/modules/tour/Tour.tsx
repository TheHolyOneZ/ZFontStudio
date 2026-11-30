import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createSignal, type Mode, type SlotProps, type StudioApi } from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { useSetting } from "../../ui/hooks.ts";
import { seenSetting, STEPS, type TourStep } from "./steps.ts";
import "./tour.css";

interface TourState {
  open: boolean;
  index: number;
  readonly signal: ReturnType<typeof createSignal>;
}

const states = new WeakMap<StudioApi, TourState>();

export function tourState(api: StudioApi): TourState {
  let s = states.get(api);
  if (!s) {
    s = { open: false, index: 0, signal: createSignal() };
    states.set(api, s);
  }
  return s;
}

export function startTour(api: StudioApi) {
  const s = tourState(api);
  s.open = true;
  s.index = 0;
  s.signal.notify();
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

function find(step: TourStep): Box | null {
  if (!step.target) return null;
  const el = document.querySelector(step.target);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
}

const CARD_W = 320;
const GAP = 14;

function place(box: Box | null, card: { w: number; h: number }): { left: number; top: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (!box) return { left: (vw - card.w) / 2, top: (vh - card.h) / 2 };
  const clampX = (x: number) => Math.min(Math.max(12, x), vw - card.w - 12);
  const clampY = (y: number) => Math.min(Math.max(12, y), vh - card.h - 12);
  if (box.y + box.h + GAP + card.h < vh) return { left: clampX(box.x), top: box.y + box.h + GAP };
  if (box.x + box.w + GAP + card.w < vw) return { left: box.x + box.w + GAP, top: clampY(box.y) };
  if (box.x - GAP - card.w > 0) return { left: box.x - GAP - card.w, top: clampY(box.y) };
  return { left: clampX(box.x), top: clampY(box.y - GAP - card.h) };
}

export function Tour({ api }: SlotProps) {
  const state = tourState(api);
  useSyncExternalStore(state.signal.subscribe, state.signal.version);
  const mode = useSetting<Mode>(api, "core.mode");
  const chosen = useSetting<boolean>(api, "core.modeChosen");
  const seen = useSetting<boolean>(api, seenSetting(mode));
  const project = useSyncExternalStore(api.document.subscribe, () => !!api.project.current());
  const [box, setBox] = useState<Box | null>(null);
  const [card, setCard] = useState({ w: CARD_W, h: 160 });
  const cardRef = useRef<HTMLDivElement>(null);
  const steps = STEPS[mode].filter((s) => s.target === null || document.querySelector(s.target));

  useEffect(() => {
    if (!state.open && chosen && project && !seen) {
      const t = window.setTimeout(() => startTour(api), 400);
      return () => window.clearTimeout(t);
    }
  }, [api, state.open, chosen, project, seen]);

  const step = state.open ? steps[Math.min(state.index, steps.length - 1)] : undefined;

  useLayoutEffect(() => {
    if (!step) return;
    const update = () => setBox(find(step));
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [step]);

  useLayoutEffect(() => {
    const el = cardRef.current;
    if (el) setCard({ w: el.offsetWidth, h: el.offsetHeight });
  }, [step, box]);

  if (!step) return null;
  const close = () => {
    api.settings.set(seenSetting(mode), true);
    state.open = false;
    state.signal.notify();
  };
  const go = (delta: number) => {
    const next = state.index + delta;
    if (next >= steps.length) return close();
    state.index = Math.max(0, next);
    state.signal.notify();
  };
  const last = state.index >= steps.length - 1;
  const pos = place(box, card);
  const pad = 6;
  const mod = api.platform === "mac" ? "⌘" : "Ctrl";
  return (
    <div
      className="tour"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          close();
        } else if (e.key === "ArrowRight") go(1);
        else if (e.key === "ArrowLeft") go(-1);
      }}
    >
      {box ? <div className="tour-hole" style={{ left: box.x - pad, top: box.y - pad, width: box.w + pad * 2, height: box.h + pad * 2 }} /> : <div className="tour-dim" />}
      <div ref={cardRef} className="tour-card" role="dialog" aria-modal="true" aria-labelledby="tour-title" style={{ left: pos.left, top: pos.top, width: CARD_W }}>
        <p className="tour-count">{api.t("tour.count", { step: state.index + 1, total: steps.length })}</p>
        <h2 id="tour-title" className="tour-title">
          {api.t(step.title)}
        </h2>
        <p className="tour-body">{api.t(step.body, { mod })}</p>
        <div className="tour-actions">
          <button type="button" className="tour-skip" onClick={close}>
            {api.t("tour.skip")}
          </button>
          {state.index > 0 && <Button onClick={() => go(-1)}>{api.t("tour.back")}</Button>}
          <Button tone="primary" autoFocus key={state.index} onClick={() => go(1)}>
            {last ? api.t("tour.done") : api.t("tour.next")}
          </Button>
        </div>
      </div>
    </div>
  );
}
