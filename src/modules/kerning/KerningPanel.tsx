import { useEffect, useState, useSyncExternalStore } from "react";
import { groupLabel, KERN1, KERN2, type GlyphRecord, type GroupRecord, type InfoRecord, type KerningRecord, type SlotProps, type StudioApi } from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { useObservable, useRevision } from "../../ui/hooks.ts";
import { AUDIT_KINDS, REMOVABLE, type AuditFinding, type AuditInput, type AuditKind } from "./audit.ts";
import type { Job } from "./audit.worker.ts";
import { kerningState, type JobState, type KerningTab } from "./state.ts";
import { suggestFloor, type Suggestion, type SuggestResult } from "./suggest.ts";

const SHOWN = 200;

type Reply<R> = { ok: true; result: R } | { ok: false; message: string };
type TFn = StudioApi["t"];
type Key = Parameters<TFn>[0];

const KIND_TITLE: Record<AuditKind, Key> = {
  collision: "kerning.kind.collision",
  conflict: "kerning.kind.conflict",
  missing: "kerning.kind.missing",
  redundant: "kerning.kind.redundant",
  tiny: "kerning.kind.tiny",
};

function currentSource(api: StudioApi): string | null {
  const project = api.project.current();
  if (!project) return null;
  const chosen = api.master.get();
  return chosen && project.sources.includes(chosen) ? chosen : project.sources[0];
}

function unitsPerEm(api: StudioApi, source: string): number {
  const upm = api.document.get<InfoRecord>(api.keys.info(source))?.fields.unitsPerEm;
  return upm && (upm.t === "integer" || upm.t === "real") && upm.v > 0 ? upm.v : 1000;
}

function jobInput(api: StudioApi, source: string): AuditInput | null {
  const layer = api.glyphs.defaultLayer(source);
  if (!layer) return null;
  const lookup = api.glyphs.lookup(source, layer);
  const glyphs = api.glyphs.ordered(source, layer).flatMap((r) => {
    const g = lookup(r.name);
    return g ? [g as GlyphRecord] : [];
  });
  const pairs = api.document.list(api.keys.kernOf(source)).flatMap((k) => {
    const r = api.document.get<KerningRecord>(k);
    return r ? [[r.first, r.second, r.value] as const] : [];
  });
  const groups = api.document.list(api.keys.groupsOf(source)).flatMap((k) => {
    const g = api.document.get<GroupRecord>(k);
    return g ? [[g.name, g.members] as const] : [];
  });
  return { upm: unitsPerEm(api, source), pairs, groups, glyphs };
}

function startJob<R>(api: StudioApi, kind: Job["kind"], target: JobState<R>): void {
  const state = kerningState(api);
  const source = currentSource(api);
  if (!source || target.running) return;
  const input = jobInput(api, source);
  if (!input) return;
  target.running = true;
  target.failure = null;
  target.source = source;
  target.revision = api.document.revision();
  state.signal.notify();
  const worker = new Worker(new URL("./audit.worker.ts", import.meta.url), { type: "module" });
  const finish = (reply: Reply<R>) => {
    worker.terminate();
    target.running = false;
    if (reply.ok) {
      target.result = reply.result;
      target.done = new Set();
    } else {
      target.failure = reply.message;
    }
    state.signal.notify();
  };
  worker.onmessage = (e: MessageEvent<Reply<R>>) => finish(e.data);
  worker.onerror = (e) => finish({ ok: false, message: e.message || "worker error" });
  const job: Job = { kind, input };
  worker.postMessage(job);
}

export function startAudit(api: StudioApi): void {
  const state = kerningState(api);
  state.tab = "check";
  startJob(api, "audit", state.check);
}

export function startSuggest(api: StudioApi): void {
  const state = kerningState(api);
  state.tab = "suggest";
  startJob(api, "suggest", state.suggest);
}

const findingId = (f: AuditFinding) => `${f.kind}\u0000${f.first}\u0000${f.second}`;
const suggestionId = (s: Suggestion) => `${s.first}\u0000${s.second}`;

function sample(api: StudioApi, source: string, name: string): string | null {
  if (!name.startsWith(KERN1) && !name.startsWith(KERN2)) return name;
  return api.document.get<GroupRecord>(api.keys.group(source, name))?.members[0] ?? null;
}

