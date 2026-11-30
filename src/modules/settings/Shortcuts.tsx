import { useEffect, useRef, useState } from "react";
import { RotateCcw, X } from "lucide-react";
import type { ShortcutBinding, StudioApi } from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { useSetting } from "../../ui/hooks.ts";

const MODIFIERS: ReadonlySet<string> = new Set(["Shift", "Control", "Alt", "Meta", "OS", "AltGraph"]);

function Recorder({ api, binding, onDone }: { api: StudioApi; binding: ShortcutBinding; onDone: (clash: string | null) => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (MODIFIERS.has(e.key)) return;
      if (e.key === "Escape") return onDone(null);
      const chord = api.shortcuts.fromEvent(e);
      if (!chord) return;
      const owner = api.shortcuts.owner(chord);
      if (owner && owner !== binding.command) return onDone(owner);
      api.shortcuts.set(binding.command, chord);
      onDone(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [api, binding.command, onDone]);
  return (
    <button ref={ref} type="button" className="kb-record" onBlur={() => onDone(null)}>
      {api.t("shortcuts.press")}
    </button>
  );
}

export function ShortcutSettings({ api }: { api: StudioApi }) {
  useSetting<string>(api, "core.shortcuts");
  const [query, setQuery] = useState("");
  const [recording, setRecording] = useState<string | null>(null);
  const [clash, setClash] = useState<{ command: string; owner: string } | null>(null);
  const all = api.shortcuts.list();
  const titles = new Map(all.map((b) => [b.command, api.t(b.title)] as const));
  const q = query.trim().toLocaleLowerCase();
  const shown = all.filter((b) => !q || titles.get(b.command)!.toLocaleLowerCase().includes(q) || b.keys.some((k) => api.shortcuts.show(k).toLocaleLowerCase() === q));
  const done = (command: string) => (owner: string | null) => {
    setRecording(null);
    setClash(owner ? { command, owner } : null);
  };
  return (
    <section className="st-group" aria-label={api.t("settings.keyboard")}>
      <div className="kb-head">
        <input className="zs-field-input kb-search" type="search" value={query} placeholder={api.t("shortcuts.search")} aria-label={api.t("shortcuts.search")} onChange={(e) => setQuery(e.target.value)} />
        <Button type="button" disabled={all.every((b) => !b.changed)} onClick={() => api.shortcuts.resetAll()}>
          {api.t("shortcuts.resetAll")}
        </Button>
      </div>
      <ul className="kb-list">
        {shown.map((b) => {
          const title = titles.get(b.command)!;
          return (
            <li key={b.command} className="kb-row">
              <span className="kb-title">{title}</span>
              {recording === b.command ? (
                <Recorder api={api} binding={b} onDone={done(b.command)} />
              ) : (
                <button
                  type="button"
                  className="kb-keys"
                  data-empty={b.keys.length === 0 || undefined}
                  aria-label={api.t("shortcuts.change", { command: title })}
                  onClick={() => {
                    setClash(null);
                    setRecording(b.command);
                  }}
                >
                  {b.keys.length === 0 ? api.t("shortcuts.none") : b.keys.map((k) => <kbd key={k} className="zs-kbd">{api.shortcuts.show(k)}</kbd>)}
                </button>
              )}
              <button type="button" className="kb-icon" disabled={b.keys.length === 0} aria-label={api.t("shortcuts.clear", { command: title })} title={api.t("shortcuts.clear", { command: title })} onClick={() => api.shortcuts.set(b.command, null)}>
                <X size={12} />
              </button>
              <button type="button" className="kb-icon" disabled={!b.changed} aria-label={api.t("shortcuts.reset", { command: title })} title={api.t("shortcuts.reset", { command: title })} onClick={() => api.shortcuts.reset(b.command)}>
                <RotateCcw size={12} />
              </button>
              {clash?.command === b.command && (
                <span className="kb-clash" role="alert">
                  {api.t("shortcuts.clash", { command: titles.get(clash.owner) ?? clash.owner })}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {shown.length === 0 && <p className="st-note">{api.t("shortcuts.noMatch")}</p>}
    </section>
  );
}
