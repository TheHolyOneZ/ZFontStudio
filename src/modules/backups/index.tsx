import { useEffect, useState, useSyncExternalStore } from "react";
import { createSignal, type BackupSet, type ModuleManifest, type SlotProps, type StudioApi } from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { Dialog } from "../../ui/Dialog.tsx";
import { stampTime } from "./stamp.ts";
import "./backups.css";

interface State {
  open: boolean;
  readonly signal: ReturnType<typeof createSignal>;
}

const states = new WeakMap<StudioApi, State>();

function stateFor(api: StudioApi): State {
  let s = states.get(api);
  if (!s) {
    s = { open: false, signal: createSignal() };
    states.set(api, s);
  }
  return s;
}

function show(api: StudioApi, open: boolean) {
  const s = stateFor(api);
  s.open = open;
  s.signal.notify();
}

function List({ api }: { api: StudioApi }) {
  const [sets, setSets] = useState<readonly BackupSet[] | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api.project.backups().then(
      (list) => live && setSets(list),
      (e) => live && setFailed(String(e)),
    );
    return () => {
      live = false;
    };
  }, [api]);
  const close = () => show(api, false);
  const unsaved = api.project.unsaved.count();
  const format = (id: string) => {
    const at = stampTime(id);
    return at ? at.toLocaleString(document.documentElement.lang || undefined, { dateStyle: "medium", timeStyle: "short" }) : id;
  };
  const restore = async (id: string) => {
    setBusy(true);
    setFailed(null);
    try {
      if (await api.project.restoreBackup(id)) return close();
      setFailed(api.t("backups.reopenFailed"));
    } catch (e) {
      setFailed(String(e));
    }
    setBusy(false);
  };
  return (
    <Dialog title={api.t("backups.title")} onClose={() => !busy && close()} closeLabel={api.t("settings.close")}>
      <p className="zs-dialog-text">{api.t("backups.body")}</p>
      {failed && (
        <p className="zs-dialog-error" role="alert">
          {failed}
        </p>
      )}
      {sets === null && !failed && <p className="zs-dialog-note">{api.t("backups.loading")}</p>}
      {sets?.length === 0 && <p className="zs-dialog-note">{api.t("backups.empty")}</p>}
      {sets && sets.length > 0 && (
        <ul className="bk-list">
          {sets.map((b) => (
            <li key={b.id} className="bk-row">
              <span className="bk-time">{format(b.id)}</span>
              <span className="bk-files">{api.t("backups.files", { count: b.files })}</span>
              {asked === b.id ? (
                <>
                  <p className="bk-ask">{unsaved > 0 ? api.t("backups.confirmUnsaved") : api.t("backups.confirm")}</p>
                  <span className="bk-actions">
                    <Button type="button" disabled={busy} onClick={() => setAsked(null)}>
                      {api.t("fonts.cancel")}
                    </Button>
                    <Button type="button" tone="primary" disabled={busy} onClick={() => void restore(b.id)}>
                      {api.t("backups.restore")}
                    </Button>
                  </span>
                </>
              ) : (
                <Button type="button" disabled={busy} onClick={() => setAsked(b.id)}>
                  {api.t("backups.restore")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

function Overlay({ api }: SlotProps) {
  const s = stateFor(api);
  useSyncExternalStore(s.signal.subscribe, s.signal.version);
  return s.open && api.project.current() ? <List api={api} /> : null;
}

const manifest: ModuleManifest = {
  id: "backups",
  name: "module.backups",
  modes: ["designer", "beginner"],
  contributes: {
    commands: [{ id: "backups.show", title: "command.backups", enabled: (api) => !!api.project.current(), run: (api) => show(api, true) }],
    overlays: [{ id: "backups.dialog", component: Overlay }],
  },
};

export default manifest;
