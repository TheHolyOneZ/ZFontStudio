import { useRef, useState } from "react";
import { type InfoRecord, type ModuleManifest, type PlistDict, type ProjectRecord, type SlotProps, type SourceRecord, type StudioApi } from "../../core/api.ts";
import { FieldRow, NumberField, TextField } from "../../ui/Field.tsx";
import { useObservable, useRecord, useRevision } from "../../ui/hooks.ts";
import { DesignspaceInfo } from "./Designspace.tsx";
import { differs, FAMILY_NUMBERS, FAMILY_TEXT, MASTER_NUMBERS, MASTER_TEXT, numberProblem, readNumber, readText, withNumber, withText, type NumberSpec } from "./fields.ts";
import { SectionNav } from "./SectionNav.tsx";
import { VerticalMetricsInfo } from "./Vertical.tsx";
import "./fontinfo.css";
import { Select } from "../../ui/Select.tsx";

export const INFO_VIEW = "fontinfo.view";

const hasProject = (api: StudioApi) => api.document.has(api.keys.project());

type Problem = { readonly key: string; readonly kind: "range" | "whole"; readonly spec: NumberSpec } | null;

function FontInfo({ api }: SlotProps) {
  useRevision(api);
  useObservable(api.master);
  const project = useRecord<ProjectRecord>(api, api.keys.project());
  const [problem, setProblem] = useState<Problem>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const sources = project?.sources ?? [];
  const chosen = api.master.get();
  const source = chosen && sources.includes(chosen) ? chosen : sources[0];
  if (!source) return null;
  const infoOf = (sid: string) => api.document.get<InfoRecord>(api.keys.info(sid))?.fields;
  const fields = infoOf(source) ?? {};
  const all = sources.map(infoOf);
  const label = (key: string) => api.t(`fontinfo.${key}` as Parameters<StudioApi["t"]>[0]);

  const write = (targets: readonly string[], key: string, change: (f: PlistDict) => PlistDict) => {
    api.transact({ key: "edit.fontInfo", vars: { field: label(key) } }, (tx) => {
      for (const sid of targets) {
        const k = api.keys.info(sid);
        const rec = tx.get<InfoRecord>(k);
        const next = change(rec?.fields ?? {});
        tx.set(k, { kind: "info", fields: next });
      }
    });
  };

  const numberField = (spec: NumberSpec, targets: readonly string[]) => (
    <NumberField
      key={spec.key}
      label={label(spec.key)}
      value={readNumber(fields, spec.key)}
      onCommit={(n) => {
        const kind = numberProblem(spec, n);
        if (kind) return setProblem({ key: spec.key, kind, spec });
        setProblem(null);
        write(targets, spec.key, (f) => withNumber(f, spec, n));
      }}
      onClear={() => {
        setProblem(null);
        write(targets, spec.key, (f) => withNumber(f, spec, null));
      }}
    />
  );

  const textField = (key: string, targets: readonly string[], multiline = false) => (
    <TextField key={key} label={label(key)} value={readText(fields, key)} multiline={multiline} onCommit={(v) => write(targets, key, (f) => withText(f, key, v))} />
  );

  const alertIn = (specs: readonly NumberSpec[]) =>
    problem && specs.includes(problem.spec) ? (
      <p className="fi-warning" role="alert">
        {problem.kind === "whole"
          ? api.t("fontinfo.whole", { field: label(problem.key) })
          : api.t("fontinfo.range", { field: label(problem.key), min: problem.spec.min ?? "", max: problem.spec.max ?? "" })}
      </p>
    ) : null;

  const mixed = sources.length > 1 ? [...FAMILY_TEXT, ...FAMILY_NUMBERS.map((s) => s.key)].filter((k) => differs(all, k)) : [];
  const masterName = api.document.get<SourceRecord>(api.keys.source(source))?.name ?? source;
  const byKey = (k: string) => FAMILY_NUMBERS.find((s) => s.key === k)!;
  const masterSpec = (k: string) => MASTER_NUMBERS.find((s) => s.key === k)!;

  return (
    <div className="fi" ref={scroller}>
      <SectionNav api={api} scroller={scroller} />
      <div className="fi-inner">
        <section className="fi-section" aria-labelledby="fi-family">
          <h2 id="fi-family" className="fi-heading">
            {api.t("fontinfo.family")}
          </h2>
          {sources.length > 1 && <p className="fi-note">{api.t("fontinfo.familyNote", { count: sources.length })}</p>}
          {textField("familyName", sources)}
          <FieldRow>
            {numberField(byKey("versionMajor"), sources)}
            {numberField(byKey("versionMinor"), sources)}
            {numberField(byKey("unitsPerEm"), sources)}
          </FieldRow>
          {alertIn(FAMILY_NUMBERS)}
          <FieldRow>
            {textField("openTypeNameDesigner", sources)}
            {textField("openTypeNameDesignerURL", sources)}
          </FieldRow>
          <FieldRow>
            {textField("openTypeNameManufacturer", sources)}
            {textField("openTypeNameManufacturerURL", sources)}
          </FieldRow>
          {textField("copyright", sources)}
          {textField("trademark", sources)}
          {textField("openTypeNameLicense", sources, true)}
          {textField("openTypeNameLicenseURL", sources)}
          {mixed.length > 0 && <p className="fi-warning">{api.t("fontinfo.mixed", { fields: mixed.map(label).join(", ") })}</p>}
        </section>
        <section className="fi-section" aria-labelledby="fi-master">
          <div className="fi-heading-row">
            <h2 id="fi-master" className="fi-heading">
              {api.t("fontinfo.master", { name: masterName })}
            </h2>
            {sources.length > 1 && (
              <Select className="fi-select" aria-label={api.t("glyphs.source")} value={source} options={sources.map((sid) => ({ value: sid, label: api.document.get<SourceRecord>(api.keys.source(sid))?.name ?? sid }))} onChange={(v) => api.master.set(v)} />
            )}
          </div>
          {MASTER_TEXT.map((k) => textField(k, [source]))}
          <FieldRow>
            {numberField(masterSpec("ascender"), [source])}
            {numberField(masterSpec("capHeight"), [source])}
            {numberField(masterSpec("xHeight"), [source])}
          </FieldRow>
          <FieldRow>
            {numberField(masterSpec("descender"), [source])}
            {numberField(masterSpec("italicAngle"), [source])}
          </FieldRow>
          {alertIn(MASTER_NUMBERS)}
        </section>
        {api.mode() === "designer" && <VerticalMetricsInfo api={api} sources={sources} />}
        <DesignspaceInfo api={api} />
      </div>
    </div>
  );
}

const manifest: ModuleManifest = {
  id: "fontinfo",
  name: "module.fontinfo",
  modes: ["designer", "beginner"],
  contributes: {
    views: [{ id: INFO_VIEW, title: "view.info", component: FontInfo, order: 4, when: hasProject, sharedPanels: false }],
    commands: [{ id: "fontinfo.show", title: "command.showInfo", enabled: hasProject, run: (api) => api.view.set(INFO_VIEW) }],
    shortcuts: [
      // ⌘I on the Mac; on Windows and Linux Mod would parse as Ctrl and
      // clash with nothing, but the chord is written out for clarity.
      { id: "fontinfo.show.keys", command: "fontinfo.show", keys: "Mod+I", platforms: ["mac"] },
      { id: "fontinfo.show.ctrl-i", command: "fontinfo.show", keys: "Ctrl+I", platforms: ["windows", "linux"] },
    ],
  },
};

export default manifest;
