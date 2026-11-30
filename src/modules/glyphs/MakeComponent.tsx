import { useEffect, useState, useSyncExternalStore } from "react";
import { freeName, glyphNames, makeComponent, nameProblem, type ComponentProblem, type SlotProps, type StudioApi } from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { Dialog } from "../../ui/Dialog.tsx";
import { editable, selectedContours } from "./outline.ts";
import { currentGlyph, sessionFor } from "./session.ts";

export function canMakeComponent(api: StudioApi): boolean {
  const ref = api.glyph.get();
  return !!ref && editable(api) && selectedContours(api) !== null && ref.layer === api.glyphs.defaultLayer(ref.source);
}

export function askComponentName(api: StudioApi) {
  const s = sessionFor(api);
  s.naming = selectedContours(api);
  s.notify();
}

export function ComponentDialog({ api }: SlotProps) {
  const s = sessionFor(api);
  useSyncExternalStore(s.subscribe, s.version);
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<ComponentProblem | null>(null);
  const which = s.naming;
  const glyph = currentGlyph(api);
  useEffect(() => {
    if (!which) return;
    const g = currentGlyph(api);
    setName(freeName(`_part.${g?.name.replace(/\./g, "_") ?? "x"}`, glyphNames(api.document)));
    setProblem(null);
  }, [api, which]);
  if (!which || !glyph) return null;
  const invalid = nameProblem(name.trim(), glyphNames(api.document));
  const close = () => {
    s.naming = null;
    s.notify();
  };
  const create = () => {
    if (invalid) return;
    let found: ComponentProblem | null = null;
    api.transact({ key: "edit.makeComponent", vars: { glyph: name.trim() } }, (tx) => {
      found = makeComponent(api.document, tx, glyph.name, which, name.trim(), (source) => api.glyphs.defaultLayer(source));
    });
    if (found) {
      setProblem(found);
      return;
    }
    s.selection = new Set();
    close();
  };
  return (
    <Dialog
      title={api.t("makeComponent.title")}
      onClose={close}
      onSubmit={create}
      footer={
        <>
          <Button type="button" onClick={close}>
            {api.t("fonts.cancel")}
          </Button>
          <Button type="submit" tone="primary" disabled={invalid !== null}>
            {api.t("makeComponent.create")}
          </Button>
        </>
      }
    >
      <p className="zs-dialog-text">{api.t("makeComponent.body", { count: which.size })}</p>
      <label className="zs-dialog-field">
        <span>{api.t("makeComponent.name")}</span>
        <input data-autofocus="" type="text" className="zs-field-input" spellCheck={false} value={name} aria-invalid={(name !== "" && invalid !== null) || undefined} onChange={(e) => setName(e.target.value)} />
        {name !== "" && invalid && <span className="zs-dialog-error">{api.t(`glyphName.${invalid}`)}</span>}
      </label>
      {problem && (
        <p className="zs-dialog-error" role="alert">
          {api.t(`makeComponent.${problem}`)}
        </p>
      )}
    </Dialog>
  );
}
