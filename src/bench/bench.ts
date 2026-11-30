import "../design/tokens.css";
import "./bench.css";
import { OFF, contourEnd, fromGlif, synthetic, type Glyph } from "./glyph.ts";
import { Canvas2DFull, Canvas2DRetained, WebGL2Renderer, makeView, type Renderer } from "./renderers.ts";

type Scenario = "drag1" | "drag1000" | "dragAll";
type Mode = "outline" | "full";
type Dirty = Set<number> | "all";

interface Config {
  renderers: string[];
  tiers: number[];
  scenarios: Scenario[];
  modes: Mode[];
  durationMs: number;
}

interface Row {
  renderer: string;
  glyph: string;
  points: number;
  scenario: Scenario;
  mode: Mode;
  p50: number;
  p95: number;
  over: number;
  js95: number;
}

const DEFAULT: Config = {
  renderers: ["c2d-retained", "c2d-full", "webgl2"],
  tiers: [5000, 10000, 25000, 50000],
  scenarios: ["drag1", "drag1000", "dragAll"],
  modes: ["outline", "full"],
  durationMs: 1500,
};

const stage = document.getElementById("stage")!;
const status = document.getElementById("status")!;
const table = document.getElementById("results")!;
const runButton = document.getElementById("run") as HTMLButtonElement;
const raf = () => new Promise<number>((r) => requestAnimationFrame(r));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let dropped: Glyph | null = null;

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

function selection(g: Glyph, scenario: Scenario): { sel: Uint8Array; idx: Uint32Array; dirty: Dirty } {
  const sel = new Uint8Array(g.count);
  if (scenario === "dragAll") {
    sel.fill(1);
    return { sel, idx: Uint32Array.from({ length: g.count }, (_, i) => i), dirty: "all" };
  }
  const idx: number[] = [];
  const mid = Math.floor(g.starts.length / 2);
  if (scenario === "drag1") {
    const s = g.starts[mid];
    const e = contourEnd(g, mid);
    let i = s;
    while (i < e && g.types[i] === OFF) i++;
    sel[i] = 1;
    idx.push(i);
    const prev = i === s ? e - 1 : i - 1;
    const next = i + 1 < e ? i + 1 : s;
    if (g.types[prev] === OFF) idx.push(prev);
    if (g.types[next] === OFF) idx.push(next);
  } else {
    for (let i = g.starts[mid]; idx.length < Math.min(1000, g.count); i++) {
      idx.push(i % g.count);
      sel[i % g.count] = 1;
    }
  }
  return { sel, idx: Uint32Array.from(idx), dirty: new Set(idx.map((i) => g.contourOf[i])) };
}

function make(name: string, g: Glyph, sel: Uint8Array, full: boolean, dirty: Dirty): Renderer {
  const view = makeView(stage);
  if (name === "c2d-full") return new Canvas2DFull(stage, g, view, sel, full);
  if (name === "c2d-retained") return new Canvas2DRetained(stage, g, view, sel, full, dirty);
  return new WebGL2Renderer(stage, g, view, sel, full);
}

async function measure(r: Renderer, g: Glyph, idx: Uint32Array, dirty: Dirty, durationMs: number) {
  const intervals: number[] = [];
  const js: number[] = [];
  let last = await raf();
  const start = last;
  let phase = 0;
  for (;;) {
    const now = await raf();
    const t0 = performance.now();
    const next = phase + 0.12;
    const dx = 40 * (Math.sin(next) - Math.sin(phase));
    const dy = 25 * (Math.cos(next * 0.7) - Math.cos(phase * 0.7));
    phase = next;
    for (let k = 0; k < idx.length; k++) {
      g.xs[idx[k]] += dx;
      g.ys[idx[k]] += dy;
    }
    r.frame(dirty);
    js.push(performance.now() - t0);
    if (now - start > 300) intervals.push(now - last);
    last = now;
    if (now - start > durationMs + 300) break;
  }
  const a = [...intervals].sort((x, y) => x - y);
  const b = [...js].sort((x, y) => x - y);
  return { p50: pct(a, 0.5), p95: pct(a, 0.95), over: intervals.filter((x) => x > 17.5).length / (intervals.length || 1), js95: pct(b, 0.95) };
}

function render(rows: Row[]) {
  const head = "<tr><th>Renderer</th><th>Glyph</th><th>Drag</th><th>Mode</th><th>p50 ms</th><th>p95 ms</th><th>Late frames</th><th>JS p95 ms</th></tr>";
  const body = rows
    .map(
      (r) =>
        `<tr class="${r.over > 0.05 ? "slow" : ""}"><td>${r.renderer}</td><td>${r.glyph}</td><td>${r.scenario}</td><td>${r.mode}</td><td>${r.p50.toFixed(1)}</td><td>${r.p95.toFixed(1)}</td><td>${(r.over * 100).toFixed(1)} %</td><td>${r.js95.toFixed(1)}</td></tr>`,
    )
    .join("");
  table.innerHTML = head + body;
}

async function run() {
  runButton.disabled = true;
  const cfg = config();
  const rows: Row[] = [];
  const glyphs: (() => Glyph)[] = cfg.tiers.map((n) => () => synthetic(n));
  if (dropped) {
    const source = dropped;
    glyphs.push(() => ({ ...source, xs: source.xs.slice(), ys: source.ys.slice() }));
  }
  for (const build of glyphs) {
    for (const scenario of cfg.scenarios) {
      for (const mode of cfg.modes) {
        for (const name of cfg.renderers) {
          const g = build();
          const { sel, idx, dirty } = selection(g, scenario);
          status.textContent = `${name}, ${g.label}, ${scenario}, ${mode}`;
          const r = make(name, g, sel, mode === "full", dirty);
          const s = await measure(r, g, idx, dirty, cfg.durationMs);
          r.destroy();
          rows.push({ renderer: name, glyph: g.label, points: g.count, scenario, mode, ...s });
          render(rows);
          await sleep(120);
        }
      }
    }
  }
  const probe = document.createElement("canvas").getContext("webgl2");
  const info = probe?.getExtension("WEBGL_debug_renderer_info");
  const gpu = probe ? String(probe.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : probe.RENDERER)) : "no WebGL2";
  status.textContent = `Done. Device pixel ratio ${window.devicePixelRatio}, ${gpu}.`;
  (window as unknown as { __bench: unknown }).__bench = { dpr: window.devicePixelRatio, gpu, ua: navigator.userAgent, rows };
  runButton.disabled = false;
}

window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", async (e) => {
  e.preventDefault();
  const file = e.dataTransfer?.files[0];
  if (!file) return;
  try {
    dropped = fromGlif(await file.text(), file.name);
    status.textContent = `${dropped.label} will be measured after the synthetic glyphs.`;
  } catch (err) {
    status.textContent = `${file.name}: ${err instanceof Error ? err.message : String(err)}`;
  }
});
runButton.addEventListener("click", () => void run());
if (new URLSearchParams(location.search).has("auto")) void run();
