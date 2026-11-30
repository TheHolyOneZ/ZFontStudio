import { gsap } from "gsap";
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import type { StageAccess } from "../core/api.ts";

export const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function useIndicator(container: RefObject<HTMLElement | null>, activeSelector: string, key: unknown) {
  const placed = useRef(false);

  const place = (animate: boolean) => {
    const root = container.current;
    const marker = root?.querySelector<HTMLElement>(":scope > .zs-indicator");
    if (!root || !marker) return;
    const active = root.querySelector<HTMLElement>(activeSelector);
    if (!active) {
      gsap.to(marker, { autoAlpha: 0, duration: animate && !reducedMotion() ? 0.12 : 0, overwrite: "auto" });
      placed.current = false;
      return;
    }
    const target = { x: active.offsetLeft, y: active.offsetTop, width: active.offsetWidth, height: active.offsetHeight };
    if (!animate || !placed.current || reducedMotion()) {
      gsap.set(marker, { ...target, autoAlpha: 1 });
      gsap.killTweensOf(marker);
    } else {
      gsap.to(marker, { ...target, autoAlpha: 1, duration: 0.26, ease: "power3.out", overwrite: "auto" });
    }
    placed.current = true;
  };

  useLayoutEffect(() => {
    place(true);
  }, [key]);

  useEffect(() => {
    const root = container.current;
    if (!root) return;
    const ro = new ResizeObserver(() => place(false));
    ro.observe(root);
    return () => ro.disconnect();
  }, [container]);
}

export function foldOpen(el: HTMLElement, open: boolean, done?: () => void) {
  if (reducedMotion()) {
    gsap.set(el, { height: open ? "auto" : 0, autoAlpha: open ? 1 : 0, clearProps: open ? "height,visibility,opacity" : "" });
    done?.();
    return;
  }
  if (open) {
    gsap.fromTo(el, { height: 0, autoAlpha: 0, overflow: "hidden" }, { height: "auto", autoAlpha: 1, duration: 0.24, ease: "power2.out", overwrite: true, clearProps: "height,visibility,opacity,overflow", onComplete: done });
  } else {
    gsap.to(el, { height: 0, autoAlpha: 0, overflow: "hidden", duration: 0.2, ease: "power2.inOut", overwrite: true, onComplete: done });
  }
}

export function useStageHold(stage: StageAccess, key: string, active: boolean) {
  const pending = useRef<number | undefined>(undefined);
  if (active) stage.hold(key);
  useLayoutEffect(() => {
    if (!active) return;
    window.clearTimeout(pending.current);
    stage.hold(key);
    return () => {
      pending.current = window.setTimeout(() => stage.release(key), 0);
    };
  }, [stage, key, active]);
}

export function useEntrance(stage: StageAccess, root: RefObject<HTMLElement | null>, build: (tl: gsap.core.Timeline) => void, ignore?: string) {
  const recipe = useRef(build);
  recipe.current = build;
  useLayoutEffect(() => {
    if (!root.current || reducedMotion()) return;
    const tl = gsap.timeline({ paused: true, defaults: { ease: "power3.out" } });
    const ctx = gsap.context(() => recipe.current(tl), root);
    const cancel = stage.whenFree(() => tl.play(), ignore);
    return () => {
      cancel();
      tl.kill();
      ctx.revert();
    };
  }, [stage, root, ignore]);
}
