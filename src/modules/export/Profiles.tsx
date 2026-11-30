import { useEffect, useState, useSyncExternalStore } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { createSignal, EXPORT_JOBS, jobFolder, jobRequest, readProfiles, uniqueName, writeProfiles, type ExportedFont, type ExportJob, type ExportProfile, type Hinting, type LibRecord, type SlotProps, type StudioApi, type TKey } from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { Dialog } from "../../ui/Dialog.tsx";
import { hintingText, hintWarns } from "./hinting.ts";
import { requestExport } from "./Reserved.tsx";

interface ProfilesState {
  open: boolean;
  running: { name: string; step: number; total: number } | null;
  result: { name: string; folder: string; fonts: readonly ExportedFont[]; hinting: Hinting | null } | null;
  readonly signal: ReturnType<typeof createSignal>;
}

const states = new WeakMap<StudioApi, ProfilesState>();

function stateOf(api: StudioApi): ProfilesState {
  let s = states.get(api);
  if (!s) {
    s = { open: false, running: null, result: null, signal: createSignal() };
    states.set(api, s);
  }
  return s;
}

export function openProfiles(api: StudioApi) {
  const s = stateOf(api);
  s.open = true;
  s.signal.notify();
}

const JOB_LABEL: Record<ExportJob, TKey> = {
  ttf: "profiles.job.ttf",
  otf: "profiles.job.otf",
  woff2: "profiles.job.woff2",
  variable: "profiles.job.variable",
  variableWoff2: "profiles.job.variableWoff2",
  instancesTtf: "profiles.job.instancesTtf",
  instancesOtf: "profiles.job.instancesOtf",
};

function libSource(api: StudioApi): string | null {
  return api.project.current()?.sources[0] ?? null;
}

function profilesOf(api: StudioApi): ExportProfile[] {
  const sid = libSource(api);
  const lib = sid ? api.document.get<LibRecord>(api.keys.lib(sid)) : undefined;
  return lib ? readProfiles(lib.value) : [];
}

function saveProfiles(api: StudioApi, profiles: readonly ExportProfile[], label: TKey, name: string) {
  const sid = libSource(api);
  if (!sid) return;
  const key = api.keys.lib(sid);
  api.transact({ key: label, vars: { name } }, (tx) => {
    const lib = tx.get<LibRecord>(key) ?? { kind: "lib", value: {} };
    tx.set(key, { ...lib, value: writeProfiles(lib.value, profiles) });
  });
}

function available(api: StudioApi, job: ExportJob): boolean {
  const { kind } = jobRequest(job);
  if (kind === "variable") return api.exports.canVariable();
  if (kind === "instancesTtf" || kind === "instancesOtf") return api.exports.canInstances();
  return true;
}

async function runJobs(api: StudioApi, profile: ExportProfile, jobs: readonly ExportJob[]): Promise<boolean> {
  const s = stateOf(api);
  const folder = profile.folder ?? (await api.files.pickFolder(api.t("export.pickFolder")));
  if (!folder) return false;
  const fonts: ExportedFont[] = [];
  let hinting: Hinting | null = null;
  s.result = null;
  for (let i = 0; i < jobs.length; i++) {
    s.running = { name: profile.name, step: i + 1, total: jobs.length };
    s.signal.notify();
    const { kind, web } = jobRequest(jobs[i]);
    const ok = await api.exports.run(kind, { hint: profile.hint, web, folder: jobFolder(jobs, jobs[i], folder) });
    if (!ok) {
      s.running = null;
      s.signal.notify();
      return false;
    }
    const summary = api.exports.result();
    if (summary) {
      fonts.push(...summary.fonts);
      if (summary.hinting && (hinting === null || hintWarns(summary.hinting) || hinting.kind === "off")) hinting = summary.hinting;
    }
  }
  api.exports.dismiss();
  s.running = null;
  s.result = { name: profile.name, folder, fonts, hinting };
  s.signal.notify();
  return true;
}

