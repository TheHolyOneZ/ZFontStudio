import "@fontsource-variable/inter";
import "../design/tokens.css";
import "./bench.css";
import { createRoot } from "react-dom/client";
import { createStudio } from "../core/api.ts";
import type { ProjectSnapshot } from "../core/document/snapshot.ts";
import type { ModuleManifest } from "../core/manifest.ts";
import { detectPlatform } from "../core/platform.ts";
import { t } from "../lib/i18n.ts";
import { GlyphEditor } from "../modules/glyphs/Editor.tsx";
import { refId, selectAll } from "../modules/glyphs/geometry.ts";
import { currentGlyph, sessionFor } from "../modules/glyphs/session.ts";
import { toScreen } from "../modules/glyphs/view.ts";
import { OFF, synthetic } from "./glyph.ts";

type Scenario = "drag1" | "drag1000" | "dragAll";

interface Config {
  tiers: number[];
  scenarios: Scenario[];
  fills: boolean[];
  durationMs: number;
}

interface Row {
  points: number;
  scenario: Scenario;
  fill: boolean;
  p50: number;
  p95: number;
  over: number;
  input95: number;
  frames: number;
  moved: boolean;
}

const DEFAULT: Config = {
  tiers: [1000, 5000, 10000, 25000],
  scenarios: ["drag1", "drag1000", "dragAll"],
  fills: [false, true],
  durationMs: 2000,
};

const found = import.meta.glob<ModuleManifest>("../modules/*/index.{ts,tsx}", { eager: true, import: "default" });
const stage = document.getElementById("stage")!;
const status = document.getElementById("status")!;
const table = document.getElementById("results")!;
const runButton = document.getElementById("run") as HTMLButtonElement;
const raf = () => new Promise<number>((r) => requestAnimationFrame(r));

const capture = Element.prototype.setPointerCapture;
Element.prototype.setPointerCapture = function (this: Element, id: number) {
  try {
    capture.call(this, id);
  } catch {
    return;
  }
};

function config(): Config {
  if (location.hash.length < 2) return DEFAULT;
  try {
    return { ...DEFAULT, ...(JSON.parse(decodeURIComponent(location.hash.slice(1))) as Partial<Config>) };
  } catch {
    return DEFAULT;
  }
}

function pct(sorted: number[], p: number) {
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] : 0;
}

function snapshotOf(points: number): ProjectSnapshot {
  const g = synthetic(points);
  const contours = Array.from(g.starts, (s, c) => {
    const e = c + 1 < g.starts.length ? g.starts[c + 1] : g.count;
    const pts = [];
    for (let i = s; i < e; i++) {
      const off = g.types[i] === OFF;
      pts.push({ x: Math.round(g.xs[i]), y: Math.round(g.ys[i]), type: off ? ("offcurve" as const) : ("curve" as const), smooth: !off });
    }
    return { points: pts };
  });
  const glyph = { name: "dense", width: 1000, height: 0, unicodes: [], contours, components: [], anchors: [], guidelines: [], lib: {} };
  return {
    name: "Bench",
    path: "/bench/Bench.ufo",
    format: "ufo",
    warnings: [],
    sources: [
      {
        id: "Bench.ufo",
        name: "Bench",
        path: "/bench/Bench.ufo",
        location: {},
        info: { unitsPerEm: { t: "integer", v: 1000 } },
        lib: {},
        features: "",
        groups: {},
        kerning: [],
        layers: [{ name: "public.default", isDefault: true, lib: {}, glyphs: [glyph] }],
      },
    ],
  };
}

function pointer(type: string, target: Element, x: number, y: number) {
  target.dispatchEvent(
    new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: type === "pointerup" ? 0 : 1, pointerId: 1, pointerType: "mouse", isPrimary: true }),
  );
}

