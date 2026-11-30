import { getCurrentWindow } from "@tauri-apps/api/window";
import type { PointerEvent } from "react";

type Direction = Parameters<ReturnType<typeof getCurrentWindow>["startResizeDragging"]>[0];

const GRIPS: { cls: string; dir: Direction }[] = [
  { cls: "grip-n", dir: "North" },
  { cls: "grip-s", dir: "South" },
  { cls: "grip-w", dir: "West" },
  { cls: "grip-e", dir: "East" },
  { cls: "grip-nw", dir: "NorthWest" },
  { cls: "grip-ne", dir: "NorthEast" },
  { cls: "grip-sw", dir: "SouthWest" },
  { cls: "grip-se", dir: "SouthEast" },
];

export function ResizeGrips() {
  const start = (dir: Direction) => (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    void getCurrentWindow().startResizeDragging(dir);
  };
  return (
    <>
      {GRIPS.map((g) => (
        <div key={g.cls} className={`grip ${g.cls}`} onPointerDown={start(g.dir)} aria-hidden="true" />
      ))}
    </>
  );
}
