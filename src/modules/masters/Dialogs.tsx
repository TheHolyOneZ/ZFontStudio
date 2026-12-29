import { useState, useSyncExternalStore, type ReactNode } from "react";
import {
  addAxis,
  AXIS_PRESETS,
  axisProblem,
  masterAt,
  partnerValue,
  valueOfStyle,
  widened,
  type DesignspaceRecord,
  type InfoRecord,
  type MasterResult,
  type SaveFailure,
  type SlotProps,
  type SourceRecord,
  type StudioApi,
  type TKey,
} from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { Dialog } from "../../ui/Dialog.tsx";
import { formatNumber } from "../../ui/Field.tsx";
import { useRecord } from "../../ui/hooks.ts";
import { Select } from "../../ui/Select.tsx";
import { AxisLine } from "./AxisLine.tsx";
import { mastersState, show } from "./state.ts";
import { readValue, suggestName } from "./values.ts";

const OTHER = "other";

const baseName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

function describe(api: StudioApi, f: SaveFailure): string {
  if (f.kind === "notUfo3") return api.t("save.notUfo3", { name: baseName(f.path), version: f.version });
  return api.t("masters.failed", { message: "message" in f ? f.message : f.kind });
}

function sourceName(api: StudioApi, sid: string): string {
  return api.document.get<SourceRecord>(api.keys.source(sid))?.name || baseName(sid);
}

function useSubmit(api: StudioApi) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (run: () => Promise<MasterResult>) => {
    setBusy(true);
    setError(null);
    const result = await run();
    setBusy(false);
    if (result.ok) show(api, null);
    else setError(describe(api, result.failure));
  };
  return { busy, error, submit };
}

interface FrameProps {
  readonly api: StudioApi;
  readonly title: TKey;
  readonly action: TKey;
  readonly busy?: boolean;
  readonly ready: boolean;
  readonly error: string | null;
  readonly onSubmit: () => void;
  readonly children: ReactNode;
}

