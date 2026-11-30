import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import type { Studio } from "../core/api.ts";
import type { PanelContribution, PanelSlot } from "../core/manifest.ts";
import { movedPanel, orderedPanels } from "../core/panelOrder.ts";
import { useSetting } from "../ui/hooks.ts";
import { foldOpen } from "../ui/motion.ts";

interface PanelAreaProps {
  studio: Studio;
  slot: PanelSlot;
  panels: PanelContribution[];
}

interface PanelDrag {
  readonly id: string;
  readonly from: number;
  readonly to: number;
}

const DRAG_START = 5;

export function PanelArea({ studio, slot, panels: contributed }: PanelAreaProps) {
  const { api } = studio;
  const order = useSetting<string>(api, "shell.order");
  const panels = orderedPanels(contributed, order);
  const listRef = useRef<HTMLDivElement>(null);
  const grab = useRef<{ id: string; y: number; moved: boolean } | null>(null);
  const [drag, setDrag] = useState<PanelDrag | null>(null);
  const setting = `shell.panel-${slot}`;
  const size = useSetting<number>(api, setting);
  const collapsedText = useSetting<string>(api, "shell.collapsed");
  const collapsed = new Set(collapsedText.split(",").filter(Boolean));
  const opening = useRef(new Set<string>());
  const bodies = useRef(new Map<string, HTMLDivElement>());
  const toggle = (id: string) => {
    const next = new Set(api.settings.get<string>("shell.collapsed").split(",").filter(Boolean));
    if (next.has(id)) next.delete(id);
    else next.add(id);
    api.settings.set("shell.collapsed", [...next].join(","));
  };
  const fold = (id: string) => {
    const panel = panels.find((x) => x.id === id);
    const body = bodies.current.get(id);
    if (!collapsed.has(id) && body && panel && !panel.fill) foldOpen(body, false, () => toggle(id));
    else {
      if (collapsed.has(id) && panel && !panel.fill) opening.current.add(id);
      toggle(id);
    }
  };
  const multiple = panels.length > 1;
  const open = panels.filter((p) => !(multiple && collapsed.has(p.id))).length;
  const moveTo = (id: string, to: number) => api.settings.set("shell.order", movedPanel(panels, order, id, to));
  const targetAt = (y: number): number => {
    const rows = [...(listRef.current?.children ?? [])] as HTMLElement[];
    const from = panels.findIndex((p) => p.id === grab.current?.id);
    let to = 0;
    rows.forEach((row, i) => {
      const r = row.getBoundingClientRect();
      if (i !== from && y > r.top + r.height / 2) to++;
    });
    return to;
  };
  const onTitleMove = (e: PointerEvent<HTMLButtonElement>, id: string) => {
    const g = grab.current;
    if (!g || g.id !== id) return;
    if (!g.moved && Math.abs(e.clientY - g.y) < DRAG_START) return;
    if (!g.moved) e.currentTarget.setPointerCapture(e.pointerId);
    g.moved = true;
    setDrag({ id, from: panels.findIndex((p) => p.id === id), to: targetAt(e.clientY) });
  };
  const onTitleUp = (id: string) => {
    const g = grab.current;
    if (g?.moved && drag) moveTo(id, drag.to);
    if (!g?.moved) grab.current = null;
    setDrag(null);
  };
  const onTitleClick = (id: string) => {
    const dragged = grab.current?.moved;
    grab.current = null;
    if (!dragged) fold(id);
  };
  const onTitleKey = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    e.stopPropagation();
    moveTo(panels[index].id, index + (e.key === "ArrowUp" ? -1 : 1));
  };
  const dropMark = (index: number): "before" | "after" | undefined => {
    if (!drag || drag.to === drag.from) return undefined;
    const others = panels.map((_, i) => i).filter((i) => i !== drag.from);
    if (others[drag.to] === index) return "before";
    return drag.to === others.length && others[others.length - 1] === index ? "after" : undefined;
  };
  const start = useRef<{ pos: number; size: number } | null>(null);
  const horizontal = slot !== "bottom";
  const sign = slot === "left" ? 1 : -1;

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = { pos: horizontal ? e.clientX : e.clientY, size };
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!start.current) return;
    const delta = (horizontal ? e.clientX : e.clientY) - start.current.pos;
    api.settings.set(setting, start.current.size + delta * (horizontal ? sign : -1));
  };
  const onUp = () => {
    start.current = null;
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 40 : 8;
    const grow = horizontal ? (e.key === "ArrowRight" ? sign : e.key === "ArrowLeft" ? -sign : 0) : e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0;
    if (grow === 0) return;
    e.preventDefault();
    api.settings.set(setting, size + grow * step);
  };

  return (
    <aside className={`panel-area panel-${slot}`} style={horizontal ? { width: size } : { height: size }}>
      <div
        className="panel-handle"
        role="separator"
        aria-orientation={horizontal ? "vertical" : "horizontal"}
        aria-label={api.t("shell.resize")}
        aria-valuenow={size}
        tabIndex={0}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onKeyDown={onKey}
      />
      <div ref={listRef} className="panel-list">
      {panels.map((p, index) => {
        const closed = multiple && collapsed.has(p.id);
        return (
          <section key={p.id} className="panel" data-collapsed={closed || undefined} data-fill={(!closed && (p.fill || open === 1)) || undefined} data-dragged={drag?.id === p.id || undefined} data-drop={dropMark(index)} aria-label={api.t(p.title)}>
            {multiple ? (
              <h2 className="panel-title">
                <button type="button" className="panel-toggle" aria-expanded={!closed} aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown" onPointerDown={(e) => e.button === 0 && (grab.current = { id: p.id, y: e.clientY, moved: false })} onPointerMove={(e) => onTitleMove(e, p.id)} onPointerUp={() => onTitleUp(p.id)} onPointerCancel={() => onTitleUp(p.id)} onKeyDown={(e) => onTitleKey(e, index)} onClick={() => onTitleClick(p.id)}>
                  <ChevronRight className="panel-chevron" size={12} strokeWidth={1.8} />
                  {api.t(p.title)}
                </button>
              </h2>
            ) : (
              <h2 className="panel-title">{api.t(p.title)}</h2>
            )}
            {!closed && (
              <PanelBody id={p.id} bodies={bodies.current} opening={opening.current}>
                <p.component api={api} />
              </PanelBody>
            )}
          </section>
        );
      })}
      </div>
    </aside>
  );
}

function PanelBody({ id, bodies, opening, children }: { id: string; bodies: Map<string, HTMLDivElement>; opening: Set<string>; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    bodies.set(id, el);
    if (opening.delete(id)) foldOpen(el, true);
    return () => {
      if (bodies.get(id) === el) bodies.delete(id);
    };
  }, [id, bodies, opening]);
  return (
    <div ref={ref} className="panel-body">
      {children}
    </div>
  );
}
