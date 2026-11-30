import type { AuditCode, AuditFinding, Severity } from "../../core/api.ts";

export type Area = "info" | "space" | "outlines" | "components" | "characters" | "kerning" | "color";

export const AREAS: readonly Area[] = ["info", "space", "outlines", "components", "characters", "kerning", "color"];

const AREA_OF: Readonly<Record<AuditCode, Area>> = {
  noFamily: "info",
  noStyle: "info",
  badUpm: "info",
  badVertical: "info",
  clipped: "info",
  noRegular: "info",
  defaultName: "info",
  axisRange: "space",
  axisPositive: "space",
  axisTag: "space",
  noDefaultMaster: "space",
  duplicateMaster: "space",
  duplicateInstance: "space",
  incompatible: "space",
  compatWarning: "space",
  openContour: "outlines",
  wrongDirection: "outlines",
  outlineNotes: "outlines",
  emptyEncoded: "outlines",
  missingComponent: "components",
  componentCycle: "components",
  duplicateUnicode: "characters",
  noNotdef: "characters",
  noSpace: "characters",
  badName: "characters",
  markWidth: "characters",
  kernMissing: "kerning",
  colorMissing: "color",
  colorIndex: "color",
  colorNoPalette: "color",
};

export const areaOf = (code: AuditCode): Area => AREA_OF[code];

export type Filter = "all" | Severity;

export function byArea<T extends { readonly finding: AuditFinding }>(items: readonly T[], filter: Filter): { area: Area; items: T[] }[] {
  const rank: Readonly<Record<Severity, number>> = { error: 0, warning: 1, note: 2 };
  return AREAS.map((area) => ({
    area,
    items: items.filter((i) => areaOf(i.finding.code) === area && (filter === "all" || i.finding.severity === filter)).sort((a, b) => rank[a.finding.severity] - rank[b.finding.severity]),
  })).filter((g) => g.items.length > 0);
}
