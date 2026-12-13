import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import {
  applyMetricsKeys,
  glyphChar,
  ISSUE_KINDS,
  METRICS_LIB_KEYS,
  metricsKeysOf,
  outlineIssues,
  type MetricsSide,
  sidebearings,
  withLeftSidebearing,
  withRightSidebearing,
  type GlyphRecord,
  type ModuleManifest,
  type SlotProps,
  type StudioApi,
  type TxWriter,
} from "../../core/api.ts";
import { FieldRow, NumberField, TextField } from "../../ui/Field.tsx";
import { cssColor, parseMarkColor } from "../../ui/glyphPath.ts";
import { useObservable, useRecord, useRevision } from "../../ui/hooks.ts";
import { MARK_COLORS } from "../../ui/markColors.ts";
import { foldOpen, reducedMotion } from "../../ui/motion.ts";
import { formatUnicodes, parseUnicodes, withLib, withNote } from "./edits.ts";
import { applyKeysEverywhere, keyTargets } from "./metrics.ts";
import { KernGroups } from "./Groups.tsx";
import { InterpolationInfo } from "./Interpolation.tsx";
import { MetricsPreview } from "./MetricsPreview.tsx";
import { Anchors, Components } from "./Parts.tsx";
import "./glyphinfo.css";

const hasProject = (api: StudioApi) => api.document.has(api.keys.project());

function masterKeys(api: StudioApi, name: string): string[] {
  const project = api.project.current();
  if (!project) return [];
  return project.sources.flatMap((sid) => {
    const layer = api.glyphs.defaultLayer(sid);
    const key = layer ? api.keys.glyph(sid, layer, name) : null;
    return key && api.document.has(key) ? [key] : [];
  });
}

function setEverywhere(tx: TxWriter, keys: readonly string[], change: (g: GlyphRecord) => GlyphRecord) {
  for (const key of keys) {
    const g = tx.get<GlyphRecord>(key);
    if (!g) continue;
    const next = change(g);
    if (next !== g) tx.set(key, next);
  }
}

function MarkColors({ api, names, current }: { api: StudioApi; names: readonly string[]; current: string | null | undefined }) {
  const apply = (value: string | null) => {
    const keys = names.flatMap((n) => masterKeys(api, n));
    api.transact({ key: value ? "edit.markColor" : "edit.clearMarkColor", vars: { count: names.length } }, (tx) =>
      setEverywhere(tx, keys, (g) => withLib(g, "public.markColor", value)),
    );
  };
  return (
    <div className="gi-colors" role="group" aria-label={api.t("glyphinfo.color")}>
      <button type="button" className="gi-color gi-color-none" aria-pressed={current === null} aria-label={api.t("color.none")} onClick={() => apply(null)} />
      {MARK_COLORS.map((c) => {
        const rgba = parseMarkColor(c.value);
        return (
          <button
            key={c.id}
            type="button"
            className="gi-color"
            aria-pressed={current === c.value}
            aria-label={api.t(`color.${c.id}`)}
            title={api.t(`color.${c.id}`)}
            style={{ background: rgba ? cssColor(rgba, 1) : undefined }}
            onClick={() => apply(c.value)}
          />
        );
      })}
    </div>
  );
}

