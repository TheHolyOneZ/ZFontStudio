import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { gsap } from "gsap";
import { Check, ChevronDown } from "lucide-react";
import { reducedMotion } from "./motion.ts";
import "./select.css";

export interface SelectOption {
  readonly value: string;
  readonly label: string;
  readonly group?: string;
  readonly disabled?: boolean;
}

interface SelectProps {
  readonly value: string;
  readonly options: readonly SelectOption[];
  readonly onChange: (value: string) => void;
  readonly id?: string;
  readonly className?: string;
  readonly disabled?: boolean;
  readonly placeholder?: string;
  readonly title?: string;
  readonly style?: CSSProperties;
  readonly "aria-label"?: string;
}

interface Place {
  readonly left: number;
  readonly top?: number;
  readonly bottom?: number;
  readonly minWidth: number;
  readonly maxHeight: number;
  readonly up: boolean;
}

const GAP = 4;
const EDGE = 8;

export function Select({ value, options, onChange, id, className, disabled, placeholder, title, style: triggerStyle, "aria-label": ariaLabel }: SelectProps) {
  const listId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [place, setPlace] = useState<Place | null>(null);
  const current = options.findIndex((o) => o.value === value);
  const shown = current >= 0 ? options[current].label : (placeholder ?? "");

  const usable = (i: number) => i >= 0 && i < options.length && !options[i].disabled;
  const step = (from: number, dir: 1 | -1, count = 1) => {
    let i = from;
    let best = from;
    for (let left = count; left > 0; ) {
      i += dir;
      if (i < 0 || i >= options.length) break;
      if (usable(i)) {
        best = i;
        left -= 1;
      }
    }
    return best;
  };
  const first = () => step(-1, 1);
  const last = () => step(options.length, -1);

  const show = () => {
    if (disabled || options.length === 0) return;
    setActive(usable(current) ? current : first());
    setOpen(true);
  };
  const close = (refocus: boolean) => {
    setOpen(false);
    setPlace(null);
    if (refocus) trigger.current?.focus();
  };
  const choose = (i: number) => {
    if (!usable(i)) return;
    if (options[i].value !== value) onChange(options[i].value);
    close(true);
  };

  const seek = (key: string, from: number): number => {
    const now = Date.now();
    const t = typed.current;
    t.text = now - t.at > 700 ? key.toLowerCase() : t.text + key.toLowerCase();
    t.at = now;
    const start = t.text.length === 1 ? from + 1 : from;
    for (let n = 0; n < options.length; n++) {
      const i = (start + n + options.length) % options.length;
      if (usable(i) && options[i].label.toLowerCase().startsWith(t.text)) return i;
    }
    return -1;
  };

  useLayoutEffect(() => {
    if (!open || !trigger.current) return;
    const r = trigger.current.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - GAP - EDGE;
    const above = r.top - GAP - EDGE;
    const want = Math.min(320, options.length * 30 + 10);
    const up = below < want && above > below;
    setPlace({
      left: r.left,
      top: up ? undefined : r.bottom + GAP,
      bottom: up ? window.innerHeight - r.top + GAP : undefined,
      minWidth: r.width,
      maxHeight: Math.max(120, Math.min(320, up ? above : below)),
      up,
    });
  }, [open, options.length]);

  useLayoutEffect(() => {
    const el = pop.current;
    if (!open || !place || !el) return;
    const r = el.getBoundingClientRect();
    if (r.right > window.innerWidth - EDGE) el.style.left = `${Math.max(EDGE, window.innerWidth - EDGE - r.width)}px`;
    if (reducedMotion()) return;
    const tween = gsap.fromTo(el, { autoAlpha: 0, y: place.up ? 4 : -4 }, { autoAlpha: 1, y: 0, duration: 0.14, ease: "power2.out" });
    return () => {
      tween.kill();
    };
  }, [open, place]);

  useLayoutEffect(() => {
    if (!open || active < 0) return;
    pop.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, active, place]);

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      const target = e.target as Node;
      if (trigger.current?.contains(target) || pop.current?.contains(target)) return;
      close(false);
    };
    const scrolled = (e: Event) => {
      if (pop.current && e.target instanceof Node && pop.current.contains(e.target)) return;
      close(false);
    };
    const resized = () => close(false);
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("scroll", scrolled, true);
    window.addEventListener("resize", resized);
    window.addEventListener("blur", resized);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("scroll", scrolled, true);
      window.removeEventListener("resize", resized);
      window.removeEventListener("blur", resized);
    };
  }, [open]);

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    const printable = e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
    const take = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " " || (e.altKey && e.key === "ArrowDown")) {
        take();
        show();
      } else if (printable) {
        take();
        const hit = seek(e.key, current);
        if (hit >= 0 && options[hit].value !== value) onChange(options[hit].value);
      }
      return;
    }
    if (e.key === "ArrowDown") (take(), setActive(step(active, 1)));
    else if (e.key === "ArrowUp") (take(), setActive(step(active, -1)));
    else if (e.key === "PageDown") (take(), setActive(step(active, 1, 8)));
    else if (e.key === "PageUp") (take(), setActive(step(active, -1, 8)));
    else if (e.key === "Home") (take(), setActive(first()));
    else if (e.key === "End") (take(), setActive(last()));
    else if (e.key === "Enter" || e.key === " ") (take(), choose(active));
    else if (e.key === "Escape") (take(), close(true));
    else if (e.key === "Tab") close(false);
    else if (printable) {
      take();
      const hit = seek(e.key, active);
      if (hit >= 0) setActive(hit);
    }
  };

  const style: CSSProperties | undefined = place
    ? { left: place.left, top: place.top, bottom: place.bottom, minWidth: place.minWidth, maxHeight: place.maxHeight, transformOrigin: place.up ? "50% 100%" : "50% 0" }
    : undefined;

  return (
    <>
      <button
        ref={trigger}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        aria-label={ariaLabel}
        title={title}
        style={triggerStyle}
        disabled={disabled}
        className={`zs-select${className ? ` ${className}` : ""}`}
        data-open={open || undefined}
        onClick={() => (open ? close(true) : show())}
        onKeyDown={onKeyDown}
      >
        <span className="zs-select-value">
          {options.slice(0, 60).map((o, i) => (
            <span key={`${o.value}-${i}`} className="zs-select-sizer" aria-hidden="true">
              {o.label}
            </span>
          ))}
          <span className="zs-select-current" data-placeholder={current < 0 || undefined}>
            {shown}
          </span>
        </span>
        <ChevronDown size={13} strokeWidth={1.75} className="zs-select-chevron" aria-hidden="true" />
      </button>
      {open &&
        place &&
        createPortal(
          <div ref={pop} id={listId} role="listbox" aria-label={ariaLabel} className="zs-select-pop" style={style} onMouseDown={(e) => e.preventDefault()}>
            {options.map((o, i) => (
              <Fragment key={`${o.value}-${i}`}>
                {o.group && o.group !== options[i - 1]?.group && (
                  <div className="zs-select-group" role="presentation">
                    {o.group}
                  </div>
                )}
                <div
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === current}
                  aria-disabled={o.disabled || undefined}
                  data-index={i}
                  data-active={i === active || undefined}
                  className="zs-select-option"
                  onPointerMove={() => usable(i) && i !== active && setActive(i)}
                  onClick={() => choose(i)}
                >
                  <span className="zs-select-check" aria-hidden="true">
                    {i === current && <Check size={13} strokeWidth={2} />}
                  </span>
                  <span className="zs-select-label">{o.label}</span>
                </div>
              </Fragment>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
