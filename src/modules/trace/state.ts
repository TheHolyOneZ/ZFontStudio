import { createSignal, otsu, placementFor, placeTrace, type Bitmap, type Contour, type FitMode, type GlyphRecord, type GlyphRef, type InfoRecord, type Placement, type StudioApi, type TraceResult } from "../../core/api.ts";

export const MAX_SIDE = 2400;

export interface TraceSettings {
  readonly threshold: number;
  readonly smoothing: number;
  readonly speckle: number;
  readonly invert: boolean;
  readonly fit: FitMode;
  readonly size: number;
  readonly dx: number;
  readonly dy: number;
  readonly showImage: boolean;
}

export interface TraceSession {
  readonly key: string;
  readonly ref: GlyphRef;
  readonly image: CanvasImageSource;
  readonly width: number;
  readonly height: number;
  settings: TraceSettings;
  result: TraceResult | null;
  preview: Contour[];
  busy: boolean;
  failure: string | null;
  added: number | null;
  worker: Worker;
  job: number;
}

interface TraceState {
  readonly sessions: Map<string, TraceSession>;
  readonly signal: ReturnType<typeof createSignal>;
  failure: string | null;
}

const states = new WeakMap<StudioApi, TraceState>();

export function traceState(api: StudioApi): TraceState {
  let s = states.get(api);
  if (!s) {
    s = { sessions: new Map(), signal: createSignal(), failure: null };
    states.set(api, s);
  }
  return s;
}

export const refKey = (ref: GlyphRef) => `${ref.source}\u0000${ref.layer}\u0000${ref.glyph}`;

export function currentSession(api: StudioApi): TraceSession | null {
  const ref = api.glyph.get();
  return ref ? (traceState(api).sessions.get(refKey(ref)) ?? null) : null;
}

function number(fields: InfoRecord["fields"] | undefined, key: string): number | null {
  const v = fields?.[key];
  return v && (v.t === "integer" || v.t === "real") ? v.v : null;
}

export function metricsFor(api: StudioApi, source: string) {
  const fields = api.document.get<InfoRecord>(api.keys.info(source))?.fields;
  const upm = number(fields, "unitsPerEm") ?? 1000;
  return {
    upm,
    ascender: number(fields, "ascender") ?? Math.round(upm * 0.8),
    descender: number(fields, "descender") ?? Math.round(-upm * 0.2),
    capHeight: number(fields, "capHeight"),
    xHeight: number(fields, "xHeight"),
  };
}

export function placementOf(api: StudioApi, session: TraceSession): Placement {
  const s = session.settings;
  const base = placementFor(s.fit, { ink: session.result?.ink ?? null, height: session.height }, metricsFor(api, session.ref.source));
  const f = s.size / 100;
  if (s.fit === "image") return { scale: base.scale * f, x: base.x * f + s.dx, y: base.y + s.dy };
  return { scale: base.scale * f, x: base.x * f + s.dx, y: base.y * f + s.dy };
}

function refresh(api: StudioApi, session: TraceSession) {
  session.preview = session.result ? placeTrace(session.result, placementOf(api, session)) : [];
}