async function measure(points: number, scenario: Scenario, fill: boolean, durationMs: number): Promise<Row> {
  const studio = createStudio({
    platform: detectPlatform(navigator),
    t,
    projectBackend: { pick: async () => null, load: async () => snapshotOf(points) },
  });
  studio.install(Object.values(found));
  studio.settings.set("glyphs.fill", fill);
  await studio.api.project.openPath("/bench/Bench.ufo");
  studio.api.glyph.set({ source: "Bench.ufo", layer: "public.default", glyph: "dense" });
  const host = document.createElement("div");
  host.style.cssText = "position:absolute;inset:0";
  stage.append(host);
  const root = createRoot(host);
  root.render(<GlyphEditor api={studio.api} />);
  for (let i = 0; i < 20; i++) await raf();

  const session = sessionFor(studio.api);
  const g = currentGlyph(studio.api)!;
  const mid = Math.floor(g.contours.length / 2);
  if (scenario === "drag1000") {
    const ids: string[] = [];
    for (let c = mid; ids.length < 1000 && c < g.contours.length; c++) {
      for (let p = 0; p < g.contours[c].points.length && ids.length < 1000; p++) ids.push(refId(c, p));
    }
    session.selection = new Set(ids);
  } else if (scenario === "dragAll") {
    session.selection = new Set(selectAll(g));
  }
  session.notify();
  await raf();

  const editor = host.querySelector(".glyph-editor")!;
  const rect = editor.getBoundingClientRect();
  const p = g.contours[mid].points[2];
  const [sx, sy] = toScreen(session.view!, p.x, p.y);
  const x0 = rect.left + sx;
  const y0 = rect.top + sy;
  pointer("pointerdown", editor, x0, y0);

  const intervals: number[] = [];
  const input: number[] = [];
  let last = await raf();
  const start = last;
  let phase = 0;
  for (;;) {
    const now = await raf();
    phase += 0.12;
    const t0 = performance.now();
    pointer("pointermove", editor, x0 + 60 * Math.sin(phase), y0 + 40 * Math.sin(phase * 0.7));
    input.push(performance.now() - t0);
    if (now - start > 400) intervals.push(now - last);
    last = now;
    if (now - start > durationMs + 400) break;
  }
  pointer("pointerup", editor, x0, y0);
  await raf();
  const moved = currentGlyph(studio.api) !== g && studio.api.history.canUndo();
  root.unmount();
  host.remove();

  const a = [...intervals].sort((x, y) => x - y);
  const b = [...input].sort((x, y) => x - y);
  return {
    points: g.contours.reduce((n, c) => n + c.points.length, 0),
    scenario,
    fill,
    p50: pct(a, 0.5),
    p95: pct(a, 0.95),
    over: intervals.filter((x) => x > 17.5).length / (intervals.length || 1),
    input95: pct(b, 0.95),
    frames: intervals.length,
    moved,
  };
}

function render(rows: Row[]) {
  const head = "<tr><th>Points</th><th>Drag</th><th>Fill</th><th>p50 ms</th><th>p95 ms</th><th>Late frames</th><th>Input p95 ms</th><th>Moved</th></tr>";
  const body = rows
    .map(
      (r) =>
        `<tr class="${r.over > 0.05 ? "slow" : ""}"><td>${r.points}</td><td>${r.scenario}</td><td>${r.fill ? "on" : "off"}</td><td>${r.p50.toFixed(1)}</td><td>${r.p95.toFixed(1)}</td><td>${(r.over * 100).toFixed(1)} %</td><td>${r.input95.toFixed(2)}</td><td>${r.moved ? "yes" : "no"}</td></tr>`,
    )
    .join("");
  table.innerHTML = head + body;
}

async function run() {
  runButton.disabled = true;
  const cfg = config();
  const rows: Row[] = [];
  for (const points of cfg.tiers) {
    for (const scenario of cfg.scenarios) {
      for (const fill of cfg.fills) {
        status.textContent = `${points} points, ${scenario}, fill ${fill ? "on" : "off"}`;
        rows.push(await measure(points, scenario, fill, cfg.durationMs));
        render(rows);
      }
    }
  }
  status.textContent = `Done. Device pixel ratio ${window.devicePixelRatio}.`;
  const result = { dpr: window.devicePixelRatio, ua: navigator.userAgent, rows };
  (window as unknown as { __bench: unknown }).__bench = result;
  document.title = "bench-done";
  const report = new URLSearchParams(location.search).get("report");
  if (report) await fetch(report, { method: "POST", mode: "no-cors", body: JSON.stringify(result) }).catch(() => undefined);
  runButton.disabled = false;
}

runButton.addEventListener("click", () => void run());
if (new URLSearchParams(location.search).has("auto")) void run();
