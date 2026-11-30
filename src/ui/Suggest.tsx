import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { matchSuggestions } from "./match.ts";
import "./select.css";

interface SuggestProps {
  readonly id?: string;
  readonly value: string;
  readonly suggestions: readonly string[];
  readonly onChange: (text: string) => void;
  readonly onCommit: (text: string) => void;
  readonly onCancel: () => void;
  readonly placeholder?: string;
  readonly invalid?: boolean;
  readonly className?: string;
}

export function Suggest({ id, value, suggestions, onChange, onCommit, onCancel, placeholder, invalid, className }: SuggestProps) {
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [box, setBox] = useState<{ left: number; top: number; width: number } | null>(null);
  const list = open ? matchSuggestions(suggestions, value) : [];
  const showing = open && list.length > 0 && box !== null;

  useLayoutEffect(() => {
    if (!open || !input.current) return;
    const r = input.current.getBoundingClientRect();
    setBox({ left: r.left, top: r.bottom + 4, width: r.width });
  }, [open, value]);

  useLayoutEffect(() => {
    if (showing && active >= 0) pop.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [showing, active]);

  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (pop.current && e.target instanceof Node && pop.current.contains(e.target)) return;
      setOpen(false);
    };
    window.addEventListener("scroll", away, true);
    window.addEventListener("resize", away);
    return () => {
      window.removeEventListener("scroll", away, true);
      window.removeEventListener("resize", away);
    };
  }, [open]);

  const pick = (text: string) => {
    setOpen(false);
    setActive(-1);
    onChange(text);
    onCommit(text);
  };

  return (
    <>
      <input
        ref={input}
        id={id}
        className={className}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showing}
        aria-controls={showing ? listId : undefined}
        aria-activedescendant={showing && active >= 0 ? `${listId}-${active}` : undefined}
        aria-invalid={invalid || undefined}
        spellCheck={false}
        autoComplete="off"
        placeholder={placeholder}
        value={value}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setOpen(true);
          setActive(-1);
          onChange(e.target.value);
        }}
        onBlur={() => {
          setOpen(false);
          onCommit(value);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && list.length > 0) {
            e.preventDefault();
            setOpen(true);
            setActive((a) => Math.min(list.length - 1, a + 1));
          } else if (e.key === "ArrowUp" && showing) {
            e.preventDefault();
            setActive((a) => Math.max(-1, a - 1));
          } else if (e.key === "Enter") {
            e.preventDefault();
            if (showing && active >= 0) pick(list[active]);
            else {
              setOpen(false);
              onCommit(value);
            }
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            if (showing) setOpen(false);
            else onCancel();
          }
        }}
      />
      {showing &&
        createPortal(
          <div ref={pop} id={listId} role="listbox" className="zs-select-pop" style={{ left: box.left, top: box.top, minWidth: box.width, maxHeight: 240 }} onMouseDown={(e) => e.preventDefault()}>
            {list.map((s, i) => (
              <div key={s} id={`${listId}-${i}`} role="option" aria-selected={i === active} data-index={i} data-active={i === active || undefined} className="zs-select-option zs-suggest-option" onPointerMove={() => i !== active && setActive(i)} onClick={() => pick(s)}>
                <span className="zs-select-label">{s}</span>
              </div>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
