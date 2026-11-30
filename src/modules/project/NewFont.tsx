import { useEffect, useState, useSyncExternalStore } from "react";
import { charset, CHARSET_IDS, createSignal, isCharsetId, newFontPlan, type CharsetId, type SlotProps, type StudioApi } from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { Dialog } from "../../ui/Dialog.tsx";

interface NewFontState {
  open: boolean;
  preset: CharsetId;
  then: ((ok: boolean) => void) | null;
  readonly signal: ReturnType<typeof createSignal>;
}

const states = new WeakMap<StudioApi, NewFontState>();

export function newFontState(api: StudioApi): NewFontState {
  let s = states.get(api);
  if (!s) {
    s = { open: false, preset: "western", then: null, signal: createSignal() };
    states.set(api, s);
  }
  return s;
}

export function openNewFont(api: StudioApi, args?: unknown, then?: (ok: boolean) => void) {
  const s = newFontState(api);
  const preset = args && typeof args === "object" && "charset" in args ? (args as { charset: unknown }).charset : undefined;
  s.preset = isCharsetId(preset) ? preset : "western";
  s.open = true;
  s.then = then ?? null;
  s.signal.notify();
}

const COUNTS: Readonly<Record<CharsetId, number>> = Object.fromEntries(CHARSET_IDS.map((id) => [id, charset(id).length])) as Record<CharsetId, number>;

export function NewFontDialog({ api }: SlotProps) {
  const state = newFontState(api);
  useSyncExternalStore(state.signal.subscribe, state.signal.version);
  const [family, setFamily] = useState("");
  const [style, setStyle] = useState("Regular");
  const [set, setSet] = useState<CharsetId>("western");
  const [upm, setUpm] = useState(1000);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!state.open) return;
    setSet(state.preset);
  }, [state.open, state.preset]);
  if (!state.open) return null;
  const beginner = api.mode() === "beginner";
  const close = (ok: boolean) => {
    const then = state.then;
    state.open = false;
    state.then = null;
    state.signal.notify();
    then?.(ok);
  };
  const create = async () => {
    setBusy(true);
    const plan = newFontPlan({ family, style, charset: set, unitsPerEm: Math.min(16384, Math.max(16, Math.round(upm))) });
    const ok = await api.project.create(plan);
    setBusy(false);
    if (ok) {
      setFamily("");
      close(true);
    }
  };
  return (
    <Dialog
      title={api.t("newFont.title")}
      onClose={() => !busy && close(false)}
      onSubmit={() => !busy && family.trim() && void create()}
      footer={
        <>
          <Button type="button" onClick={() => close(false)} disabled={busy}>
            {api.t("fonts.cancel")}
          </Button>
          <Button type="submit" tone="primary" disabled={busy || !family.trim()}>
            {busy ? api.t("newFont.creating") : api.t("newFont.create")}
          </Button>
        </>
      }
    >
        <div className="nf-row">
          <label className="zs-dialog-field">
            <span>{api.t("newFont.family")}</span>
            <input data-autofocus="" className="zs-field-input" value={family} placeholder={api.t("newFont.familyHint")} onChange={(e) => setFamily(e.target.value)} />
          </label>
          <label className="zs-dialog-field nf-style">
            <span>{api.t("newFont.style")}</span>
            <input className="zs-field-input" value={style} onChange={(e) => setStyle(e.target.value)} />
          </label>
        </div>
        <fieldset className="nf-sets">
          <legend>{api.t("newFont.characters")}</legend>
          {CHARSET_IDS.map((id) => (
            <label key={id} className="nf-set" data-checked={set === id || undefined}>
              <input type="radio" name="nf-set" value={id} checked={set === id} onChange={() => setSet(id)} />
              <span className="nf-set-name">{api.t(`newFont.set.${id}`)}</span>
              <span className="nf-set-note">{api.t(`newFont.setNote.${id}`, { count: COUNTS[id] })}</span>
            </label>
          ))}
        </fieldset>
        {!beginner && (
          <label className="zs-dialog-field nf-upm">
            <span>{api.t("newFont.upm")}</span>
            <input className="zs-field-input" inputMode="numeric" value={upm} onChange={(e) => setUpm(Number(e.target.value.replace(/\D/g, "")) || 0)} />
          </label>
        )}
        {set !== "empty" && <p className="zs-dialog-note">{api.t("newFont.note")}</p>}
    </Dialog>
  );
}
