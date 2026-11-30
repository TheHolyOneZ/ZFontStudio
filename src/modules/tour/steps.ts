import type { Mode, TKey } from "../../core/api.ts";

export interface TourStep {
  readonly target: string | null;
  readonly title: TKey;
  readonly body: TKey;
}

export const STEPS: Readonly<Record<Mode, readonly TourStep[]>> = {
  designer: [
    { target: ".titlebar-views", title: "tour.views", body: "tour.viewsBody" },
    { target: ".tool-rail", title: "tour.tools", body: "tour.toolsBody" },
    { target: ".panel-left", title: "tour.left", body: "tour.leftBody" },
    { target: ".panel-right", title: "tour.right", body: "tour.rightBody" },
    { target: ".status-bar", title: "tour.status", body: "tour.statusBody" },
    { target: ".titlebar-mode", title: "tour.mode", body: "tour.modeBody" },
    { target: null, title: "tour.palette", body: "tour.paletteBody" },
  ],
  beginner: [
    { target: ".panel-right", title: "tour.steps", body: "tour.stepsBody" },
    { target: ".titlebar-views", title: "tour.views", body: "tour.viewsBeginnerBody" },
    { target: ".tool-rail", title: "tour.tools", body: "tour.toolsBeginnerBody" },
    { target: ".titlebar-mode", title: "tour.mode", body: "tour.modeBeginnerBody" },
    { target: null, title: "tour.palette", body: "tour.paletteBody" },
  ],
};

export const seenSetting = (mode: Mode) => (mode === "beginner" ? "tour.seen-beginner" : "tour.seen-designer");
