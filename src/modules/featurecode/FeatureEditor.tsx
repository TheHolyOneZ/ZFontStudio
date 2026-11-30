import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { FeaDiagnostic, FeaturesRecord, ProjectRecord, SlotProps, SourceRecord, StudioApi } from "../../core/api.ts";
import { useObservable, useRecord, useRevision } from "../../ui/hooks.ts";
import { changedEnd, completions, lineCol, sentence, tokenize, type Completion } from "./syntax.ts";
import { Select } from "../../ui/Select.tsx";

const COMMIT_MS = 600;
const CHECK_MS = 350;

function Highlighted({ text, diagnostics }: { text: string; diagnostics: readonly FeaDiagnostic[] }) {
  const marks = useMemo(() => {
    const bounds = new Set<number>([0, text.length]);
    for (const d of diagnostics) {
      if (d.end > d.start) {
        bounds.add(d.start);
        bounds.add(d.end);
      }
    }
    return { bounds, diagnostics };
  }, [text, diagnostics]);
  const out: ReactNode[] = [];
  for (const t of tokenize(text)) {
    const cuts = [t.start, ...[...marks.bounds].filter((b) => b > t.start && b < t.end).sort((a, b) => a - b), t.end];
    for (let i = 0; i < cuts.length - 1; i++) {
      const a = cuts[i];
      const b = cuts[i + 1];
      const hit = marks.diagnostics.find((d) => d.end > d.start && a >= d.start && b <= d.end);
      const cls = `fc-${t.kind}${hit ? (hit.error ? " fc-error" : " fc-warning") : ""}`;
      out.push(
        <span key={`${a}`} className={cls}>
          {text.slice(a, b)}
        </span>,
      );
    }
  }
  out.push(<span key="end">{"\n"}</span>);
  return <>{out}</>;
}

function sourceOf(api: StudioApi, project: ProjectRecord | undefined): string | undefined {
  const sources = project?.sources ?? [];
  const chosen = api.master.get();
  return chosen && sources.includes(chosen) ? chosen : sources[0];
}

