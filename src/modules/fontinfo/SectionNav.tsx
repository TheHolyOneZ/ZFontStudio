import { useEffect, useState, type RefObject } from "react";
import type { StudioApi } from "../../core/api.ts";

interface Entry {
  readonly id: string;
  readonly label: string;
}

const same = (a: readonly Entry[], b: readonly Entry[]) => a.length === b.length && a.every((e, i) => e.id === b[i].id && e.label === b[i].label);

export function SectionNav({ api, scroller }: { api: StudioApi; scroller: RefObject<HTMLDivElement | null> }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    const next = [...root.querySelectorAll<HTMLElement>(".fi-section .fi-heading[id]")].map((h) => ({ id: h.id, label: h.textContent?.trim() ?? h.id }));
    if (!same(next, entries)) setEntries(next);
  });

  useEffect(() => {
    const root = scroller.current;
    if (!root || entries.length === 0) return;
    const update = () => {
      const top = root.getBoundingClientRect().top + 24;
      let current = entries[0].id;
      for (const e of entries) {
        const el = root.querySelector(`#${CSS.escape(e.id)}`);
        if (el && el.getBoundingClientRect().top <= top + 8) current = e.id;
      }
      if (root.scrollTop + root.clientHeight >= root.scrollHeight - 4) current = entries[entries.length - 1].id;
      setActive(current);
    };
    update();
    root.addEventListener("scroll", update, { passive: true });
    return () => root.removeEventListener("scroll", update);
  }, [entries, scroller]);

  const go = (id: string) => {
    const root = scroller.current;
    const el = root?.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
    if (!root || !el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const section = el.closest<HTMLElement>(".fi-section") ?? el;
    root.scrollTo({ top: section.offsetTop - 24, behavior: reduce ? "auto" : "smooth" });
    setActive(id);
  };

  if (entries.length < 2) return null;
  return (
    <nav className="fi-nav" aria-label={api.t("fontinfo.sections")}>
      <ul>
        {entries.map((e) => (
          <li key={e.id}>
            <button type="button" className="fi-nav-item" aria-current={active === e.id ? "location" : undefined} onClick={() => go(e.id)}>
              {e.label}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