function Detail({ t, f }: { t: TFn; f: AuditFinding }) {
  switch (f.kind) {
    case "collision":
      return (
        <>
          {t("kerning.collisionDetail", { left: f.left ?? "", right: f.right ?? "", gap: -(f.gap ?? 0) })}
          {(f.count ?? 0) > 1 && ` ${t("kerning.collisionCount", { count: f.count ?? 0 })}`}
        </>
      );
    case "redundant":
      return <>{t("kerning.redundantDetail")}</>;
    case "tiny":
      return <>{t("kerning.tinyDetail", { count: Math.abs(f.value - (f.fallback ?? 0)) })}</>;
    case "missing":
      return <>{t("kerning.missingDetail")}</>;
    case "conflict":
      return <>{t(f.first ? "kerning.conflictLeft" : "kerning.conflictRight", { groups: (f.groups ?? []).map(groupLabel).join(", ") })}</>;
  }
}

function useJob<R>(api: StudioApi, target: JobState<R>, source: string) {
  const revision = useRevision(api);
  const result = target.result && target.source === source ? target.result : null;
  return { result, stale: !!result && revision !== target.revision };
}

function Head({ busy, fresh, label, onRun, status, bad }: { busy: boolean; fresh: boolean; label: string; onRun: () => void; status: string; bad: boolean }) {
  return (
    <div className="ka-head">
      <Button tone={fresh ? "quiet" : "primary"} disabled={busy} onClick={onRun}>
        {label}
      </Button>
      <p className={`ka-status${bad ? " ka-status-bad" : ""}`} role="status">
        {status}
      </p>
    </div>
  );
}

