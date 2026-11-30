import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { glyphChar, glyphNames, nameProblem, planGlyphs, type SlotProps, type StudioApi } from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { Dialog } from "../../ui/Dialog.tsx";
import { useStructure } from "../../ui/hooks.ts";
import { add, composable, encodedIn, rename } from "./actions.ts";
import { glyphsetState, report, show } from "./state.ts";

const SHOWN = 48;

function AddDialog({ api, text: preset }: { api: StudioApi; text: string }) {
  const [text, setText] = useState(preset);
  const [build, setBuild] = useState(true);
  const structure = useStructure(api);
  const known = useMemo(() => ({ names: glyphNames(api.document), codes: encodedIn(api) }), [api, structure]);
  const plan = useMemo(() => planGlyphs(text, known.names, known.codes), [text, known]);
  const composed = composable(plan.add);
  const close = () => show(api, null);
  const submit = () => {
    if (plan.add.length === 0) return;
    const chars = plan.add.flatMap((g) => (g.unicode !== null ? [g.unicode] : []));
    add(api, plan.add);
    close();
    if (build && composed > 0) void api.commands.execute("composites.fill", { chars });
  };
  return (
    <Dialog
      title={api.t("glyphset.addTitle")}
      onClose={close}
      onSubmit={submit}
      footer={
        <>
          <Button type="button" onClick={close}>
            {api.t("fonts.cancel")}
          </Button>
          <Button type="submit" tone="primary" disabled={plan.add.length === 0}>
            {api.t("glyphset.add", { count: plan.add.length })}
          </Button>
        </>
      }
    >
      <p className="zs-dialog-text">{api.t("glyphset.addBody")}</p>
      <label className="zs-dialog-field">
        <span>{api.t("glyphset.addField")}</span>
        <textarea
          data-autofocus=""
          className="zs-field-input zs-field-area"
          rows={3}
          spellCheck={false}
          placeholder="ÄÖÜ ß  a.sc  U+0410-042F"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
        />
      </label>
      {plan.add.length > 0 && (
        <ul className="gs-plan" aria-label={api.t("glyphset.planned")}>
          {plan.add.slice(0, SHOWN).map((g) => (
            <li key={g.name} title={g.name}>
              <span className="gs-char">{glyphChar(g.unicode)}</span>
              <span className="gs-name">{g.name}</span>
            </li>
          ))}
        </ul>
      )}
      {plan.add.length > SHOWN && <p className="zs-dialog-note">{api.t("glyphset.more", { count: plan.add.length - SHOWN })}</p>}
      {plan.present.length > 0 && <p className="zs-dialog-note">{api.t("glyphset.present", { count: plan.present.length })}</p>}
      {plan.invalid.length > 0 && <p className="zs-dialog-error">{api.t("glyphset.invalid", { names: plan.invalid.slice(0, 6).join(", ") })}</p>}
      {composed > 0 && (
        <label className="gs-check">
          <input type="checkbox" checked={build} onChange={(e) => setBuild(e.target.checked)} />
          <span>{api.t("glyphset.build", { count: composed })}</span>
        </label>
      )}
    </Dialog>
  );
}

function RenameDialog({ api, glyph }: { api: StudioApi; glyph: string }) {
  const [name, setName] = useState(glyph);
  useEffect(() => setName(glyph), [glyph]);
  const next = name.trim();
  const problem = next === glyph ? null : nameProblem(next, glyphNames(api.document));
  const close = () => show(api, null);
  const submit = () => {
    if (next === glyph || problem) return;
    rename(api, glyph, next);
    close();
  };
  return (
    <Dialog
      title={api.t("glyphset.renameTitle", { glyph })}
      onClose={close}
      onSubmit={submit}
      footer={
        <>
          <Button type="button" onClick={close}>
            {api.t("fonts.cancel")}
          </Button>
          <Button type="submit" tone="primary" disabled={next === glyph || problem !== null}>
            {api.t("glyphset.rename")}
          </Button>
        </>
      }
    >
      <label className="zs-dialog-field">
        <span>{api.t("makeComponent.name")}</span>
        <input data-autofocus="" type="text" className="zs-field-input" spellCheck={false} value={name} aria-invalid={problem !== null || undefined} onChange={(e) => setName(e.target.value)} />
        {problem && <span className="zs-dialog-error">{api.t(`glyphName.${problem}`)}</span>}
      </label>
      <p className="zs-dialog-note">{api.t("glyphset.renameNote")}</p>
    </Dialog>
  );
}

export function GlyphsetDialogs({ api }: SlotProps) {
  const s = glyphsetState(api);
  useSyncExternalStore(s.signal.subscribe, s.signal.version);
  if (!s.dialog) return null;
  return s.dialog.kind === "add" ? <AddDialog api={api} text={s.dialog.text} /> : <RenameDialog api={api} glyph={s.dialog.glyph} />;
}

function list(names: readonly string[]): string {
  return names.length > 6 ? `${names.slice(0, 6).join(", ")}…` : names.join(", ");
}

export function GlyphsetNotice({ api }: SlotProps) {
  const s = glyphsetState(api);
  useSyncExternalStore(s.signal.subscribe, s.signal.version);
  const r = s.result;
  if (!r) return null;
  const notes: string[] = [];
  let title = "";
  if (r.kind === "deleted") {
    title = api.t("glyphset.deletedNote", { count: r.names.length, names: list(r.names) });
    if (r.decomposed > 0) notes.push(api.t("glyphset.decomposedNote", { count: r.decomposed }));
    if (r.rules.length > 0) notes.push(api.t("glyphset.ruleNote", { names: list(r.rules) }));
  } else {
    title = api.t("glyphset.renamedNote", { from: r.from, to: r.to });
    if (r.components > 0) notes.push(api.t("glyphset.renamedComponents", { count: r.components }));
    if (r.features > 0) notes.push(api.t("glyphset.renamedFeatures", { count: r.features }));
    if (r.rule) notes.push(api.t("glyphset.ruleNote", { names: r.from }));
  }
  const warn = (r.kind === "deleted" && r.rules.length > 0) || (r.kind === "renamed" && r.rule);
  return (
    <div className={`notice${warn ? " notice-warning" : ""}`} role="status">
      <div className="notice-text">
        <p>{title}</p>
        {notes.length > 0 && (
          <ul className="notice-list">
            {notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        )}
      </div>
      <div className="notice-actions">
        <Button onClick={() => report(api, null)}>{api.t("notice.dismiss")}</Button>
      </div>
    </div>
  );
}
