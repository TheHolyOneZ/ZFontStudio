import type { AuditFinding, DesignspaceRecord, StudioApi } from "../../core/api.ts";

export function findingText(api: StudioApi, f: AuditFinding): string {
  return api.t(`audit.${f.code}`, { count: f.glyphs?.length ?? 0, ...f.vars });
}

export function sourceName(api: StudioApi, sid: string): string {
  const ds = api.document.get<DesignspaceRecord>(api.keys.designspace());
  return ds?.masters.find((m) => m.source === sid)?.name ?? sid.split("/").pop() ?? sid;
}
