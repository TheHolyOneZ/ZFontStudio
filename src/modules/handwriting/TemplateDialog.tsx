import { useEffect, useState, useSyncExternalStore } from "react";
import { CELL_IDS, extraOptionsOf, PAPER_IDS, templateLayout, type CellSize, type ExtraOptions, type Paper, type SlotProps } from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { Dialog } from "../../ui/Dialog.tsx";
import { closeDialog, defaultPaper, draftSpec, handwritingState, saveTemplate, storedSpec } from "./state.ts";

export function TemplateDialog({ api }: SlotProps) {
  const state = handwritingState(api);
  useSyncExternalStore(state.signal.subscribe, state.signal.version);
  const stored = storedSpec(api);
  const [paper, setPaper] = useState<Paper>(stored?.paper ?? defaultPaper());
  const [cell, setCell] = useState<CellSize>(stored?.cell ?? "medium");
  const [extras, setExtras] = useState<ExtraOptions>(extraOptionsOf(stored));
  useEffect(() => {
    if (!state.dialog) return;
    const now = storedSpec(api);
    setPaper(now?.paper ?? defaultPaper());
    setCell(now?.cell ?? "medium");
    setExtras(extraOptionsOf(now));
  }, [api, state.dialog]);
  if (!state.dialog) return null;
  const spec = draftSpec(api, paper, cell, extras);
  const count = (spec?.chars.length ?? 0) + (spec?.extras?.length ?? 0);
  const close = () => !state.saving && closeDialog(api);
  return (
    <Dialog
      className="hw"
      title={api.t("handwriting.title")}
      onClose={close}
      footer={
        <>
          <Button type="button" onClick={close} disabled={state.saving}>
            {api.t("fonts.cancel")}
          </Button>
          <Button type="button" tone="primary" disabled={state.saving || !spec || count === 0} onClick={() => spec && void saveTemplate(api, spec)}>
            {state.saving ? api.t("handwriting.saving") : api.t("handwriting.save")}
          </Button>
        </>
      }
    >
        <p className="hw-body">{count > 0 ? api.t("handwriting.body", { count }) : api.t("handwriting.noCharacters")}</p>
        <fieldset className="hw-group">
          <legend>{api.t("handwriting.paper")}</legend>
          {PAPER_IDS.map((id, i) => (
            <label key={id} className="hw-option" data-checked={paper === id || undefined}>
              <input data-autofocus={i === 0 ? "" : undefined} type="radio" name="hw-paper" checked={paper === id} onChange={() => setPaper(id)} />
              <span>{api.t(`handwriting.paper.${id}`)}</span>
            </label>
          ))}
        </fieldset>
        <fieldset className="hw-group">
          <legend>{api.t("handwriting.boxes")}</legend>
          {CELL_IDS.map((id) => {
            const layout = spec ? templateLayout({ ...spec, cell: id }) : null;
            return (
              <label key={id} className="hw-option" data-checked={cell === id || undefined}>
                <input type="radio" name="hw-cell" checked={cell === id} onChange={() => setCell(id)} />
                <span>{api.t(`handwriting.cell.${id}`)}</span>
                {layout && <span className="hw-note">{api.t("handwriting.pages", { count: Math.max(1, layout.pages.length), perPage: layout.perPage })}</span>}
              </label>
            );
          })}
        </fieldset>
        <fieldset className="hw-group">
          <legend>{api.t("handwriting.alternates")}</legend>
          {([0, 1, 2] as const).map((n) => (
            <label key={n} className="hw-option" data-checked={extras.alternates === n || undefined}>
              <input type="radio" name="hw-alt" checked={extras.alternates === n} onChange={() => setExtras({ ...extras, alternates: n })} />
              <span>{api.t(`handwriting.alternates.${n}`)}</span>
            </label>
          ))}
          <p className="hw-note">{api.t("handwriting.alternatesNote")}</p>
        </fieldset>
        <label className="hw-option hw-check" data-checked={extras.ligatures || undefined}>
          <input type="checkbox" checked={extras.ligatures} onChange={(e) => setExtras({ ...extras, ligatures: e.target.checked })} />
          <span>{api.t("handwriting.ligatures")}</span>
        </label>
        <p className="hw-note">{api.t("handwriting.printNote")}</p>
        {state.saveFailed && (
          <p className="hw-error" role="alert">
            {api.t("handwriting.saveFailed", { message: state.saveFailed })}
          </p>
        )}
    </Dialog>
  );
}
