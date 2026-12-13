import { useEffect, useId, useRef, type FormEvent, type ReactNode, type RefObject } from "react";
import { X } from "lucide-react";

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

export function focusableIn(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
}

export function useModalFocus(ref: RefObject<HTMLElement | null>, open: boolean) {
  useEffect(() => {
    if (!open) return;
    const back = document.activeElement;
    const frame = requestAnimationFrame(() => {
      const root = ref.current;
      if (!root || root.contains(document.activeElement)) return;
      const wanted = root.querySelector<HTMLElement>("[data-autofocus]") ?? focusableIn(root)[0] ?? root;
      wanted.focus();
      if (wanted instanceof HTMLInputElement && wanted.type === "text") wanted.select();
    });
    const onKey = (e: KeyboardEvent) => {
      const root = ref.current;
      if (e.key !== "Tab" || !root) return;
      const list = focusableIn(root);
      if (list.length === 0) return;
      const at = document.activeElement;
      const inside = at instanceof HTMLElement && root.contains(at);
      const first = list[0];
      const last = list[list.length - 1];
      if (!inside || (e.shiftKey && at === first) || (!e.shiftKey && at === last)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKey, true);
      if (back instanceof HTMLElement && back.isConnected) back.focus({ preventScroll: true });
    };
  }, [open, ref]);
}

export interface DialogProps {
  readonly title: string;
  readonly onClose: () => void;
  readonly onSubmit?: () => void;
  readonly closeLabel?: string;
  readonly className?: string;
  readonly footer?: ReactNode;
  readonly children: ReactNode;
}

export function Dialog({ title, onClose, onSubmit, closeLabel, className, footer, children }: DialogProps) {
  const id = useId();
  const ref = useRef<HTMLFormElement>(null);
  useModalFocus(ref, true);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit?.();
  };
  return (
    <div className="zs-scrim" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        ref={ref}
        className={`zs-dialog${className ? ` ${className}` : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        tabIndex={-1}
        onSubmit={submit}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }}
      >
        <header className="zs-dialog-head">
          <h2 id={id} className="zs-dialog-title">
            {title}
          </h2>
          {closeLabel && (
            <button type="button" className="zs-dialog-close" aria-label={closeLabel} onClick={onClose}>
              <X size={14} />
            </button>
          )}
        </header>
        <div className="zs-dialog-body">{children}</div>
        {footer && <footer className="zs-dialog-foot">{footer}</footer>}
      </form>
    </div>
  );
}
