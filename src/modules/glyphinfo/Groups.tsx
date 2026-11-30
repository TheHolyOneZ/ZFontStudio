import { useId, useState } from "react";
import { groupNames, groupOf, setGroup, validGroupName, type KernSide, type ProjectRecord, type StudioApi } from "../../core/api.ts";
import { useRevision } from "../../ui/hooks.ts";
import { Suggest } from "../../ui/Suggest.tsx";

function GroupField({ api, source, names, side }: { api: StudioApi; source: string; names: readonly string[]; side: KernSide }) {
  const id = useId();
  const owners = new Set(names.map((n) => groupOf(api.document, source, n, side)));
  const value = owners.size === 1 ? ([...owners][0] ?? "") : "";
  const mixed = owners.size > 1;
  const [draft, setDraft] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const commit = (text: string) => {
    if (draft === null && text === value) return;
    const next = text.trim();
    if (next !== "" && !validGroupName(next)) {
      setBad(true);
      return;
    }
    setBad(false);
    setDraft(null);
    if (!mixed && next === value) return;
    const sources = api.document.get<ProjectRecord>(api.keys.project())?.sources ?? [source];
    api.transact({ key: "edit.kernGroup", vars: { name: next || "–" } }, (tx) => {
      for (const s of sources) {
        const layer = api.glyphs.defaultLayer(s);
        const present = names.filter((n) => layer && api.document.has(api.keys.glyph(s, layer, n)));
        setGroup(api.document, tx, s, present, side, next || null);
      }
    });
  };
  return (
    <div className="zs-field">
      <label className="zs-field-label" htmlFor={id}>
        {api.t(side === "first" ? "groups.first" : "groups.second")}
      </label>
      <Suggest
        id={id}
        className="zs-field-input"
        invalid={bad}
        placeholder={mixed ? api.t("groups.mixed") : api.t("groups.none")}
        value={draft ?? value}
        suggestions={groupNames(api.document, source, side)}
        onChange={setDraft}
        onCommit={commit}
        onCancel={() => {
          setDraft(null);
          setBad(false);
        }}
      />
      {bad && <p className="zs-field-error">{api.t("groups.invalid")}</p>}
    </div>
  );
}

export function KernGroups({ api, source, names }: { api: StudioApi; source: string; names: readonly string[] }) {
  useRevision(api);
  if (api.mode() === "beginner") return null;
  return (
    <div className="gi-groups">
      <GroupField key={`f/${names.join(" ")}`} api={api} source={source} names={names} side="second" />
      <GroupField key={`s/${names.join(" ")}`} api={api} source={source} names={names} side="first" />
    </div>
  );
}
