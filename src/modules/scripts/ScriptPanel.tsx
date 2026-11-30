import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { ScriptOutput, SlotProps, StudioApi } from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { useSetting } from "../../ui/hooks.ts";
import { applyOutput, scriptInput } from "./apply.ts";
import { CURRENT, loadLibrary, saveLibrary, uniqueName, type SavedScript } from "./library.ts";
import type { ScriptJob } from "./script.worker.ts";
import "./scripts.css";
import { Select } from "../../ui/Select.tsx";

const TIMEOUT_MS = 30000;

type Line = { readonly kind: "out" | "error" | "done"; readonly text: string };

export function ScriptPanel({ api }: SlotProps) {
  useSetting<string>(api, "scripts.library");
  const currentName = useSetting<string>(api, CURRENT);
  const library = loadLibrary(api);
  const saved = library.find((s) => s.name === currentName) ?? library[0] ?? null;
  const [name, setName] = useState(saved?.name ?? "");
  const [code, setCode] = useState(saved?.code ?? "");
  const [lines, setLines] = useState<Line[]>([]);
  const [running, setRunning] = useState(false);
  const worker = useRef<Worker | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const gutter = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (saved && saved.name !== name) {
      setName(saved.name);
      setCode(saved.code);
    }
  }, [saved?.name]);

  useEffect(() => () => stop(), []);

  const dirty = !saved || saved.code !== code || saved.name !== name;
  const typescript = /:\s*(string|number|boolean|unknown|any)\b|\binterface\s+\w+|\btype\s+\w+\s*=|\bas\s+\w+/.test(code);

  function stop() {
    worker.current?.terminate();
    worker.current = null;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setRunning(false);
  }

  function select(next: SavedScript) {
    api.settings.set(CURRENT, next.name);
    setName(next.name);
    setCode(next.code);
    setLines([]);
  }

  function save() {
    const trimmed = name.trim() || api.t("scripts.untitled");
    const others = library.filter((s) => s.name !== saved?.name);
    const finalName = others.some((s) => s.name === trimmed) ? uniqueName(others, trimmed) : trimmed;
    const next = saved ? library.map((s) => (s.name === saved.name ? { name: finalName, code } : s)) : [...library, { name: finalName, code }];
    saveLibrary(api, next);
    api.settings.set(CURRENT, finalName);
    setName(finalName);
  }

  function create() {
    const fresh = { name: uniqueName(library, api.t("scripts.untitled")), code: "for (const g of selection) {\n  print(g.name, g.width);\n}\n" };
    saveLibrary(api, [...library, fresh]);
    select(fresh);
  }

  function remove() {
    if (!saved) return;
    const next = library.filter((s) => s.name !== saved.name);
    saveLibrary(api, next);
    if (next[0]) select(next[0]);
    else {
      api.settings.set(CURRENT, "");
      setName("");
      setCode("");
    }
  }

  function run() {
    const input = scriptInput(api);
    if (!input || running) return;
    stop();
    setRunning(true);
    setLines([]);
    const w = new Worker(new URL("./script.worker.ts", import.meta.url), { type: "module" });
    worker.current = w;
    timer.current = setTimeout(() => {
      stop();
      setLines((l) => [...l, { kind: "error", text: api.t("scripts.timeout", { seconds: TIMEOUT_MS / 1000 }) }]);
    }, TIMEOUT_MS);
    w.onmessage = (e: MessageEvent<ScriptOutput>) => finish(e.data);
    w.onerror = (e) => {
      e.preventDefault();
      stop();
      setLines((l) => [...l, { kind: "error", text: e.message || api.t("scripts.crashed") }]);
    };
    const job: ScriptJob = { code, typescript, input };
    w.postMessage(job);
  }

  async function finish(out: ScriptOutput) {
    stop();
    const next: Line[] = out.output.map((text) => ({ kind: "out", text }));
    if (!out.ok) {
      const where = out.error?.line ? api.t("scripts.line", { line: out.error.line }) : "";
      next.push({ kind: "error", text: `${where}${out.error?.message ?? ""}` });
      setLines(next);
      return;
    }
    const applied = applyOutput(api, name || api.t("scripts.untitled"), out);
    for (const id of out.commands) {
      const ok = await api.commands.execute(id);
      if (!ok) next.push({ kind: "error", text: api.t("scripts.noCommand", { id }) });
    }
    next.push({ kind: "done", text: applied.glyphs + applied.other === 0 ? api.t("scripts.unchanged") : api.t("scripts.changed", { count: applied.glyphs, other: applied.other }) });
    setLines(next);
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      run();
      return;
    }
    if (e.key === "Tab" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const value = el.value.slice(0, start) + "  " + el.value.slice(end);
      setCode(value);
      requestAnimationFrame(() => el.setSelectionRange(start + 2, start + 2));
    }
  }

  const lineCount = code.split("\n").length;
  const mod = api.platform === "mac" ? "⌘" : "Ctrl";

  return (
    <div className="sc-panel">
      <div className="sc-bar">
        <Select
          className="sc-field"
          aria-label={api.t("scripts.library")}
          value={saved?.name ?? ""}
          options={library.map((s) => ({ value: s.name, label: s.name }))}
          onChange={(v) => {
            const next = library.find((s) => s.name === v);
            if (next) select(next);
          }}
        />
        <input className="sc-field sc-name" aria-label={api.t("scripts.name")} value={name} onChange={(e) => setName(e.target.value)} />
        <Button onClick={save} disabled={!dirty}>
          {api.t("scripts.save")}
        </Button>
        <Button onClick={create}>{api.t("scripts.new")}</Button>
        <Button onClick={remove} disabled={!saved}>
          {api.t("scripts.delete")}
        </Button>
        <span className="sc-spacer" />
        {typescript && <span className="sc-lang">TypeScript</span>}
        {running ? (
          <Button onClick={() => {
            stop();
            setLines((l) => [...l, { kind: "error", text: api.t("scripts.stopped") }]);
          }}>{api.t("scripts.stop")}</Button>
        ) : (
          <Button tone="primary" onClick={run} title={`${mod}+Enter`}>
            {api.t("scripts.run")}
          </Button>
        )}
      </div>
      <div className="sc-body">
        <div className="sc-editor">
          <div className="sc-gutter" ref={gutter} aria-hidden="true">
            {Array.from({ length: lineCount }, (_, i) => (
              <div key={i}>{i + 1}</div>
            ))}
          </div>
          <textarea
            ref={area}
            className="sc-code"
            aria-label={api.t("scripts.code")}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={onKey}
            onScroll={(e) => {
              if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop;
            }}
          />
        </div>
        <div className="sc-output" role="log" aria-live="polite" aria-label={api.t("scripts.output")}>
          {lines.length === 0 && !running && <p className="sc-hint">{api.t("scripts.hint", { keys: `${mod}+Enter` })}</p>}
          {running && <p className="sc-hint">{api.t("scripts.running")}</p>}
          {lines.map((l, i) => (
            <p key={i} className={`sc-line sc-${l.kind}`}>
              {l.text}
            </p>
          ))}
        </div>
      </div>
    </div>
  );
}

export function scriptsAvailable(api: StudioApi): boolean {
  return !!api.project.current();
}
