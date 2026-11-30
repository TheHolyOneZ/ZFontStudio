import { useSyncExternalStore } from "react";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import { FIELD_OPS, RULE_FIELDS, type RuleField, type RuleOp, type SmartFilter, type SmartRule, type SlotProps, type StudioApi, type TKey } from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { Dialog } from "../../ui/Dialog.tsx";
import { markColorId } from "../../ui/markColors.ts";
import { CATEGORY_FILTERS, colorsIn, passes, type Filter, type FilterContext } from "./filters.ts";
import { currentMaster, stateFor } from "./session.ts";
import { saveSmartFilters, smartFilters } from "./smart.ts";
import { Select } from "../../ui/Select.tsx";

const NEEDS_VALUE: ReadonlySet<RuleField> = new Set(["name", "category", "codepoint", "width", "mark"]);

function defaultRule(field: RuleField): SmartRule {
  const op = FIELD_OPS[field][0];
  const value = field === "category" ? "upper" : field === "codepoint" ? "0041-005A" : "";
  return { field, op, value };
}

export function editSmartFilter(api: StudioApi, filter: SmartFilter | null, seed?: SmartRule) {
  const s = stateFor(api);
  s.editing = filter ? { original: filter.name, draft: filter } : { original: null, draft: { name: "", match: "all", rules: [seed ?? defaultRule("name")] } };
  s.notify();
}

function RuleRow({ api, rule, colors, onChange, onRemove }: { api: StudioApi; rule: SmartRule; colors: readonly string[]; onChange: (r: SmartRule) => void; onRemove: () => void }) {
  return (
    <li className="sf-rule">
      <Select className="zs-field-input sf-select" aria-label={api.t("smart.field")} value={rule.field} options={RULE_FIELDS.map((f) => ({ value: f, label: api.t(`smart.field.${f}` as TKey) }))} onChange={(v) => onChange(defaultRule(v as RuleField))} />
      <Select className="zs-field-input sf-select" aria-label={api.t("smart.op")} value={rule.op} options={FIELD_OPS[rule.field].map((o) => ({ value: o, label: api.t(`smart.op.${o}` as TKey) }))} onChange={(v) => onChange({ ...rule, op: v as RuleOp })} />
      {NEEDS_VALUE.has(rule.field) &&
        (rule.field === "category" ? (
          <Select className="zs-field-input sf-select" aria-label={api.t("smart.value")} value={rule.value} options={CATEGORY_FILTERS.map((c) => ({ value: c, label: api.t(`filter.${c}`) }))} onChange={(v) => onChange({ ...rule, value: v })} />
        ) : rule.field === "mark" ? (
          <Select
            className="zs-field-input sf-select"
            aria-label={api.t("smart.value")}
            value={rule.value}
            options={[
              { value: "", label: api.t("smart.pickColor") },
              ...colors.map((c) => {
                const named = markColorId(c);
                return { value: c, label: named ? api.t(`color.${named}`) : c };
              }),
            ]}
            onChange={(v) => onChange({ ...rule, value: v })}
          />
        ) : (
          <input
            className="zs-field-input sf-value"
            aria-label={api.t("smart.value")}
            inputMode={rule.field === "width" ? "decimal" : undefined}
            placeholder={rule.field === "codepoint" ? "0041-005A" : rule.field === "name" ? ".sc" : ""}
            value={rule.value}
            onChange={(e) => onChange({ ...rule, value: e.target.value })}
          />
        ))}
      <button type="button" className="sf-remove" aria-label={api.t("smart.removeRule")} title={api.t("smart.removeRule")} onClick={onRemove}>
        <X size={13} />
      </button>
    </li>
  );
}

