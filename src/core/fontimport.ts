import { createSignal } from "./events.ts";

export interface FontLicence {
  readonly fsType: number;
  readonly restricted: boolean;
  readonly previewPrint: boolean;
  readonly editable: boolean;
  readonly noSubsetting: boolean;
  readonly bitmapOnly: boolean;
  readonly ofl: boolean;
  readonly open: boolean;
  readonly reservedNames: readonly string[];
  readonly licence?: string | null;
  readonly licenceUrl?: string | null;
  readonly copyright?: string | null;
}

export interface FontSummary {
  readonly path: string;
  readonly family: string;
  readonly style: string;
  readonly glyphs: number;
  readonly variable: boolean;
  readonly outlines: "truetype" | "postscript" | "none";
  readonly licence: FontLicence;
  readonly index: number;
  readonly faces: readonly string[];
}

export interface ImportReport {
  readonly ufo: string;
  readonly glyphs: number;
  readonly kerning: number;
  readonly features: boolean;
  readonly variable: boolean;
  readonly pointAnchored: number;
}

export interface FontImportFailure {
  readonly path: string;
  readonly message: string;
}

export interface FontImportBackend {
  pick(): Promise<string | null>;
  inspect(path: string, index: number): Promise<FontSummary>;
  convert(path: string, index: number): Promise<ImportReport>;
}

export interface FontImportAccess {
  available(): boolean;
  start(path?: string): Promise<boolean>;
  pending(): FontSummary | null;
  confirm(): Promise<boolean>;
  pickFace(index: number): Promise<void>;
  cancel(): void;
  busy(): boolean;
  report(): ImportReport | null;
  failure(): FontImportFailure | null;
  dismiss(): void;
  subscribe(listener: () => void): () => void;
  version(): number;
}

export function needsLicenceCheck(licence: FontLicence): boolean {
  return licence.restricted || licence.bitmapOnly || !licence.open || licence.reservedNames.length > 0;
}

function message(e: unknown): string {
  if (e && typeof e === "object" && "message" in e && typeof (e as { message: unknown }).message === "string") return (e as { message: string }).message;
  return String(e);
}

export function createFontImport(backend: FontImportBackend | undefined, openPath: (path: string) => Promise<boolean>): FontImportAccess {
  const signal = createSignal();
  let pending: FontSummary | null = null;
  let report: ImportReport | null = null;
  let failure: FontImportFailure | null = null;
  let busy = false;

  const settle = (next: { pending?: FontSummary | null; report?: ImportReport | null; failure?: FontImportFailure | null; busy?: boolean }) => {
    if (next.pending !== undefined) pending = next.pending;
    if (next.report !== undefined) report = next.report;
    if (next.failure !== undefined) failure = next.failure;
    if (next.busy !== undefined) busy = next.busy;
    signal.notify();
  };

  async function convert(summary: FontSummary): Promise<boolean> {
    if (!backend) return false;
    settle({ pending: null, busy: true });
    try {
      const done = await backend.convert(summary.path, summary.index);
      const opened = await openPath(done.ufo);
      settle({ busy: false, report: opened ? done : null });
      return opened;
    } catch (e) {
      settle({ busy: false, failure: { path: summary.path, message: message(e) } });
      return false;
    }
  }

  return {
    available: () => !!backend,
    async start(path) {
      if (!backend || busy) return false;
      const chosen = path ?? (await backend.pick());
      if (!chosen) return false;
      settle({ report: null, failure: null, busy: true });
      let summary: FontSummary;
      try {
        summary = await backend.inspect(chosen, 0);
      } catch (e) {
        settle({ busy: false, failure: { path: chosen, message: message(e) } });
        return false;
      }
      if (needsLicenceCheck(summary.licence) || summary.variable || summary.faces.length > 1) {
        settle({ busy: false, pending: summary });
        return true;
      }
      settle({ busy: false });
      return convert(summary);
    },
    pending: () => pending,
    async confirm() {
      return pending ? convert(pending) : false;
    },
    async pickFace(index) {
      if (!backend || !pending || busy || index === pending.index) return;
      const { path } = pending;
      settle({ busy: true });
      try {
        settle({ busy: false, pending: await backend.inspect(path, index) });
      } catch (e) {
        settle({ busy: false, pending: null, failure: { path, message: message(e) } });
      }
    },
    cancel() {
      settle({ pending: null });
    },
    busy: () => busy,
    report: () => report,
    failure: () => failure,
    dismiss() {
      settle({ report: null, failure: null });
    },
    subscribe: signal.subscribe,
    version: signal.version,
  };
}
