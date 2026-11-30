import { useSyncExternalStore } from "react";
import { createSignal, type AuditFinding, type ExportKind, type InfoRecord, type SlotProps, type StudioApi } from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { isOfl, reservedConflicts, reservedNames } from "./licence.ts";

export interface ExportExtra {
  readonly web?: boolean;
  readonly run?: () => Promise<boolean>;
}

interface ReservedState {
  pending: { kind: ExportKind; extra: ExportExtra; family: string; names: readonly string[] } | null;
  blocked: { kind: ExportKind; extra: ExportExtra; findings: readonly AuditFinding[] } | null;
  acknowledged: string | null;
  readonly signal: ReturnType<typeof createSignal>;
}

const states = new WeakMap<StudioApi, ReservedState>();

function stateOf(api: StudioApi): ReservedState {
  let s = states.get(api);
  if (!s) {
    s = { pending: null, blocked: null, acknowledged: null, signal: createSignal() };
    states.set(api, s);
  }
  return s;
}

function text(fields: InfoRecord["fields"] | undefined, key: string): string {
  const v = fields?.[key];
  return v?.t === "string" ? v.v : "";
}

const STATIC: ReadonlySet<ExportKind> = new Set(["staticTtf", "staticOtf"]);

export function blockingFindings(findings: readonly AuditFinding[], kind: ExportKind): AuditFinding[] {
  return findings.filter((f) => f.severity === "error" && (!STATIC.has(kind) || f.source !== undefined));
}

function start(api: StudioApi, kind: ExportKind, extra: ExportExtra): Promise<boolean> {
  if (extra.run) return extra.run();
  return api.exports.run(kind, { hint: api.settings.get<boolean>(HINT_SETTING), web: extra.web ?? false });
}

export function requestExport(api: StudioApi, kind: ExportKind, extra: ExportExtra = {}, checked = false): void {
  const project = api.project.current();
  const state = stateOf(api);
  if (!checked && project) {
    const findings = blockingFindings(api.audit().findings, kind);
    if (findings.length > 0) {
      state.blocked = { kind, extra, findings };
      state.signal.notify();
      return;
    }
  }
  const sid = project?.sources[0];
  const fields = sid ? api.document.get<InfoRecord>(api.keys.info(sid))?.fields : undefined;
  const licence = ["copyright", "openTypeNameLicense", "openTypeNameLicenseURL"].map((k) => text(fields, k)).join("\n");
  const family = text(fields, "familyName");
  const names = isOfl(licence) ? reservedConflicts(family, reservedNames(licence)) : [];
  if (project && names.length > 0 && state.acknowledged !== project.path) {
    state.pending = { kind, extra, family, names };
    state.signal.notify();
    return;
  }
  void start(api, kind, extra);
}

export const HINT_SETTING = "export.hint";

export function ReservedNotice({ api }: SlotProps) {
  const state = stateOf(api);
  useSyncExternalStore(state.signal.subscribe, state.signal.version);
  const pending = state.pending;
  if (!pending) return null;
  const close = () => {
    state.pending = null;
    state.signal.notify();
  };
  return (
    <div className="notice notice-warning" role="alertdialog" aria-labelledby="export-reserved">
      <div className="notice-text">
        <p id="export-reserved">{api.t("export.reserved", { family: pending.family, names: pending.names.join(", ") })}</p>
        <p className="notice-list">{api.t("export.reservedWhy")}</p>
      </div>
      <div className="notice-actions">
        <Button
          onClick={() => {
            close();
            void api.commands.execute("fontinfo.show");
          }}
        >
          {api.t("export.rename")}
        </Button>
        <Button
          onClick={() => {
            state.acknowledged = api.project.current()?.path ?? null;
            close();
            void start(api, pending.kind, pending.extra);
          }}
        >
          {api.t("export.anyway")}
        </Button>
        <Button onClick={close}>{api.t("fonts.cancel")}</Button>
      </div>
    </div>
  );
}

export function AuditNotice({ api }: SlotProps) {
  const state = stateOf(api);
  useSyncExternalStore(state.signal.subscribe, state.signal.version);
  const blocked = state.blocked;
  if (!blocked) return null;
  const close = () => {
    state.blocked = null;
    state.signal.notify();
  };
  const first = blocked.findings.slice(0, 2);
  return (
    <div className="notice notice-warning" role="alertdialog" aria-labelledby="export-audit">
      <div className="notice-text">
        <p id="export-audit">{api.t("export.audit", { count: blocked.findings.length })}</p>
        <ul className="notice-list">
          {first.map((f, i) => (
            <li key={i}>{api.t(`audit.${f.code}`, { count: f.glyphs?.length ?? 0, ...f.vars })}</li>
          ))}
        </ul>
      </div>
      <div className="notice-actions">
        <Button
          onClick={() => {
            close();
            void api.commands.execute("report.show");
          }}
        >
          {api.t("export.showProblems")}
        </Button>
        <Button
          onClick={() => {
            close();
            requestExport(api, blocked.kind, blocked.extra, true);
          }}
        >
          {api.t("export.anyway")}
        </Button>
        <Button onClick={close}>{api.t("fonts.cancel")}</Button>
      </div>
    </div>
  );
}
