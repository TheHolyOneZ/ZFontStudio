import type { ExportSummary, StudioApi } from "../../core/api.ts";

export const hintWarns = (h: NonNullable<ExportSummary["hinting"]>) => h.kind === "missing" || h.kind === "failed";

export function hintingText(api: StudioApi, h: NonNullable<ExportSummary["hinting"]>): string {
  switch (h.kind) {
    case "cff":
      return api.t("export.hintedCff");
    case "ttfautohint":
      return api.t("export.hintedTtf", { version: h.version });
    case "missing":
      return api.t("export.hintMissing");
    case "unsupported":
      return api.t("export.hintVariable");
    case "failed":
      return api.t("export.hintFailed", { message: h.message });
    default:
      return "";
  }
}
