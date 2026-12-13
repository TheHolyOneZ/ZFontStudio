import { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import { appearanceFrom, deriveTokens, presetById, PRESETS, TOKEN_GROUPS, type Appearance, type PresetCustom, type StudioApi, type ThemeBase, type TKey, type TokenKey } from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { useSetting } from "../../ui/hooks.ts";
import { AppPreview } from "./Preview.tsx";

function systemBase(): ThemeBase {
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

function HexField({ label, value, onCommit }: { label: string; value: string; onCommit: (hex: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const hex = /^#?([0-9a-f]{6})$/i.exec(draft.trim());
    if (hex) onCommit(`#${hex[1].toLowerCase()}`);
    else setDraft(value);
  };
  return (
    <span className="lk-hex">
      <input type="color" aria-label={label} value={value} onChange={(e) => onCommit(e.target.value)} />
      <input className="zs-field-input lk-code" aria-label={label} spellCheck={false} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), commit())} />
    </span>
  );
}

export function LookSettings({ api }: { api: StudioApi }) {
  const text = useSetting<string>(api, "core.appearance");
  const pref = useSetting<string>(api, "core.theme");
  const [open, setOpen] = useState(false);
  const app = appearanceFrom(text);
  const base: ThemeBase = pref === "system" ? systemBase() : (pref as ThemeBase);
  const preset = presetById(base === "dark" ? app.darkPreset : app.lightPreset, base);
  const custom = app.custom[preset.id];
  const tokens = deriveTokens(preset, custom);
  const save = (next: Appearance) => api.settings.set("core.appearance", JSON.stringify({ darkPreset: next.darkPreset, lightPreset: next.lightPreset, custom: next.custom }));
  const setCustom = (value: PresetCustom | null) => {
    const all = { ...app.custom };
    if (value && (value.accent || Object.keys(value.tokens ?? {}).length > 0)) all[preset.id] = value;
    else delete all[preset.id];
    save({ ...app, custom: all });
  };
  const pick = (id: string) => save(base === "dark" ? { ...app, darkPreset: id } : { ...app, lightPreset: id });
  const setToken = (key: TokenKey, hex: string | null) => {
    const list = { ...custom?.tokens };
    if (hex) list[key] = hex;
    else delete list[key];
    setCustom({ ...custom, tokens: list });
  };
  return (
    <>
      <section className="st-group" aria-labelledby="lk-presets">
        <h3 id="lk-presets" className="st-group-title">
          {api.t(base === "dark" ? "look.darkPreset" : "look.lightPreset")}
        </h3>
        <div className="lk-presets" role="radiogroup" aria-labelledby="lk-presets">
          {PRESETS.filter((p) => p.base === base).map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={p.id === preset.id} className="st-choice" onClick={() => pick(p.id)}>
              <span className="st-choice-art">
                <AppPreview preset={p} custom={app.custom[p.id]} />
              </span>
              <span className="st-choice-label">{p.name}</span>
            </button>
          ))}
        </div>
      </section>
      <section className="st-group" aria-labelledby="lk-accent">
        <h3 id="lk-accent" className="st-group-title">
          {api.t("look.accent")}
        </h3>
        <div className="lk-accents">
          {preset.swatches.map((hex) => (
            <button key={hex} type="button" className="lk-dot" aria-pressed={tokens.accent.toLowerCase() === hex.toLowerCase()} aria-label={hex} title={hex} style={{ background: hex }} onClick={() => setCustom({ ...custom, accent: hex === preset.seed.accent ? undefined : hex })} />
          ))}
          <HexField label={api.t("look.accent")} value={tokens.accent} onCommit={(hex) => setCustom({ ...custom, accent: hex === preset.seed.accent ? undefined : hex })} />
        </div>
      </section>
      <section className="st-group">
        <div className="lk-more">
          <Button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
            {api.t(open ? "look.hideColors" : "look.editColors")}
          </Button>
          <Button type="button" disabled={!custom} onClick={() => setCustom(null)}>
            {api.t("look.reset", { name: preset.name })}
          </Button>
        </div>
        {open &&
          (Object.keys(TOKEN_GROUPS) as (keyof typeof TOKEN_GROUPS)[]).map((group) => (
            <fieldset key={group} className="lk-group">
              <legend>{api.t(`look.group.${group}` as TKey)}</legend>
              {(TOKEN_GROUPS[group] as readonly TokenKey[]).map((key) => {
                const changed = custom?.tokens?.[key] !== undefined;
                const label = api.t(`look.token.${key}` as TKey);
                return (
                  <div key={key} className="lk-token">
                    <span>{label}</span>
                    <HexField label={label} value={tokens[key]} onCommit={(hex) => setToken(key, hex)} />
                    <button type="button" className="kb-icon" disabled={!changed} aria-label={api.t("look.resetOne", { name: label })} title={api.t("look.resetOne", { name: label })} onClick={() => setToken(key, null)}>
                      <RotateCcw size={12} />
                    </button>
                  </div>
                );
              })}
            </fieldset>
          ))}
      </section>
    </>
  );
}
