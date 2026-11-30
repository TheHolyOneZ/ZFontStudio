import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createSignal, type ModuleManifest, type SlotProps, type StudioApi } from "../../core/api.ts";
import { Kbd } from "../../ui/Button.tsx";
import { matches, parseRecent, rank, remember } from "./rank.ts";
import "./palette.css";

interface PaletteState {
  open: boolean;
  readonly signal: ReturnType<typeof createSignal>;
}

const states = new WeakMap<StudioApi, PaletteState>();

function stateFor(api: StudioApi): PaletteState {
  let s = states.get(api);
  if (!s) {
    s = { open: false, signal: createSignal() };
    states.set(api, s);
  }
  return s;
}

function setOpen(api: StudioApi, open: boolean) {
  const s = stateFor(api);
  if (s.open === open) return;
  s.open = open;
  s.signal.notify();
}

function Palette({ api }: SlotProps) {
  const state = stateFor(api);
  useSyncExternalStore(state.signal.subscribe, state.signal.version);
  if (!state.open) return null;
  return <PaletteDialog api={api} />;
}

function PaletteDialog({ api }: SlotProps) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const returnTo = useRef<Element | null>(document.activeElement);
  const commands = useMemo(
    () =>
      api.commands
        .list()
        .filter((c) => c.id !== "palette.open" && api.commands.isEnabled(c.id))
        .map((c) => ({ id: c.id, label: api.t(c.title), group: api.t(c.group), keys: api.commands.shortcutLabel(c.id) })),
    [api],
  );
  const recent = useMemo(() => parseRecent(api.settings.get<string>("palette.recent")), [api]);
  const sections = useMemo(() => {
    if (query.trim()) return [{ title: "", items: rank(commands, query) }];
    const byId = new Map(commands.map((c) => [c.id, c]));
    const used = recent.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
    const groups = new Map<string, typeof commands>();
    for (const c of commands) groups.set(c.group, [...(groups.get(c.group) ?? []), c]);
    const sorted = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([title, items]) => ({ title, items: [...items].sort((x, y) => x.label.localeCompare(y.label)) }));
    return used.length > 0 ? [{ title: api.t("palette.recent"), items: used }, ...sorted] : sorted;
  }, [api, commands, query, recent]);
  const results = sections.flatMap((sec) => sec.items);
  const current = Math.min(active, Math.max(0, results.length - 1));

  useEffect(() => {
    input.current?.focus();
    const back = returnTo.current;
    return () => {
      if (back instanceof HTMLElement && back.isConnected) back.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const el = document.getElementById(`palette-item-${current}`);
    const list = el?.parentElement;
    if (!el || !list) return;
    if (current === 0) list.scrollTop = 0;
    else if (el.offsetTop < list.scrollTop) list.scrollTop = el.offsetTop - 28;
    else if (el.offsetTop + el.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = el.offsetTop + el.offsetHeight - list.clientHeight + 4;
  }, [current, query]);

  const close = () => setOpen(api, false);
  const run = (id: string) => {
    close();
    api.settings.set("palette.recent", JSON.stringify(remember(recent, id)));
    void api.commands.execute(id);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive(results.length ? (current + 1) % results.length : 0);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive(results.length ? (current - 1 + results.length) % results.length : 0);
    } else if (e.key === "Enter" && results[current]) {
      e.preventDefault();
      run(results[current].id);
    } else if (e.key === "Tab") {
      e.preventDefault();
    }
  };

  return (
    <div className="palette-scrim" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="palette" role="dialog" aria-modal="true" aria-label={api.t("palette.label")} onKeyDown={onKeyDown}>
        <input
          ref={input}
          className="palette-input"
          type="text"
          value={query}
          placeholder={api.t("palette.placeholder")}
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={results.length ? `palette-item-${current}` : undefined}
          aria-label={api.t("palette.label")}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
        />
        <ul id="palette-list" className="palette-list" role="listbox" aria-label={api.t("palette.label")}>
          {results.length === 0 && <li className="palette-empty">{api.t("palette.empty")}</li>}
          {sections.map((sec, si) => {
            const offset = sections.slice(0, si).reduce((n, x) => n + x.items.length, 0);
            return [
              sec.title ? (
                <li key={`h${si}`} role="presentation" className="palette-group">
                  {sec.title}
                </li>
              ) : null,
              ...sec.items.map((r, j) => {
                const i = offset + j;
                const hit = new Set(matches(r.label, query));
                return (
                  <li
                    key={`${si}-${r.id}`}
                    id={`palette-item-${i}`}
                    role="option"
                    aria-selected={i === current}
                    className="palette-item"
                    onPointerMove={() => i !== current && setActive(i)}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      run(r.id);
                    }}
                  >
                    <span className="palette-label">{hit.size === 0 ? r.label : [...r.label].map((ch, k) => (hit.has(k) ? <mark key={k}>{ch}</mark> : ch))}</span>
                    {query.trim() && <span className="palette-where">{r.group}</span>}
                    {r.keys && <Kbd>{r.keys}</Kbd>}
                  </li>
                );
              }),
            ];
          })}
        </ul>
      </div>
    </div>
  );
}

const manifest: ModuleManifest = {
  id: "palette",
  name: "module.palette",
  modes: ["designer", "beginner"],
  contributes: {
    commands: [{ id: "palette.open", title: "command.palette", run: (api) => setOpen(api, !stateFor(api).open) }],
    settings: [{ id: "palette.recent", title: "palette.recent", type: "string", default: "[]", internal: true }],
    shortcuts: [
      { id: "palette.open.keys", command: "palette.open", keys: "Mod+K" },
      { id: "palette.open.alt", command: "palette.open", keys: "Mod+Shift+P" },
    ],
    overlays: [{ id: "palette.dialog", component: Palette }],
  },
};

export default manifest;
