import type { ModuleManifest, StudioApi } from "../../core/api.ts";
import { ReportStatus, ReportView } from "./ReportView.tsx";

const REPORT_VIEW = "report.view";
const hasProject = (api: StudioApi) => !!api.project.current();

const manifest: ModuleManifest = {
  id: "report",
  name: "module.report",
  modes: ["designer", "beginner"],
  contributes: {
    views: [{ id: REPORT_VIEW, title: "view.check", component: ReportView, order: 6, when: hasProject, sharedPanels: false }],
    commands: [{ id: "report.show", title: "command.showCheck", enabled: hasProject, run: (api) => api.view.set(REPORT_VIEW) }],
    shortcuts: [
      { id: "report.show.keys", command: "report.show", keys: "Mod+5" },
      // Ctrl+C for checks only where it is free: on Windows and Linux it is
      // already the glyph editor's copy chord (glyphs.copy, Mod+C).
      { id: "report.show.ctrl-c", command: "report.show", keys: "Ctrl+C", platforms: ["mac"] },
    ],
    status: [{ id: "report.status", align: "end", component: ReportStatus, order: 5 }],
  },
};

export default manifest;
