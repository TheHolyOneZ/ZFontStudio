import { useMemo, useState, useSyncExternalStore } from "react";
import { groupLabel, KERN1, KERN2, type GroupRecord, type KerningRecord, type SlotProps } from "../../core/api.ts";
import { useObservable, useRevision } from "../../ui/hooks.ts";
import { setText, textState } from "./TextView.tsx";

type Sort = "name" | "value";

export function PairList({ api }: SlotProps) {
  const state = textState(api);
  useSyncExternalStore(state.signal.subscribe, state.signal.version);
  const revision = useRevision(api);
  useObservable(api.master);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("name");
  const project = api.project.current();
  const chosen = api.master.get();
  const source = project ? (chosen && project.sources.includes(chosen) ? chosen : project.sources[0]) : null;
  const pairs = useMemo(() => {
    if (!source) return [];
    return api.document.list(api.keys.kernOf(source)).flatMap((k) => {
      const r = api.document.get<KerningRecord>(k);
      return r ? [r] : [];
    });
  }, [api, source, revision]);
  if (!source) return null;
  const firstMember = (name: string) => {
    if (!name.startsWith(KERN1) && !name.startsWith(KERN2)) return name;
    return api.document.get<GroupRecord>(api.keys.group(source, name))?.members[0] ?? null;
  };
  const q = query.trim().toLowerCase();
  const shown = pairs
    .filter((p) => !q || groupLabel(p.first).toLowerCase().includes(q) || groupLabel(p.second).toLowerCase().includes(q))
    .sort((a, b) => (sort === "value" ? a.value - b.value : groupLabel(a.first).localeCompare(groupLabel(b.first)) || groupLabel(a.second).localeCompare(groupLabel(b.second))));
  return (
    <div className="tv-pairs">
      <input className="tv-field tv-pairs-search" type="search" value={query} placeholder={api.t("textview.filterPairs")} aria-label={api.t("textview.filterPairs")} onChange={(e) => setQuery(e.target.value)} />
      <div className="tv-pairs-sort" role="group" aria-label={api.t("textview.sort")}>
        {(["name", "value"] as const).map((s) => (
          <button key={s} type="button" className="tv-mode" aria-pressed={sort === s} onClick={() => setSort(s)}>
            {api.t(s === "name" ? "textview.sortName" : "textview.sortValue")}
          </button>
        ))}
        <span className="tv-pairs-count">{api.t("textview.pairCount", { count: shown.length })}</span>
      </div>
      <ul className="tv-pairs-list">
        {shown.slice(0, 500).map((p) => (
          <li key={`${p.first}\u0000${p.second}`}>
            <button
              type="button"
              className="tv-pairs-row"
              onClick={() => {
                const l = firstMember(p.first);
                const r = firstMember(p.second);
                if (l && r) setText(api, `/${l}/${r}`, 0, true);
              }}
            >
              <span className="tv-pairs-name">{groupLabel(p.first)}</span>
              <span className="tv-pairs-name">{groupLabel(p.second)}</span>
              <span className="tv-pairs-value">{p.value}</span>
            </button>
          </li>
        ))}
      </ul>
      {shown.length > 500 && <p className="tv-pairs-more">{api.t("textview.morePairs", { count: shown.length - 500 })}</p>}
    </div>
  );
}