function Disclosure({ label, initiallyOpen, children }: { label: string; initiallyOpen: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(initiallyOpen);
  const body = useRef<HTMLDivElement>(null);
  const opening = useRef(false);
  useLayoutEffect(() => {
    if (!open || !opening.current || !body.current) return;
    opening.current = false;
    foldOpen(body.current, true);
  }, [open]);
  const toggle = () => {
    if (!open) {
      opening.current = !reducedMotion();
      setOpen(true);
    } else if (body.current && !reducedMotion()) foldOpen(body.current, false, () => setOpen(false));
    else setOpen(false);
  };
  return (
    <div className="gi-disclosure">
      <button type="button" className="gi-disclosure-toggle" aria-expanded={open} onClick={toggle}>
        <ChevronRight size={13} strokeWidth={1.75} className="gi-disclosure-chevron" aria-hidden="true" />
        {label}
      </button>
      <div ref={body} className="gi-disclosure-body" hidden={!open}>
        {children}
      </div>
    </div>
  );
}

function SingleGlyph({ api, source, layer, name }: { api: StudioApi; source: string; layer: string; name: string }) {
  const key = api.keys.glyph(source, layer, name);
  const g = useRecord<GlyphRecord>(api, key);
  useRevision(api);
  const [unicodeError, setUnicodeError] = useState<string | null>(null);
  const issues = useMemo(() => (g ? outlineIssues(g) : []), [g]);
  if (!g) return null;
  const bounds = api.glyphs.bounds(source, layer, name);
  const sb = sidebearings(g, bounds);
  const mark = g.lib["public.markColor"];
  const char = glyphChar(g.unicodes[0] ?? null);
  const keys = metricsKeysOf(g);
  const keyCheck = Object.keys(keys).length > 0 ? applyMetricsKeys([name], api.glyphs.lookup(source, layer)) : null;
  const outOfDate = keyCheck !== null && keyCheck.updates.size > 0;

  const commitKey = (side: MetricsSide, text: string) => {
    const value = text.trim() === "" ? null : text.trim();
    api.transact({ key: "edit.metricsKey", vars: { glyph: name } }, (tx) => {
      setEverywhere(tx, masterKeys(api, name), (rec) => withLib(rec, METRICS_LIB_KEYS[side], value));
      applyKeysEverywhere(api, tx, [name]);
    });
  };

  const commitUnicodes = (text: string) => {
    const parsed = parseUnicodes(text);
    if (!parsed.ok) {
      setUnicodeError(api.t("glyphinfo.badUnicode", { value: parsed.bad }));
      return;
    }
    const lookup = api.glyphs.lookup(source, layer);
    for (const row of api.glyphs.ordered(source, layer)) {
      if (row.name === name) continue;
      const other = lookup(row.name);
      const clash = other?.unicodes.find((u) => parsed.values.includes(u));
      if (clash !== undefined) {
        setUnicodeError(api.t("glyphinfo.unicodeTaken", { value: formatUnicodes([clash]), glyph: row.name }));
        return;
      }
    }
    setUnicodeError(null);
    api.transact({ key: "edit.unicodes", vars: { glyph: name } }, (tx) => setEverywhere(tx, masterKeys(api, name), (rec) => ({ ...rec, unicodes: parsed.values })));
  };

  return (
    <div className="gi">
      <MetricsPreview api={api} source={source} layer={layer} glyph={g} bounds={bounds} sb={sb} />
      <div className="gi-head">
        <p className="gi-name">{name}</p>
        <p className="gi-sub">
          {char && <span className="gi-char">{char}</span>}
          {g.unicodes.length > 0 ? g.unicodes.map((u) => `U+${formatUnicodes([u])}`).join(" ") : api.t("glyphinfo.unencoded")}
        </p>
      </div>
      <TextField label={api.t("glyphinfo.unicodes")} value={formatUnicodes(g.unicodes)} placeholder="0041" error={unicodeError} onCommit={commitUnicodes} />
      <FieldRow>
        <NumberField
          label={api.t("glyphinfo.lsb")}
          value={sb ? sb.left : null}
          disabled={!sb}
          onCommit={(v) => api.transact({ key: "edit.lsb", vars: { glyph: name } }, (tx) => tx.set(key, withLeftSidebearing(g, bounds, v)))}
        />
        <NumberField
          label={api.t("glyphinfo.width")}
          value={g.width}
          onCommit={(v) => api.transact({ key: "edit.width", vars: { glyph: name } }, (tx) => tx.set(key, { ...g, width: Math.max(0, Math.round(v)) }))}
        />
        <NumberField
          label={api.t("glyphinfo.rsb")}
          value={sb ? sb.right : null}
          disabled={!sb}
          onCommit={(v) => api.transact({ key: "edit.rsb", vars: { glyph: name } }, (tx) => tx.set(key, withRightSidebearing(g, bounds, v)))}
        />
      </FieldRow>
      <Disclosure label={api.t("glyphinfo.keys")} initiallyOpen={Object.keys(keys).length > 0}>
        <FieldRow>
          {(["left", "width", "right"] as const).map((side) => (
            <TextField key={side} label={api.t(`glyphinfo.key.${side}`)} value={keys[side] ?? ""} onCommit={(v) => commitKey(side, v)} />
          ))}
        </FieldRow>
      </Disclosure>
      {keyCheck && keyCheck.problems.length > 0 && (
        <ul className="gi-issues" role="status">
          {keyCheck.problems.map((p) => (
            <li key={p.side}>{api.t(`glyphinfo.keyProblem.${p.kind}`, { side: api.t(`glyphinfo.key.${p.side}`) })}</li>
          ))}
        </ul>
      )}
      {outOfDate && keyCheck.problems.length === 0 && (
        <div className="gi-keys-stale">
          <span>{api.t("glyphinfo.keysStale")}</span>
          <button type="button" className="gi-link" onClick={() => api.transact({ key: "edit.applyKeys", vars: { count: 1 } }, (tx) => void applyKeysEverywhere(api, tx, [name]))}>
            {api.t("glyphinfo.applyKeys")}
          </button>
        </div>
      )}
      <KernGroups api={api} source={source} names={[name]} />
      <div className="zs-field zs-field-wide">
        <span className="zs-field-label">{api.t("glyphinfo.color")}</span>
        <MarkColors api={api} names={[name]} current={mark?.t === "string" ? mark.v : null} />
      </div>
      <Components api={api} glyphKey={key} glyph={g} source={source} layer={layer} />
      <Anchors api={api} glyphKey={key} glyph={g} source={source} layer={layer} />
      <InterpolationInfo api={api} name={name} />
      {issues.length > 0 && (
        <div className="zs-field zs-field-wide">
          <span className="zs-field-label">{api.t("glyphinfo.checks")}</span>
          <ul className="gi-issues">
            {ISSUE_KINDS.map((kind) => {
              const count = issues.filter((i) => i.kind === kind).length;
              return count > 0 ? <li key={kind}>{api.t(`issue.${kind}`, { count })}</li> : null;
            })}
          </ul>
        </div>
      )}
      <TextField
        label={api.t("glyphinfo.note")}
        value={g.note ?? ""}
        multiline
        onCommit={(text) =>
          api.transact({ key: "edit.note", vars: { glyph: name } }, (tx) => {
            const rec = tx.get<GlyphRecord>(key);
            if (rec) tx.set(key, withNote(rec, text));
          })
        }
      />
    </div>
  );
}

function GlyphInfo({ api }: SlotProps) {
  const ref = useObservable(api.glyph);
  const selection = useObservable(api.glyphSelection);
  useRevision(api);
  const many = selection.length > 1;
  if (many) {
    const project = api.project.current();
    const source = api.master.get() ?? project?.sources[0];
    const layer = source ? api.glyphs.defaultLayer(source) : null;
    const lookup = source && layer ? api.glyphs.lookup(source, layer) : () => undefined;
    const marks = new Set(selection.map((n) => {
      const v = lookup(n)?.lib["public.markColor"];
      return v?.t === "string" ? v.v : null;
    }));
    return (
      <div className="gi">
        <p className="gi-name">{api.t("glyphinfo.selected", { count: selection.length })}</p>
        <div className="zs-field zs-field-wide">
          <span className="zs-field-label">{api.t("glyphinfo.color")}</span>
          <MarkColors api={api} names={selection} current={marks.size === 1 ? [...marks][0] : undefined} />
        </div>
        {source && <KernGroups api={api} source={source} names={selection} />}
      </div>
    );
  }
  if (!ref || !api.document.has(api.keys.glyph(ref.source, ref.layer, ref.glyph))) return <p className="gi-empty">{api.t("glyphinfo.none")}</p>;
  return <SingleGlyph key={`${ref.source}/${ref.layer}/${ref.glyph}`} api={api} source={ref.source} layer={ref.layer} name={ref.glyph} />;
}

const manifest: ModuleManifest = {
  id: "glyphinfo",
  name: "module.glyphinfo",
  modes: ["designer", "beginner"],
  contributes: {
    panels: [{ id: "glyphinfo.panel", title: "panel.glyph", slot: "right", component: GlyphInfo, defaultSize: 248, when: hasProject }],
    commands: [
      {
        id: "glyphinfo.apply-keys",
        title: "command.applyKeys",
        enabled: hasProject,
        run: (api) => {
          const names = keyTargets(api);
          api.transact({ key: "edit.applyKeys", vars: { count: names.length } }, (tx) => void applyKeysEverywhere(api, tx, names));
        },
      },
    ],
  },
};

export default manifest;