export function SmartFilterDialog({ api }: SlotProps) {
  const s = stateFor(api);
  useSyncExternalStore(s.subscribe, s.version);
  const editing = s.editing;
  if (!editing) return null;
  const draft = editing.draft;
  const set = (next: SmartFilter) => {
    s.editing = { ...editing, draft: next };
    s.notify();
  };
  const close = () => {
    s.editing = null;
    s.notify();
  };
  const master = currentMaster(api);
  const rows = master ? api.glyphs.ordered(master.source, master.layer) : [];
  const lookup = master ? api.glyphs.lookup(master.source, master.layer) : () => undefined;
  const unicodes = new Map(rows.map((r) => [r.name, r.unicode] as const));
  const ctx: FilterContext = { glyph: lookup, unicodeOf: (n) => unicodes.get(n) ?? null, unsaved: () => false, interpolates: () => true, smart: () => draft };
  const count = rows.filter((r) => passes("smart:draft" as Filter, r, ctx)).length;
  const colors = colorsIn(rows, lookup);
  const existing = smartFilters(api);
  const name = draft.name.trim();
  const clash = existing.some((f) => f.name === name && f.name !== editing.original);
  const save = () => {
    if (!name || clash) return;
    const filter = { ...draft, name };
    const at = existing.findIndex((f) => f.name === editing.original);
    const next = at >= 0 ? existing.map((f, i) => (i === at ? filter : f)) : [...existing, filter];
    saveSmartFilters(api, next, at >= 0 ? "edit.changeSmartFilter" : "edit.addSmartFilter", name);
    s.editing = null;
    s.filter = `smart:${name}`;
    s.notify();
  };
  return (
    <Dialog
      className="sf"
      title={editing.original ? api.t("smart.editTitle") : api.t("smart.newTitle")}
      onClose={close}
      onSubmit={save}
      footer={
        <>
          <Button type="button" onClick={close}>
            {api.t("fonts.cancel")}
          </Button>
          <Button type="submit" tone="primary" disabled={!name || clash}>
            {api.t("smart.save")}
          </Button>
        </>
      }
    >
        <label className="zs-dialog-field">
          <span>{api.t("smart.name")}</span>
          <input data-autofocus="" className="zs-field-input" value={draft.name} placeholder={api.t("smart.nameHint")} aria-invalid={clash || undefined} onChange={(e) => set({ ...draft, name: e.target.value })} />
          {clash && <span className="sf-error">{api.t("smart.nameTaken")}</span>}
        </label>
        <div className="sf-match">
          <span>{api.t("smart.showGlyphs")}</span>
          <Select
            className="zs-field-input sf-select"
            aria-label={api.t("smart.showGlyphs")}
            value={draft.match}
            options={[
              { value: "all", label: api.t("smart.matchAll") },
              { value: "any", label: api.t("smart.matchAny") },
            ]}
            onChange={(v) => set({ ...draft, match: v === "any" ? "any" : "all" })}
          />
        </div>
        <ul className="sf-rules">
          {draft.rules.map((r, i) => (
            <RuleRow
              key={i}
              api={api}
              rule={r}
              colors={colors}
              onChange={(next) => set({ ...draft, rules: draft.rules.map((x, j) => (j === i ? next : x)) })}
              onRemove={() => set({ ...draft, rules: draft.rules.filter((_, j) => j !== i) })}
            />
          ))}
        </ul>
        <div className="sf-foot">
          <Button type="button" onClick={() => set({ ...draft, rules: [...draft.rules, defaultRule("name")] })}>
            <Plus size={13} /> {api.t("smart.addRule")}
          </Button>
          <span className="sf-count" aria-live="polite">
            {api.t("smart.matches", { count })}
          </span>
        </div>
    </Dialog>
  );
}

export function SmartFilterActions({ api, filter }: { api: StudioApi; filter: SmartFilter }) {
  const s = stateFor(api);
  return (
    <span className="sf-row-actions">
      <button type="button" className="sf-icon" aria-label={api.t("smart.edit", { name: filter.name })} title={api.t("smart.edit", { name: filter.name })} onClick={() => editSmartFilter(api, filter)}>
        <Pencil size={12} />
      </button>
      <button
        type="button"
        className="sf-icon"
        aria-label={api.t("smart.delete", { name: filter.name })}
        title={api.t("smart.delete", { name: filter.name })}
        onClick={() => {
          saveSmartFilters(api, smartFilters(api).filter((f) => f.name !== filter.name), "edit.deleteSmartFilter", filter.name);
          if (s.filter === `smart:${filter.name}`) {
            s.filter = "all";
            s.notify();
          }
        }}
      >
        <Trash2 size={12} />
      </button>
    </span>
  );
}
