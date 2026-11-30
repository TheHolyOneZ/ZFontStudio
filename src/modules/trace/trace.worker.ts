import { traceBitmap, type Bitmap, type TraceOptions } from "../../core/api.ts";

export type TraceJob = { readonly kind: "load"; readonly bitmap: Bitmap } | { readonly kind: "trace"; readonly id: number; readonly options: TraceOptions };

const scope = globalThis as unknown as {
  onmessage: ((e: MessageEvent<TraceJob>) => void) | null;
  postMessage(data: unknown): void;
};

let bitmap: Bitmap | null = null;

scope.onmessage = (e) => {
  const job = e.data;
  if (job.kind === "load") {
    bitmap = job.bitmap;
    return;
  }
  if (!bitmap) return;
  try {
    scope.postMessage({ ok: true, id: job.id, result: traceBitmap(bitmap, job.options) });
  } catch (error) {
    scope.postMessage({ ok: false, id: job.id, message: error instanceof Error ? error.message : String(error) });
  }
};