function Frame({ api, title, action, busy = false, ready, error, onSubmit, children }: FrameProps) {
  const close = () => !busy && show(api, null);
  return (
    <Dialog
      title={api.t(title)}
      onClose={close}
      onSubmit={() => ready && !busy && onSubmit()}
      footer={
        <>
          <Button type="button" onClick={close} disabled={busy}>
            {api.t("fonts.cancel")}
          </Button>
          <Button type="submit" tone="primary" disabled={!ready || busy}>
            {api.t(action)}
          </Button>
        </>
      }
    >
      {children}
      {error && (
        <p className="zs-dialog-error" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  );
}

function Input({ label, value, onChange, autoFocus, numeric, maxLength }: { label: string; value: string; onChange: (v: string) => void; autoFocus?: boolean; numeric?: boolean; maxLength?: number }) {
  return (
    <label className="zs-dialog-field">
      <span>{label}</span>
      <input
        data-autofocus={autoFocus ? "" : undefined}
        className="zs-field-input"
        inputMode={numeric ? "decimal" : undefined}
        spellCheck={false}
        maxLength={maxLength}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

function AxisSelect({ api, value, used, onChange }: { api: StudioApi; value: string; used: ReadonlySet<string>; onChange: (tag: string) => void }) {
  const options = [...AXIS_PRESETS.filter((p) => !used.has(p.tag)).map((p) => ({ value: p.tag, label: api.t(`masters.axis.${p.tag}` as TKey) })), { value: OTHER, label: api.t("masters.axis.other") }];
  return (
    <div className="zs-dialog-field">
      <span>{api.t("masters.what")}</span>
      <Select className="zs-field-input ms-select" aria-label={api.t("masters.what")} value={value} options={options} onChange={onChange} />
    </div>
  );
}

function AxisNames({ api, name, tag, setName, setTag }: { api: StudioApi; name: string; tag: string; setName: (v: string) => void; setTag: (v: string) => void }) {
  return (
    <div className="ms-pair">
      <Input label={api.t("masters.axisName")} value={name} onChange={setName} />
      <Input label={api.t("masters.axisTag")} value={tag} maxLength={4} onChange={setTag} />
    </div>
  );
}

function StyleCheck({ api, checked, onChange }: { api: StudioApi; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="ms-check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{api.t("masters.instance")}</span>
    </label>
  );
}

function FirstMaster({ api, sid }: { api: StudioApi; sid: string }) {
  const current = sourceName(api, sid);
  const weight = api.document.get<InfoRecord>(api.keys.info(sid))?.fields.openTypeOS2WeightClass;
  const start = (tag: string) => {
    const here = valueOfStyle(tag, current, weight?.t === "integer" ? weight.v : null);
    return { here: String(here), there: String(partnerValue(tag, here)) };
  };
  const [kind, setKind] = useState("wght");
  const [custom, setCustom] = useState({ name: "", tag: "" });
  const [at, setAt] = useState(() => start("wght"));
  const [typed, setTyped] = useState<string | null>(null);
  const [instance, setInstance] = useState(true);
  const { busy, error, submit } = useSubmit(api);

  const preset = AXIS_PRESETS.find((p) => p.tag === kind);
  const axis = preset ? { tag: preset.tag, name: preset.name } : { tag: custom.tag, name: custom.name.trim() };
  const here = readValue(at.here);
  const there = readValue(at.there);
  const name = (typed ?? (there === null ? "" : preset ? suggestName([axis], { [axis.name]: there }) : "")).trim();
  const tagProblem = !preset && custom.tag !== "" && axisProblem([], { ...axis, minimum: 0, default: 0, maximum: 1 }) === "tag";
  const problem = tagProblem
    ? api.t("masters.problem.tag")
    : here !== null && here === there
      ? api.t("masters.problem.same")
      : name !== "" && name === current
        ? api.t("masters.problem.name", { name })
        : null;
  const ready = !problem && here !== null && there !== null && name !== "" && axis.name !== "" && axis.tag !== "";
  return (
    <Frame
      api={api}
      title="masters.firstTitle"
      action="masters.add"
      busy={busy}
      ready={ready}
      error={error ?? problem}
      onSubmit={() => void submit(() => api.masters.makeVariable({ axis, here: here!, there: there!, name, instance }))}
    >
      <p className="zs-dialog-text">{api.t("masters.intro", { name: current })}</p>
      <AxisSelect
        api={api}
        value={kind}
        used={new Set()}
        onChange={(tag) => {
          setKind(tag);
          setAt(start(tag));
        }}
      />
      {!preset && <AxisNames api={api} name={custom.name} tag={custom.tag} setName={(v) => setCustom({ ...custom, name: v })} setTag={(v) => setCustom({ ...custom, tag: v })} />}
      <div className="ms-pair">
        <Input label={api.t("masters.here", { name: current })} value={at.here} numeric onChange={(v) => setAt({ ...at, here: v })} />
        <Input label={api.t("masters.there")} value={at.there} numeric autoFocus onChange={(v) => setAt({ ...at, there: v })} />
      </div>
      {here !== null && there !== null && here !== there && <AxisLine labels stops={[{ value: here, name: current }]} next={{ value: there, name }} ends={[]} />}
      <Input label={api.t("masters.name")} value={typed ?? name} onChange={setTyped} />
      <StyleCheck api={api} checked={instance} onChange={setInstance} />
      <p className="zs-dialog-note">{api.t("masters.files", { ufo: baseName(api.project.current()?.path ?? "") })}</p>
    </Frame>
  );
}

function NextMaster({ api, ds, sources }: { api: StudioApi; ds: DesignspaceRecord; sources: readonly string[] }) {
  const chosen = api.master.get();
  const [from, setFrom] = useState(chosen && sources.includes(chosen) ? chosen : sources[0]);
  const spotOf = (sid: string) => {
    const location = ds.masters.find((m) => m.source === sid && !m.layer)?.location ?? {};
    return Object.fromEntries(ds.axes.map((a) => [a.name, formatNumber(api.interpolation.designToUser(a, location[a.name] ?? api.interpolation.userToDesign(a, a.default)))]));
  };
  const [at, setAt] = useState<Record<string, string>>(() => spotOf(from));
  const [typed, setTyped] = useState<string | null>(null);
  const [instance, setInstance] = useState(true);
  const { busy, error, submit } = useSubmit(api);

  const values = ds.axes.map((a) => [a.name, readValue(at[a.name] ?? "")] as const);
  const complete = values.every(([, v]) => v !== null);
  const user = Object.fromEntries(values.map(([k, v]) => [k, v ?? 0]));
  const taken = complete ? masterAt(ds, user) : null;
  const name = (typed ?? (complete && taken === null ? suggestName(ds.axes, user) : "")).trim();
  const problem = name !== "" && sources.some((sid) => sourceName(api, sid) === name) ? api.t("masters.problem.name", { name }) : null;
  const grown = complete ? widened(ds.axes, user).filter((a, i) => a !== ds.axes[i]) : [];
  return (
    <Frame
      api={api}
      title="masters.title"
      action="masters.add"
      busy={busy}
      ready={complete && taken === null && name !== "" && !problem}
      error={error ?? problem}
      onSubmit={() => void submit(() => api.masters.add({ from, name, at: user, instance }))}
    >
      <div className="zs-dialog-field">
        <span>{api.t("masters.from")}</span>
        <Select
          className="zs-field-input ms-select"
          aria-label={api.t("masters.from")}
          value={from}
          options={sources.map((sid) => ({ value: sid, label: sourceName(api, sid) }))}
          onChange={setFrom}
        />
      </div>
      <fieldset className="ms-axes">
        <legend>{api.t("masters.position")}</legend>
        {ds.axes.map((a, i) => (
          <label key={a.name} className="ms-axis">
            <span title={a.name}>{a.name}</span>
            {a.values ? (
              <Select className="zs-field-input" aria-label={a.name} value={at[a.name]} options={a.values.map((v) => ({ value: formatNumber(v), label: formatNumber(v) }))} onChange={(v) => setAt({ ...at, [a.name]: v })} />
            ) : (
              <input data-autofocus={i === 0 ? "" : undefined} className="zs-field-input" inputMode="decimal" value={at[a.name] ?? ""} onChange={(e) => setAt({ ...at, [a.name]: e.target.value })} />
            )}
            <AxisLine
              stops={ds.masters.map((m) => ({ value: api.interpolation.designToUser(a, m.location[a.name] ?? api.interpolation.userToDesign(a, a.default)), name: m.name }))}
              next={values[i][1] === null ? null : { value: values[i][1], name: name || api.t("masters.there") }}
              ends={[a.minimum, a.maximum]}
            />
          </label>
        ))}
      </fieldset>
      {taken !== null && <p className="zs-dialog-note">{api.t("masters.taken", { name: taken })}</p>}
      {taken === null && grown.map((a) => (
        <p key={a.name} className="zs-dialog-note">
          {api.t("masters.widen", { axis: a.name, min: formatNumber(a.minimum), max: formatNumber(a.maximum) })}
        </p>
      ))}
      <Input label={api.t("masters.name")} value={typed ?? name} onChange={setTyped} />
      <StyleCheck api={api} checked={instance} onChange={setInstance} />
    </Frame>
  );
}

function AddAxis({ api, ds }: { api: StudioApi; ds: DesignspaceRecord }) {
  const used = new Set(ds.axes.map((a) => a.tag));
  const free = AXIS_PRESETS.filter((p) => !used.has(p.tag));
  const [kind, setKind] = useState(free[0]?.tag ?? OTHER);
  const [custom, setCustom] = useState({ name: "", tag: "" });
  const range = (tag: string) => {
    const p = AXIS_PRESETS.find((p) => p.tag === tag);
    return { minimum: String(p?.minimum ?? 0), default: String(p?.default ?? 0), maximum: String(p?.maximum ?? 100) };
  };
  const [text, setText] = useState(() => range(kind));
  const preset = free.find((p) => p.tag === kind);
  const [minimum, def, maximum] = [readValue(text.minimum), readValue(text.default), readValue(text.maximum)];
  const named = preset ?? custom;
  const complete = minimum !== null && def !== null && maximum !== null && named.name.trim() !== "" && named.tag !== "";
  const axis = { tag: named.tag, name: named.name.trim(), minimum: minimum ?? 0, default: def ?? 0, maximum: maximum ?? 0 };
  const problem = complete ? axisProblem(ds.axes, axis) : null;
  const submit = () => {
    const key = api.keys.designspace();
    api.transact({ key: "edit.addAxis", vars: { axis: axis.name } }, (tx) => {
      const current = tx.get<DesignspaceRecord>(key);
      if (current) tx.set(key, addAxis(current, axis));
    });
    show(api, null);
  };
  return (
    <Frame api={api} title="masters.axisTitle" action="masters.addAxis" ready={complete && !problem} error={problem ? api.t(`masters.problem.${problem}`) : null} onSubmit={submit}>
      <p className="zs-dialog-text">{api.t("masters.axisIntro")}</p>
      <AxisSelect
        api={api}
        value={kind}
        used={used}
        onChange={(tag) => {
          setKind(tag);
          setText(range(tag));
        }}
      />
      {!preset && <AxisNames api={api} name={custom.name} tag={custom.tag} setName={(v) => setCustom({ ...custom, name: v })} setTag={(v) => setCustom({ ...custom, tag: v })} />}
      <div className="ms-trio">
        {(["minimum", "default", "maximum"] as const).map((k) => (
          <Input key={k} label={api.t(`fontinfo.${k}`)} value={text[k]} numeric onChange={(v) => setText({ ...text, [k]: v })} />
        ))}
      </div>
    </Frame>
  );
}

export function MastersDialogs({ api }: SlotProps) {
  const state = mastersState(api);
  useSyncExternalStore(state.signal.subscribe, state.signal.version);
  const ds = useRecord<DesignspaceRecord>(api, api.keys.designspace());
  const project = api.project.current();
  if (!state.dialog || !project) return null;
  if (state.dialog === "axis") return ds ? <AddAxis api={api} ds={ds} /> : null;
  return ds && ds.axes.length > 0 ? <NextMaster api={api} ds={ds} sources={project.sources} /> : ds ? <AddAxis api={api} ds={ds} /> : <FirstMaster api={api} sid={project.sources[0]} />;
}