function CheckTab({ api, source }: { api: StudioApi; source: string }) {
  const job = kerningState(api).check;
  const { result, stale } = useJob(api, job, source);
  const [, rerender] = useState(0);
  const live = result ? result.findings.filter((f) => !job.done.has(findingId(f))) : [];

  const remove = (findings: readonly AuditFinding[]) => {
    const targets = findings.filter((f) => REMOVABLE.has(f.kind));
    if (targets.length === 0) return;
    api.transact({ key: "edit.removeKerning", vars: { count: targets.length } }, (tx) => {
      for (const f of targets) tx.delete(api.keys.kern(source, f.first, f.second));
    });
    for (const f of targets) job.done.add(findingId(f));
    job.revision = api.document.revision();
    rerender((n) => n + 1);
  };

  const open = (f: AuditFinding) => {
    const left = f.left ?? (f.kind === "conflict" ? f.first || f.second : sample(api, source, f.first));
    const right = f.right ?? (f.kind === "conflict" ? f.first || f.second : sample(api, source, f.second));
    if (left && right) void api.commands.execute("textview.pair", { left, right });
  };

  const status = job.running
    ? api.t("kerning.checking")
    : job.failure
      ? api.t("kerning.failed", { message: job.failure })
      : !result
        ? api.t("kerning.intro")
        : stale
          ? api.t("kerning.stale")
          : live.length === 0
            ? api.t("kerning.clean", { count: result.pairs })
            : api.t("kerning.summary", { count: result.pairs });

  return (
    <>
      <Head busy={job.running} fresh={!!result && !stale} label={api.t(result ? "kerning.checkAgain" : "kerning.check")} onRun={() => startAudit(api)} status={status} bad={!!job.failure} />
      {live.length > 0 && (
        <div className="ka-list">
          {AUDIT_KINDS.map((kind) => {
            const items = live.filter((f) => f.kind === kind);
            if (items.length === 0) return null;
            return (
              <section key={kind} className="ka-group" aria-labelledby={`ka-${kind}`}>
                <div className="ka-group-head">
                  <h3 id={`ka-${kind}`} className="ka-group-title">
                    {api.t(KIND_TITLE[kind])}
                    <span className="ka-count">{items.length}</span>
                  </h3>
                  {REMOVABLE.has(kind) && items.length > 1 && <Button onClick={() => remove(items)}>{api.t("kerning.removeAll")}</Button>}
                </div>
                <ul className="ka-items">
                  {items.slice(0, SHOWN).map((f) => (
                    <li key={findingId(f)} className="ka-item">
                      <button type="button" className="ka-open" onClick={() => open(f)}>
                        <span className="ka-pair">
                          <span className="ka-name">{f.kind === "conflict" ? f.first || f.second : groupLabel(f.first)}</span>
                          {f.kind !== "conflict" && <span className="ka-name">{groupLabel(f.second)}</span>}
                          {f.kind !== "conflict" && <span className="ka-value">{f.value}</span>}
                        </span>
                        <span className="ka-detail">
                          <Detail t={api.t} f={f} />
                        </span>
                      </button>
                      {REMOVABLE.has(kind) && (
                        <Button className="ka-action" onClick={() => remove([f])}>
                          {api.t("kerning.remove")}
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
                {items.length > SHOWN && <p className="ka-more">{api.t("kerning.more", { count: items.length - SHOWN })}</p>}
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}

function suggestStatus(api: StudioApi, job: JobState<SuggestResult>, result: SuggestResult | null, stale: boolean, left: number, upm: number): string {
  if (job.running) return api.t("kerning.learning");
  if (job.failure) return api.t("kerning.failed", { message: job.failure });
  if (!result) return api.t("kerning.suggestIntro");
  if (stale) return api.t("kerning.stale");
  if (result.status === "tooFew") return api.t("kerning.tooFew", { count: result.pairs, needed: result.needed });
  const learned = api.t("kerning.learned", { count: result.pairs, floor: suggestFloor(upm), error: result.typicalError });
  return left === 0 ? `${learned} ${api.t("kerning.noSuggestions")}` : learned;
}

function SuggestTab({ api, source }: { api: StudioApi; source: string }) {
  const job = kerningState(api).suggest;
  const { result, stale } = useJob(api, job, source);
  const [, rerender] = useState(0);
  const live = result?.status === "ok" ? result.suggestions.filter((s) => !job.done.has(suggestionId(s))) : [];

  const add = (items: readonly Suggestion[]) => {
    if (items.length === 0) return;
    api.transact({ key: "edit.addKerning", vars: { count: items.length } }, (tx) => {
      for (const s of items) tx.set(api.keys.kern(source, s.first, s.second), { kind: "kern", first: s.first, second: s.second, value: s.value });
    });
    for (const s of items) job.done.add(suggestionId(s));
    job.revision = api.document.revision();
    rerender((n) => n + 1);
  };

  return (
    <>
      <Head
        busy={job.running}
        fresh={!!result && !stale}
        label={api.t(result ? "kerning.suggestAgain" : "kerning.suggest")}
        onRun={() => startSuggest(api)}
        status={suggestStatus(api, job, result, stale, live.length, unitsPerEm(api, source))}
        bad={!!job.failure}
      />
      {live.length > 0 && (
        <div className="ka-list">
          <section className="ka-group" aria-labelledby="ka-suggested">
            <div className="ka-group-head">
              <h3 id="ka-suggested" className="ka-group-title">
                {api.t("kerning.suggested")}
                <span className="ka-count">{live.length}</span>
              </h3>
              {live.length > 1 && <Button onClick={() => add(live)}>{api.t("kerning.addAll")}</Button>}
            </div>
            <ul className="ka-items">
              {live.slice(0, SHOWN).map((s) => (
                <li key={suggestionId(s)} className="ka-item">
                  <button type="button" className="ka-open" onClick={() => void api.commands.execute("textview.pair", { left: s.left, right: s.right })}>
                    <span className="ka-pair">
                      <span className="ka-name">{groupLabel(s.first)}</span>
                      <span className="ka-name">{groupLabel(s.second)}</span>
                      <span className="ka-value">{s.value}</span>
                    </span>
                    <span className="ka-detail">{api.t("kerning.suggestedFor", { left: s.left, right: s.right })}</span>
                  </button>
                  <Button className="ka-action" onClick={() => add([s])}>
                    {api.t("kerning.add")}
                  </Button>
                </li>
              ))}
            </ul>
            {live.length > SHOWN && <p className="ka-more">{api.t("kerning.more", { count: live.length - SHOWN })}</p>}
          </section>
        </div>
      )}
    </>
  );
}

const TABS: readonly [KerningTab, Key][] = [
  ["check", "kerning.tabCheck"],
  ["suggest", "kerning.tabSuggest"],
];

export function KerningPanel({ api }: SlotProps) {
  const state = kerningState(api);
  useSyncExternalStore(state.signal.subscribe, state.signal.version);
  useObservable(api.master);
  const source = currentSource(api);

  useEffect(() => {
    let changed = false;
    for (const job of [state.check, state.suggest]) {
      if (job.result && job.source !== source) {
        job.result = null;
        job.failure = null;
        changed = true;
      }
    }
    if (changed) state.signal.notify();
  }, [source]);

  if (!source) return null;

  return (
    <div className="ka">
      <div className="ka-tabs" role="group" aria-label={api.t("kerning.panel")}>
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            className="ka-tab"
            aria-pressed={state.tab === id}
            onClick={() => {
              state.tab = id;
              state.signal.notify();
            }}
          >
            {api.t(label)}
          </button>
        ))}
      </div>
      {state.tab === "check" ? <CheckTab api={api} source={source} /> : <SuggestTab api={api} source={source} />}
    </div>
  );
}