export function FeatureEditor({ api }: SlotProps) {
  useObservable(api.master);
  const revision = useRevision(api);
  const project = useRecord<ProjectRecord>(api, api.keys.project());
  const source = sourceOf(api, project);
  const record = useRecord<FeaturesRecord>(api, source ? api.keys.features(source) : null);
  const stored = record?.text ?? "";
  const [draft, setDraft] = useState(stored);
  const [diagnostics, setDiagnostics] = useState<readonly FeaDiagnostic[]>([]);
  const [defined, setDefined] = useState<readonly string[]>([]);
  const [checking, setChecking] = useState(false);
  const [completion, setCompletion] = useState<(Completion & { active: number; x: number; y: number }) | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const overlay = useRef<HTMLPreElement>(null);
  const gutter = useRef<HTMLDivElement>(null);
  const pending = useRef<{ commit?: number; check?: number; seq: number; tabLeaves: boolean; caret?: number }>({ seq: 0, tabLeaves: false });
  const lastSource = useRef(source);

  const glyphNames = useMemo(() => {
    if (!source) return [];
    const layer = api.glyphs.defaultLayer(source);
    return layer ? api.glyphs.ordered(source, layer).map((r) => r.name) : [];
  }, [api, source, revision]);

  const commit = (text: string) => {
    if (!source) return;
    window.clearTimeout(pending.current.commit);
    pending.current.commit = undefined;
    const key = api.keys.features(source);
    if ((api.document.get<FeaturesRecord>(key)?.text ?? "") === text) return;
    api.transact({ key: "edit.features" }, (tx) => tx.set(key, { kind: "features", text }));
  };

  const check = (text: string) => {
    if (!source || !api.featureCode.available()) return;
    const seq = ++pending.current.seq;
    setChecking(true);
    void api.featureCode.check(source, text).then((found) => {
      if (seq !== pending.current.seq) return;
      setDiagnostics(found.diagnostics);
      setDefined(found.features);
      setChecking(false);
    });
  };

  useEffect(() => {
    if (lastSource.current !== source) {
      lastSource.current = source;
      setDraft(stored);
      check(stored);
      return;
    }
    if (pending.current.commit === undefined && stored !== draft) {
      if (area.current && document.activeElement === area.current) pending.current.caret = changedEnd(draft, stored);
      setDraft(stored);
      check(stored);
    }
  }, [stored, source]);

  useLayoutEffect(() => {
    const caret = pending.current.caret;
    if (caret === undefined || !area.current) return;
    pending.current.caret = undefined;
    area.current.setSelectionRange(caret, caret);
  }, [draft]);

  useEffect(() => {
    check(stored);
    const timers = pending.current;
    return () => {
      window.clearTimeout(timers.check);
    };
  }, []);

  useEffect(() => {
    const flush = () => {
      if (pending.current.commit !== undefined && area.current) commit(area.current.value);
    };
    return flush;
  }, [source]);

  if (!source) return null;

  const change = (text: string, caret: number) => {
    setDraft(text);
    window.clearTimeout(pending.current.commit);
    pending.current.commit = window.setTimeout(() => commit(text), COMMIT_MS);
    window.clearTimeout(pending.current.check);
    pending.current.check = window.setTimeout(() => check(text), CHECK_MS);
    const found = completions(text, caret, glyphNames);
    if (!found || !area.current) {
      setCompletion(null);
      return;
    }
    const style = getComputedStyle(area.current);
    const ctx = document.createElement("canvas").getContext("2d");
    if (ctx) ctx.font = `${style.fontSize} ${style.fontFamily}`;
    const charW = ctx?.measureText("M").width ?? 8;
    const lineH = parseFloat(style.lineHeight) || 18;
    const [line, col] = lineCol(text, found.from);
    const padL = parseFloat(style.paddingLeft) || 0;
    const padT = parseFloat(style.paddingTop) || 0;
    setCompletion({ ...found, active: 0, x: padL + (col - 1) * charW - area.current.scrollLeft, y: padT + line * lineH - area.current.scrollTop });
  };

  const accept = (item: string) => {
    const el = area.current;
    if (!el || !completion) return;
    el.focus();
    el.setSelectionRange(completion.from, el.selectionStart);
    if (!document.execCommand("insertText", false, item)) el.setRangeText(item, completion.from, el.selectionEnd, "end");
    setCompletion(null);
    change(el.value, el.selectionStart);
  };

  const historyStep = (e: React.KeyboardEvent): string | null => {
    const mod = api.platform === "mac" ? e.metaKey : e.ctrlKey;
    if (!mod || e.altKey) return null;
    const key = e.key.toLowerCase();
    if (key === "z") return e.shiftKey ? "history.redo" : "history.undo";
    if (key === "y" && !e.shiftKey && api.platform === "windows") return "history.redo";
    return null;
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && pending.current.commit !== undefined) commit(e.currentTarget.value);
    const step = historyStep(e);
    if (step) {
      e.preventDefault();
      setCompletion(null);
      if (pending.current.commit !== undefined) commit(e.currentTarget.value);
      void api.commands.execute(step);
      return;
    }
    if (completion) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const n = completion.items.length;
        setCompletion({ ...completion, active: (completion.active + (e.key === "ArrowDown" ? 1 : n - 1)) % n });
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        accept(completion.items[completion.active]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setCompletion(null);
        return;
      }
    }
    if (e.key === "Escape") {
      pending.current.tabLeaves = true;
      return;
    }
    if (e.key === "Tab" && !e.shiftKey && !pending.current.tabLeaves) {
      e.preventDefault();
      if (!document.execCommand("insertText", false, "  ")) e.currentTarget.setRangeText("  ", e.currentTarget.selectionStart, e.currentTarget.selectionEnd, "end");
      change(e.currentTarget.value, e.currentTarget.selectionStart);
      return;
    }
    pending.current.tabLeaves = false;
  };

  const jump = (d: FeaDiagnostic) => {
    const el = area.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(d.start, d.end);
  };

  const errors = diagnostics.filter((d) => d.error).length;
  const warnings = diagnostics.length - errors;
  const lines = draft.split("\n").length;
  const generated = api.featureCode.generated(source, defined);
  const sources = project?.sources ?? [];

  return (
    <div className="fc">
      <div className="fc-bar">
        {sources.length > 1 && (
          <Select className="fc-select" aria-label={api.t("glyphs.source")} value={source} options={sources.map((sid) => ({ value: sid, label: api.document.get<SourceRecord>(api.keys.source(sid))?.name ?? sid }))} onChange={(v) => api.master.set(v)} />
        )}
        <span className={`fc-state${errors ? " fc-state-bad" : ""}`} role="status">
          {!api.featureCode.available()
            ? api.t("featurecode.noChecker")
            : checking
              ? api.t("featurecode.checking")
              : errors
                ? api.t("featurecode.errors", { count: errors })
                : warnings
                  ? api.t("featurecode.warnings", { count: warnings })
                  : api.t("featurecode.ok")}
        </span>
      </div>
      <div className="fc-editor">
        <div ref={gutter} className="fc-gutter" aria-hidden="true">
          {Array.from({ length: lines }, (_v, i) => (
            <div key={i}>{i + 1}</div>
          ))}
        </div>
        <div className="fc-code">
          <pre ref={overlay} className="fc-overlay" aria-hidden="true">
            <Highlighted text={draft} diagnostics={diagnostics} />
          </pre>
          <textarea
            ref={area}
            className="fc-input"
            value={draft}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            wrap="off"
            aria-label={api.t("featurecode.label")}
            aria-autocomplete="list"
            aria-expanded={completion !== null}
            aria-controls="fc-completions"
            onChange={(e) => change(e.target.value, e.target.selectionStart)}
            onKeyDown={onKeyDown}
            onBlur={() => {
              setCompletion(null);
              if (pending.current.commit !== undefined) commit(draft);
            }}
            onScroll={(e) => {
              if (overlay.current) {
                overlay.current.scrollTop = e.currentTarget.scrollTop;
                overlay.current.scrollLeft = e.currentTarget.scrollLeft;
              }
              if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop;
              setCompletion(null);
            }}
          />
          {completion && (
            <ul id="fc-completions" className="fc-complete" role="listbox" style={{ left: completion.x, top: completion.y }}>
              {completion.items.map((item, i) => (
                <li
                  key={item}
                  role="option"
                  aria-selected={i === completion.active}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    accept(item);
                  }}
                >
                  {item}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {diagnostics.length > 0 && (
        <ul className="fc-problems" aria-label={api.t("featurecode.problems")}>
          {diagnostics.map((d, i) => {
            const [line, col] = lineCol(draft, d.start);
            return (
              <li key={i}>
                <button type="button" className={d.error ? "fc-problem fc-problem-error" : "fc-problem"} onClick={() => jump(d)}>
                  <span className="fc-where">{api.t("featurecode.where", { line, col })}</span>
                  <span>{sentence(d.message)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {generated && (
        <details className="fc-generated">
          <summary>{api.t("featurecode.generated")}</summary>
          <pre className="fc-overlay fc-static">
            <Highlighted text={generated} diagnostics={[]} />
          </pre>
        </details>
      )}
    </div>
  );
}
