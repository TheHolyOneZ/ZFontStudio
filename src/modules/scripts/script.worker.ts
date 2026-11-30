import { transform } from "sucrase";
import { runScript, type ScriptInput } from "../../core/api.ts";

export interface ScriptJob {
  readonly code: string;
  readonly typescript: boolean;
  readonly input: ScriptInput;
}

const scope = globalThis as unknown as Record<string, unknown> & {
  onmessage: ((e: MessageEvent<ScriptJob>) => void) | null;
  postMessage(data: unknown): void;
};

const post = scope.postMessage.bind(scope);

for (const name of ["fetch", "XMLHttpRequest", "WebSocket", "EventSource", "importScripts", "indexedDB", "caches", "BroadcastChannel", "Worker", "SharedWorker", "WebTransport", "Request", "navigator", "location"]) {
  try {
    Object.defineProperty(scope, name, { value: undefined, configurable: false, writable: false });
  } catch {
    continue;
  }
}

scope.onmessage = (e) => {
  const { code, typescript, input } = e.data;
  let js = code;
  if (typescript) {
    try {
      js = transform(code, { transforms: ["typescript"], disableESTransforms: true }).code;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const line = /\((\d+):\d+\)/.exec(message);
      post({ ok: false, output: [], error: { message, line: line ? Number(line[1]) : undefined }, glyphs: [], info: [], kerning: [], groups: [], added: [], commands: [] });
      return;
    }
  }
  post(runScript(js, input));
};
