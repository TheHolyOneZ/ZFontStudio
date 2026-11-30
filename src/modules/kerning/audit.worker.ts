import { auditKerning, type AuditInput } from "./audit.ts";
import { suggestKerning } from "./suggest.ts";

export type Job = { readonly kind: "audit" | "suggest"; readonly input: AuditInput };

const scope = globalThis as unknown as {
  onmessage: ((e: MessageEvent<Job>) => void) | null;
  postMessage(data: unknown): void;
};

scope.onmessage = (e) => {
  try {
    const { kind, input } = e.data;
    scope.postMessage({ ok: true, result: kind === "audit" ? auditKerning(input) : suggestKerning(input) });
  } catch (error) {
    scope.postMessage({ ok: false, message: error instanceof Error ? error.message : String(error) });
  }
};
