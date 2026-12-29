import { useState } from "react";
import { canRemoveAxis, canRemoveMaster, defaultMaster, type AxisRecord, type DesignspaceRecord, type InstanceRecord, type MasterRecord, type StudioApi } from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { FieldRow, NumberField, TextField } from "../../ui/Field.tsx";
import { useRecord } from "../../ui/hooks.ts";
import { MapCurve } from "./MapCurve.tsx";
import { formatMap, nextInstanceName, parseMap, rangeProblem } from "./axes.ts";

const GUIDE = "https://github.com/TheHolyOneZ/ZFontStudio/blob/main/docs/variable-fonts.md";

function GuideButton({ api }: { api: StudioApi }) {
  return api.links.available() ? <Button onClick={() => void api.links.open(GUIDE)}>{api.t("fontinfo.guide")}</Button> : null;
}

function FirstMasterInfo({ api }: { api: StudioApi }) {
  return (
    <section className="fi-section" aria-labelledby="fi-variable">
      <h2 id="fi-variable" className="fi-heading">
        {api.t("fontinfo.variable")}
      </h2>
      <p className="fi-note">{api.t("fontinfo.variableNote")}</p>
      <div className="fi-start">
        <Button tone="primary" onClick={() => void api.commands.execute("masters.add")}>
          {api.t("command.addMaster")}
        </Button>
        <GuideButton api={api} />
      </div>
    </section>
  );
}

type Label = Parameters<StudioApi["transact"]>[0];

