import { createSignal, type StudioApi } from "../../core/api.ts";
import type { AuditResult } from "./audit.ts";
import type { SuggestResult } from "./suggest.ts";

export interface JobState<R> {
  running: boolean;
  source: string | null;
  revision: number;
  result: R | null;
  failure: string | null;
  done: Set<string>;
}

export type KerningTab = "check" | "suggest";

export interface KerningState {
  tab: KerningTab;
  readonly check: JobState<AuditResult>;
  readonly suggest: JobState<SuggestResult>;
  readonly signal: ReturnType<typeof createSignal>;
}

const states = new WeakMap<StudioApi, KerningState>();

const job = <R>(): JobState<R> => ({ running: false, source: null, revision: -1, result: null, failure: null, done: new Set() });

export function kerningState(api: StudioApi): KerningState {
  let s = states.get(api);
  if (!s) {
    s = { tab: "check", check: job(), suggest: job(), signal: createSignal() };
    states.set(api, s);
  }
  return s;
}