export function runProfile(api: StudioApi, profile: ExportProfile) {
  const jobs = profile.jobs.filter((j) => available(api, j));
  if (jobs.length === 0) return;
  const strict = jobs.find((j) => jobRequest(j).kind !== "staticTtf" && jobRequest(j).kind !== "staticOtf");
  const s = stateOf(api);
  s.open = false;
  s.signal.notify();
  requestExport(api, jobRequest(strict ?? jobs[0]).kind, { run: () => runJobs(api, profile, jobs) });
}

function summary(api: StudioApi, p: ExportProfile): string {
  const formats = p.jobs.map((j) => api.t(JOB_LABEL[j])).join(", ");
  return p.hint ? api.t("profiles.withHints", { formats }) : formats;
}

interface Draft {
  original: string | null;
  name: string;
  jobs: ExportJob[];
  hint: boolean;
  folder: string | null;
}

function Editor({ api, draft, setDraft, onDone }: { api: StudioApi; draft: Draft; setDraft: (d: Draft) => void; onDone: () => void }) {
  const choose = async () => {
    const folder = await api.files.pickFolder(api.t("export.pickFolder"));
    if (folder) setDraft({ ...draft, folder });
  };
  const toggle = (job: ExportJob) => setDraft({ ...draft, jobs: draft.jobs.includes(job) ? draft.jobs.filter((j) => j !== job) : [...draft.jobs, job] });
  const save = () => {
    const all = profilesOf(api);
    const others = all.filter((p) => p.name !== draft.original);
    const name = uniqueName(draft.name, others.map((p) => p.name));
    const profile: ExportProfile = { name, jobs: EXPORT_JOBS.filter((j) => draft.jobs.includes(j)), hint: draft.hint, folder: draft.folder };
    const at = all.findIndex((p) => p.name === draft.original);
    const next = at >= 0 ? all.map((p, i) => (i === at ? profile : p)) : [...all, profile];
    saveProfiles(api, next, at >= 0 ? "edit.changeProfile" : "edit.addProfile", name);
    onDone();
  };
  return (
    <Dialog
      title={draft.original ? api.t("profiles.editTitle") : api.t("profiles.newTitle")}
      onClose={onDone}
      onSubmit={() => draft.name.trim() && draft.jobs.length > 0 && save()}
      footer={
        <>
          <Button type="button" onClick={onDone}>
            {api.t("fonts.cancel")}
          </Button>
          <Button type="submit" tone="primary" disabled={!draft.name.trim() || draft.jobs.length === 0}>
            {api.t("profiles.save")}
          </Button>
        </>
      }
    >
      <label className="zs-dialog-field">
        <span>{api.t("profiles.name")}</span>
        <input data-autofocus="" className="zs-field-input" value={draft.name} placeholder={api.t("profiles.nameHint")} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
      </label>
      <fieldset className="pf-jobs">
        <legend>{api.t("profiles.files")}</legend>
        {EXPORT_JOBS.map((job) => {
          const can = available(api, job);
          return (
            <label key={job} className="pf-check" data-off={!can || undefined}>
              <input type="checkbox" checked={draft.jobs.includes(job)} onChange={() => toggle(job)} />
              <span>{api.t(JOB_LABEL[job])}</span>
              {!can && <span className="pf-note">{api.t(jobRequest(job).kind === "variable" ? "profiles.needsAxes" : "profiles.needsInstances")}</span>}
            </label>
          );
        })}
      </fieldset>
      <label className="pf-check">
        <input type="checkbox" checked={draft.hint} onChange={(e) => setDraft({ ...draft, hint: e.target.checked })} />
        <span>{api.t("setting.exportHint")}</span>
      </label>
      <fieldset className="pf-jobs">
        <legend>{api.t("profiles.destination")}</legend>
        <label className="pf-check">
          <input type="radio" name="pf-dest" checked={draft.folder === null} onChange={() => setDraft({ ...draft, folder: null })} />
          <span>{api.t("profiles.ask")}</span>
        </label>
        <div className="pf-folder">
          <label className="pf-check">
            <input type="radio" name="pf-dest" checked={draft.folder !== null} onChange={() => void choose()} />
            <span className="pf-path" title={draft.folder ?? undefined}>
              {draft.folder ?? api.t("profiles.noFolder")}
            </span>
          </label>
          <Button type="button" onClick={() => void choose()}>
            {api.t("profiles.choose")}
          </Button>
        </div>
      </fieldset>
    </Dialog>
  );
}