export function DesignspaceInfo({ api }: { api: StudioApi }) {
  const ds = useRecord<DesignspaceRecord>(api, api.keys.designspace());
  const [mapError, setMapError] = useState<{ axis: string; text: string } | null>(null);
  const [rangeError, setRangeError] = useState<string | null>(null);
  const designer = api.mode() === "designer" && api.masters.available();
  if (!ds) return designer ? <FirstMasterInfo api={api} /> : null;
  if (ds.axes.length === 0 && !designer) return null;
  const project = api.project.current();
  const main = defaultMaster(ds);

  const write = (label: Label, change: (d: DesignspaceRecord) => DesignspaceRecord) =>
    api.transact(label, (tx) => {
      const key = api.keys.designspace();
      const current = tx.get<DesignspaceRecord>(key);
      if (current) tx.set(key, change(current));
    });

  const setAxis = (i: number, patch: Partial<AxisRecord>) => {
    const axis = { ...ds.axes[i], ...patch };
    if (rangeProblem(axis.minimum, axis.default, axis.maximum)) {
      setRangeError(axis.name);
      return;
    }
    setRangeError(null);
    write({ key: "edit.axis", vars: { axis: axis.name } }, (d) => ({ ...d, axes: d.axes.map((a, k) => (k === i ? axis : a)) }));
  };

  const setMaster = (i: number, patch: Partial<MasterRecord>) =>
    write({ key: "edit.master", vars: { master: ds.masters[i].name } }, (d) => ({ ...d, masters: d.masters.map((m, k) => (k === i ? { ...m, ...patch } : m)) }));

  const setInstance = (i: number, patch: Partial<InstanceRecord>) =>
    write({ key: "edit.instance", vars: { instance: ds.instances[i].name } }, (d) => ({ ...d, instances: d.instances.map((m, k) => (k === i ? { ...m, ...patch } : m)) }));

  const addInstance = () => {
    const name = nextInstanceName(
      ds.instances.map((i) => i.styleName ?? i.name),
      api.t("fontinfo.newInstance"),
    );
    const location = Object.fromEntries(ds.axes.map((a) => [a.name, api.interpolation.userToDesign(a, a.default)]));
    write({ key: "edit.addInstance", vars: { instance: name } }, (d) => ({ ...d, instances: [...d.instances, { name, styleName: name, location }] }));
  };

  const removeInstance = (i: number) =>
    write({ key: "edit.removeInstance", vars: { instance: ds.instances[i].name } }, (d) => ({ ...d, instances: d.instances.filter((_m, k) => k !== i) }));

  const userOf = (a: AxisRecord, loc: Readonly<Record<string, number>>) => api.interpolation.designToUser(a, loc[a.name] ?? api.interpolation.userToDesign(a, a.default));

  return (
    <>
      <section className="fi-section" aria-labelledby="fi-axes">
        <div className="fi-heading-row">
          <h2 id="fi-axes" className="fi-heading">
            {api.t("fontinfo.axes")}
          </h2>
          {designer && <Button onClick={() => void api.commands.execute("masters.add-axis")}>{api.t("masters.addAxis")}</Button>}
        </div>
        {ds.axes.map((a, i) => (
          <div key={a.name} className="fi-block">
            <div className="fi-block-head">
              <span className="fi-block-title">{a.name}</span>
              <span className="fi-tag">{a.tag}</span>
              <label className="fi-check">
                <input type="checkbox" checked={a.hidden} onChange={(e) => setAxis(i, { hidden: e.target.checked })} />
                {api.t("fontinfo.hidden")}
              </label>
            </div>
            <FieldRow>
              <NumberField label={api.t("fontinfo.minimum")} value={a.minimum} disabled={!!a.values} onCommit={(v) => setAxis(i, { minimum: v })} />
              <NumberField label={api.t("fontinfo.default")} value={a.default} onCommit={(v) => setAxis(i, { default: v })} />
              <NumberField label={api.t("fontinfo.maximum")} value={a.maximum} disabled={!!a.values} onCommit={(v) => setAxis(i, { maximum: v })} />
            </FieldRow>
            {rangeError === a.name && (
              <p className="fi-warning" role="alert">
                {api.t("fontinfo.axisRange")}
              </p>
            )}
            <TextField
              label={api.t("fontinfo.mapping")}
              value={mapError?.axis === a.name ? mapError.text : formatMap(a.map)}
              error={mapError?.axis === a.name ? api.t("fontinfo.mappingProblem") : null}
              onCommit={(text) => {
                const parsed = parseMap(text);
                if (!parsed.ok) return setMapError({ axis: a.name, text });
                setMapError(null);
                setAxis(i, { map: parsed.map });
              }}
            />
            {!a.values && a.maximum > a.minimum && <MapCurve api={api} axis={a} onChange={(map) => setAxis(i, { map })} />}
            {designer && ds.axes.length > 1 && (
              <div className="fi-actions">
                {!canRemoveAxis(ds, a.name) && <span className="fi-reason">{api.t("fontinfo.axisInUse")}</span>}
                <Button disabled={!canRemoveAxis(ds, a.name)} aria-label={api.t("edit.removeAxis", { axis: a.name })} onClick={() => void api.commands.execute("masters.remove-axis", { axis: a.name })}>
                  {api.t("fontinfo.removeInstance")}
                </Button>
              </div>
            )}
          </div>
        ))}
      </section>
      <section className="fi-section" aria-labelledby="fi-masters">
        <div className="fi-heading-row">
          <h2 id="fi-masters" className="fi-heading">
            {api.t("fontinfo.masters")}
          </h2>
          {designer && (
            <div className="fi-start">
              <GuideButton api={api} />
              <Button onClick={() => void api.commands.execute("masters.add")}>{api.t("masters.add")}</Button>
            </div>
          )}
        </div>
        <p className="fi-note">{api.t("fontinfo.mastersNote")}</p>
        {designer && ds.masters.length > 1 && <p className="fi-note">{api.t("fontinfo.removeMasterNote")}</p>}
        {ds.masters.map((m, i) => (
          <div key={`${m.source}/${m.layer ?? ""}`} className="fi-block">
            <span className="fi-block-title">{m.name}</span>
            <FieldRow>
              {ds.axes.map((a) => (
                <NumberField key={a.name} label={a.name} value={m.location[a.name] ?? null} onCommit={(v) => setMaster(i, { location: { ...m.location, [a.name]: v } })} />
              ))}
            </FieldRow>
            {designer && project && ds.masters.length > 1 && !m.layer && (
              <div className="fi-actions">
                {m.source === main ? (
                  <span className="fi-reason">{api.t("fontinfo.defaultMaster")}</span>
                ) : (
                  <Button disabled={!canRemoveMaster(project, ds, m.source)} aria-label={api.t("edit.removeMaster", { master: m.name })} onClick={() => void api.commands.execute("masters.remove", { source: m.source })}>
                    {api.t("fontinfo.removeInstance")}
                  </Button>
                )}
              </div>
            )}
          </div>
        ))}
      </section>
      <section className="fi-section" aria-labelledby="fi-instances">
        <div className="fi-heading-row">
          <h2 id="fi-instances" className="fi-heading">
            {api.t("fontinfo.instances")}
          </h2>
          <Button onClick={addInstance}>{api.t("fontinfo.addInstance")}</Button>
        </div>
        <p className="fi-note">{api.t("fontinfo.instancesNote")}</p>
        {ds.instances.length === 0 && <p className="fi-note">{api.t("fontinfo.noInstances")}</p>}
        {ds.instances.map((inst, i) => (
          <div key={`${inst.index ?? "new"}-${i}`} className="fi-block">
            <FieldRow>
              <TextField
                label={api.t("fontinfo.styleName")}
                value={inst.styleName ?? inst.name}
                onCommit={(v) => v.trim() && setInstance(i, { styleName: v.trim(), name: inst.name === (inst.styleName ?? inst.name) ? v.trim() : inst.name })}
              />
              <TextField label={api.t("fontinfo.familyName")} value={inst.familyName ?? ""} onCommit={(v) => setInstance(i, { familyName: v.trim() || undefined })} />
            </FieldRow>
            <FieldRow>
              {ds.axes.map((a) => (
                <NumberField
                  key={a.name}
                  label={a.name}
                  value={Math.round(userOf(a, inst.location) * 1000) / 1000}
                  onCommit={(v) => setInstance(i, { location: { ...inst.location, [a.name]: api.interpolation.userToDesign(a, Math.max(a.minimum, Math.min(a.maximum, v))) } })}
                />
              ))}
            </FieldRow>
            <div className="fi-actions">
              <Button onClick={() => removeInstance(i)}>{api.t("fontinfo.removeInstance")}</Button>
            </div>
          </div>
        ))}
      </section>
    </>
  );
}