export function decodeToBitmap(source: CanvasImageSource & { width: number; height: number }): { bitmap: Bitmap; canvas: HTMLCanvasElement } {
  const scale = Math.min(1, MAX_SIDE / Math.max(source.width, source.height));
  const width = Math.max(1, Math.round(source.width * scale));
  const height = Math.max(1, Math.round(source.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0, width, height);
  const data = ctx.getImageData(0, 0, width, height).data;
  const luminance = new Uint8Array(width * height);
  const alpha = new Uint8Array(width * height);
  let transparent = false;
  for (let i = 0, j = 0; i < luminance.length; i++, j += 4) {
    luminance[i] = Math.round(0.2126 * data[j] + 0.7152 * data[j + 1] + 0.0722 * data[j + 2]);
    alpha[i] = data[j + 3];
    if (data[j + 3] < 250) transparent = true;
  }
  return { bitmap: transparent ? { width, height, luminance, alpha } : { width, height, luminance }, canvas };
}

export function run(api: StudioApi, session: TraceSession) {
  const s = session.settings;
  session.busy = true;
  session.job++;
  session.worker.postMessage({ kind: "trace", id: session.job, options: { threshold: s.threshold, smoothing: s.smoothing, speckle: s.speckle, invert: s.invert } });
  traceState(api).signal.notify();
}

export async function startTrace(api: StudioApi, blob: Blob): Promise<boolean> {
  const ref = api.glyph.get();
  const state = traceState(api);
  if (!ref) return false;
  let decoded: { bitmap: Bitmap; canvas: HTMLCanvasElement };
  try {
    const image = await createImageBitmap(blob);
    decoded = decodeToBitmap(image);
    image.close();
  } catch {
    state.failure = api.t("trace.unreadable");
    state.signal.notify();
    return false;
  }
  state.failure = null;
  const key = refKey(ref);
  closeTrace(api, key);
  const worker = new Worker(new URL("./trace.worker.ts", import.meta.url), { type: "module" });
  const threshold = otsu(decoded.bitmap);
  const session: TraceSession = {
    key,
    ref,
    image: decoded.canvas,
    width: decoded.bitmap.width,
    height: decoded.bitmap.height,
    settings: { threshold, smoothing: 0.5, speckle: Math.max(4, Math.round((decoded.bitmap.width * decoded.bitmap.height) / 40000)), invert: false, fit: "image", size: 100, dx: 0, dy: 0, showImage: true },
    result: null,
    preview: [],
    busy: true,
    failure: null,
    added: null,
    worker,
    job: 0,
  };
  worker.onmessage = (e: MessageEvent<{ ok: true; id: number; result: TraceResult } | { ok: false; id: number; message: string }>) => {
    const reply = e.data;
    if (reply.id !== session.job) return;
    session.busy = false;
    if (reply.ok) {
      session.result = reply.result;
      session.failure = null;
      refresh(api, session);
    } else session.failure = reply.message;
    state.signal.notify();
  };
  worker.postMessage({ kind: "load", bitmap: decoded.bitmap });
  state.sessions.set(key, session);
  run(api, session);
  return true;
}

export function updateSettings(api: StudioApi, session: TraceSession, patch: Partial<TraceSettings>) {
  const before = session.settings;
  session.settings = { ...before, ...patch };
  session.added = null;
  const retrace = (["threshold", "smoothing", "speckle", "invert"] as const).some((k) => k in patch && patch[k] !== before[k]);
  if (retrace) run(api, session);
  else {
    refresh(api, session);
    traceState(api).signal.notify();
  }
}

export function closeTrace(api: StudioApi, key: string) {
  const state = traceState(api);
  const session = state.sessions.get(key);
  if (!session) return;
  session.worker.terminate();
  state.sessions.delete(key);
  state.signal.notify();
}

export function addOutlines(api: StudioApi, session: TraceSession): number {
  const key = api.keys.glyph(session.ref.source, session.ref.layer, session.ref.glyph);
  const glyph = api.document.get<GlyphRecord>(key);
  if (!glyph || session.preview.length === 0) return 0;
  const empty = glyph.contours.length === 0 && glyph.components.length === 0;
  let contours = session.preview;
  let width = glyph.width;
  let shift = 0;
  if (empty) {
    let xMin = Infinity;
    let xMax = -Infinity;
    for (const c of contours) for (const p of c.points) {
      xMin = Math.min(xMin, p.x);
      xMax = Math.max(xMax, p.x);
    }
    const side = Math.round(metricsFor(api, session.ref.source).upm * 0.05);
    shift = side - xMin;
    contours = contours.map((c) => ({ ...c, points: c.points.map((p) => ({ ...p, x: p.x + shift })) }));
    width = xMax - xMin + side * 2;
  }
  api.transact({ key: "edit.trace", vars: { glyph: session.ref.glyph } }, (tx) => {
    const current = tx.get<GlyphRecord>(key);
    if (!current) return;
    tx.set(key, { ...current, contours: [...current.contours, ...contours], width });
  });
  if (shift !== 0) session.settings = { ...session.settings, dx: session.settings.dx + shift };
  refresh(api, session);
  session.added = contours.length;
  traceState(api).signal.notify();
  return contours.length;
}