export function ProfilesDialog({ api }: SlotProps) {
  const s = stateOf(api);
  useSyncExternalStore(s.signal.subscribe, s.signal.version);
  useSyncExternalStore(api.document.subscribe, api.document.structure);
  const sid = libSource(api);
  useSyncExternalStore(api.document.subscribe, () => (sid ? api.document.get(api.keys.lib(sid)) : undefined));
  const [draft, setDraft] = useState<Draft | null>(null);
  useEffect(() => {
    if (!s.open) setDraft(null);
  }, [s.open]);
  if (!s.open) return null;
  const profiles = profilesOf(api);
  const close = () => {
    s.open = false;
    s.signal.notify();
  };
  const fresh = (): Draft => ({ original: null, name: "", jobs: ["ttf"], hint: true, folder: null });
  if (draft) return <Editor api={api} draft={draft} setDraft={setDraft} onDone={() => setDraft(null)} />;
  return (
    <Dialog title={api.t("profiles.title")} onClose={close} closeLabel={api.t("settings.close")} footer={<Button type="button" onClick={() => setDraft(fresh())}>{api.t("profiles.new")}</Button>}>
            {profiles.length === 0 ? (
              <p className="pf-empty">{api.t("profiles.empty")}</p>
            ) : (
              <ul className="pf-list">
                {profiles.map((p) => {
                  const runnable = p.jobs.some((j) => available(api, j));
                  return (
                    <li key={p.name} className="pf-row">
                      <div className="pf-text">
                        <span className="pf-name">{p.name}</span>
                        <span className="pf-summary">{summary(api, p)}</span>
                        <span className="pf-summary pf-path" title={p.folder ?? undefined}>
                          {p.folder ?? api.t("profiles.ask")}
                        </span>
                      </div>
                      <div className="pf-actions">
                        <Button type="button" className="pf-icon" aria-label={api.t("profiles.edit", { name: p.name })} title={api.t("profiles.edit", { name: p.name })} onClick={() => setDraft({ original: p.name, name: p.name, jobs: [...p.jobs], hint: p.hint, folder: p.folder })}>
                          <Pencil size={13} />
                        </Button>
                        <Button type="button" className="pf-icon" aria-label={api.t("profiles.delete", { name: p.name })} title={api.t("profiles.delete", { name: p.name })} onClick={() => saveProfiles(api, profiles.filter((x) => x.name !== p.name), "edit.deleteProfile", p.name)}>
                          <Trash2 size={13} />
                        </Button>
                        <Button type="button" tone="primary" disabled={!runnable || s.running !== null} onClick={() => runProfile(api, p)}>
                          {api.t("profiles.export")}
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
    </Dialog>
  );
}

const baseName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

export function ProfileNotice({ api }: SlotProps) {
  const s = stateOf(api);
  useSyncExternalStore(s.signal.subscribe, s.signal.version);
  if (s.running) {
    return (
      <div className="notice" role="status">
        <p className="notice-text">{api.t("profiles.running", { name: s.running.name, step: s.running.step, total: s.running.total })}</p>
      </div>
    );
  }
  const r = s.result;
  if (!r) return null;
  return (
    <div className="notice" role="status">
      <div className="notice-text">
        <p>{api.t("profiles.done", { name: r.name, count: r.fonts.length, folder: r.folder })}</p>
        <ul className="notice-list export-files">
          {r.fonts.map((f) => (
            <li key={f.path}>
              <span>{baseName(f.path)}</span>
              <span className="export-size">{api.t("export.size", { value: (f.bytes / 1024).toFixed(1) })}</span>
            </li>
          ))}
        </ul>
        {r.hinting && r.hinting.kind !== "off" && <p className={hintWarns(r.hinting) ? "export-hint export-hint-warn" : "export-hint"}>{hintingText(api, r.hinting)}</p>}
      </div>
      <div className="notice-actions">
        <Button
          onClick={() => {
            s.result = null;
            s.signal.notify();
          }}
        >
          {api.t("notice.dismiss")}
        </Button>
      </div>
    </div>
  );
}
