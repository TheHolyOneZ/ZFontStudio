import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import { gsap } from "gsap";
import { Info, Keyboard, Palette, PenTool, Settings2, SlidersHorizontal, type LucideProps } from "lucide-react";
import { appearanceFrom, LOCALES, presetById, type ModuleManifest, type SettingContribution, type SlotProps, type StudioApi, type TKey } from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { Dialog } from "../../ui/Dialog.tsx";
import { useSetting } from "../../ui/hooks.ts";
import { reducedMotion, useIndicator } from "../../ui/motion.ts";
import { ModeSketch } from "../../ui/ModeSketch.tsx";
import { AboutSettings } from "./About.tsx";
import { AppPreview } from "./Preview.tsx";
import { LookSettings } from "./Look.tsx";
import { ShortcutSettings } from "./Shortcuts.tsx";
import { openSettings, settingsState } from "./state.ts";
import { Select } from "../../ui/Select.tsx";

function Row({ label, note, children }: { label: string; note?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="st-row">
      <div className="st-label">
        <label htmlFor={id}>{label}</label>
        {note && <span className="st-note">{note}</span>}
      </div>
      <div className="st-control">{children(id)}</div>
    </div>
  );
}

function NumberInput({ id, value, min, max, onCommit }: { id: string; value: number; min?: number; max?: number; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const n = Number(draft.trim().replace(",", "."));
    if (draft.trim() === "" || !Number.isFinite(n)) return setDraft(String(value));
    const clamped = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));
    onCommit(clamped);
    setDraft(String(clamped));
  };
  return <input id={id} className="zs-field-input zs-field-number st-number" inputMode="decimal" value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} />;
}

function Toggle({ id, checked, onChange }: { id: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <input id={id} type="checkbox" role="switch" className="st-switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />;
}

function ModuleSetting({ api, setting }: { api: StudioApi; setting: SettingContribution }) {
  const value = useSetting<boolean | number | string>(api, setting.id);
  const set = (v: unknown) => void api.settings.set(setting.id, v);
  return (
    <Row label={api.t(setting.title)}>
      {(id) =>
        setting.type === "boolean" ? (
          <Toggle id={id} checked={value === true} onChange={set} />
        ) : setting.type === "number" ? (
          <NumberInput id={id} value={Number(value)} min={setting.min} max={setting.max} onCommit={set} />
        ) : setting.type === "enum" ? (
          <Select id={id} className="zs-field-input st-select" value={String(value)} options={(setting.options ?? []).map((o) => ({ value: o, label: o }))} onChange={(v) => set(v)} />
        ) : (
          <input id={id} className="zs-field-input st-text" value={String(value)} onChange={(e) => set(e.target.value)} />
        )
      }
    </Row>
  );
}

function FontChoice({ api, id }: { api: StudioApi; id: string }) {
  const font = useSetting<string>(api, "core.uiFont");
  const choice = font === "" ? "inter" : font === "system" ? "system" : "custom";
  const [custom, setCustom] = useState(choice === "custom" ? font : "");
  return (
    <div className="st-font">
      <Select
        id={id}
        className="zs-field-input st-select"
        value={choice}
        options={[
          { value: "inter", label: "Inter" },
          { value: "system", label: api.t("settings.fontSystem") },
          { value: "custom", label: api.t("settings.fontCustom") },
        ]}
        onChange={(v) => {
          if (v === "inter") api.settings.set("core.uiFont", "");
          else if (v === "system") api.settings.set("core.uiFont", "system");
          else if (custom.trim()) api.settings.set("core.uiFont", custom.trim());
          else api.settings.set("core.uiFont", "Inter Variable");
        }}
      />
      {choice === "custom" && (
        <input
          className="zs-field-input st-text"
          aria-label={api.t("settings.fontName")}
          placeholder={api.t("settings.fontName")}
          value={custom || font}
          onChange={(e) => setCustom(e.target.value)}
          onBlur={() => custom.trim() && api.settings.set("core.uiFont", custom.trim())}
          onKeyDown={(e) => e.key === "Enter" && custom.trim() && api.settings.set("core.uiFont", custom.trim())}
        />
      )}
    </div>
  );
}

function Choices<T extends string | number>({ label, value, options, onChange, wide }: { label: string; value: T; options: readonly { value: T; label: string; art: ReactNode }[]; onChange: (v: T) => void; wide?: boolean }) {
  return (
    <div className="st-block">
      <span className="st-block-label" id={`st-${label}`}>
        {label}
      </span>
      <div className={`st-choices${wide ? " st-choices-wide" : ""}`} role="radiogroup" aria-labelledby={`st-${label}`}>
        {options.map((o) => (
          <button key={String(o.value)} type="button" role="radio" aria-checked={o.value === value} className="st-choice" onClick={() => onChange(o.value)}>
            <span className="st-choice-art">{o.art}</span>
            <span className="st-choice-label">{o.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function General({ api }: { api: StudioApi }) {
  const mode = useSetting<string>(api, "core.mode");
  const theme = useSetting<string>(api, "core.theme");
  const radius = useSetting<number>(api, "core.radius");
  const locale = useSetting<string>(api, "core.locale");
  const look = appearanceFrom(useSetting<string>(api, "core.appearance"));
  const dark = presetById(look.darkPreset, "dark");
  const light = presetById(look.lightPreset, "light");
  return (
    <section className="st-group st-general" aria-label={api.t("settings.general")}>
      <Choices
        label={api.t("settings.mode")}
        value={mode}
        wide
        options={[
          { value: "beginner", label: api.t("mode.beginner"), art: <ModeSketch kind="beginner" /> },
          { value: "designer", label: api.t("mode.designer"), art: <ModeSketch kind="designer" /> },
        ]}
        onChange={(v) => api.setMode(v as "designer" | "beginner")}
      />
      <p className="st-block-note">{api.t("settings.modeNote")}</p>
      <Choices
        label={api.t("settings.theme")}
        value={theme}
        options={[
          { value: "dark", label: api.t("settings.themeDark"), art: <AppPreview preset={dark} custom={look.custom[dark.id]} /> },
          { value: "light", label: api.t("settings.themeLight"), art: <AppPreview preset={light} custom={look.custom[light.id]} /> },
          { value: "system", label: api.t("settings.themeSystem"), art: <AppPreview preset={dark} custom={look.custom[dark.id]} split={{ preset: light, custom: look.custom[light.id] }} /> },
        ]}
        onChange={(v) => api.settings.set("core.theme", v)}
      />
      <Choices
        label={api.t("settings.corners")}
        value={radius}
        options={[
          { value: 0, label: api.t("settings.cornersSquare"), art: <span className="st-corner" style={{ borderRadius: 0 }} /> },
          { value: 1, label: api.t("settings.cornersDefault"), art: <span className="st-corner" style={{ borderRadius: 7 }} /> },
          { value: 2, label: api.t("settings.cornersRound"), art: <span className="st-corner" style={{ borderRadius: 14 }} /> },
        ]}
        onChange={(v) => api.settings.set("core.radius", v)}
      />
      <div className="st-rows">
        <Row label={api.t("settings.language")}>
          {(id) => (
            <Select
              id={id}
              className="zs-field-input st-select"
              value={locale}
              options={[{ value: "system", label: api.t("settings.languageSystem") }, ...LOCALES.map((l) => ({ value: l.code, label: l.name }))]}
              onChange={(v) => api.settings.set("core.locale", v)}
            />
          )}
        </Row>
        <Row label={api.t("settings.font")} note={api.t("settings.fontNote")}>
          {(id) => <FontChoice api={api} id={id} />}
        </Row>
      </div>
    </section>
  );
}

type Tab = "general" | "look" | "editor" | "keys" | "about";

const TABS: readonly (readonly [Tab, TKey, TKey, ComponentType<LucideProps>])[] = [
  ["general", "settings.general", "settings.generalNote", SlidersHorizontal],
  ["look", "settings.look", "settings.lookNote", Palette],
  ["editor", "settings.editor", "settings.editorNote", PenTool],
  ["keys", "settings.keyboard", "settings.keyboardNote", Keyboard],
  ["about", "settings.about", "settings.aboutNote", Info],
];

function Pane({ tab, children }: { tab: Tab; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!ref.current || reducedMotion()) return;
    const tween = gsap.fromTo(ref.current, { autoAlpha: 0, y: 10 }, { autoAlpha: 1, y: 0, duration: 0.32, ease: "power3.out", clearProps: "opacity,visibility,transform" });
    return () => {
      tween.kill();
    };
  }, [tab]);
  return (
    <div ref={ref} className="st-pane-inner">
      {children}
    </div>
  );
}

export function SettingsDialog({ api }: SlotProps) {
  const [tab, setTab] = useState<Tab>("general");
  const state = settingsState(api);
  useSyncExternalStore(state.signal.subscribe, state.signal.version);
  useSyncExternalStore(api.settings.subscribe, api.settings.version);
  useEffect(() => {
    const wanted = TABS.find(([id]) => id === state.tab)?.[0];
    state.tab = null;
    if (wanted) setTab(wanted);
  });
  if (!state.open) return null;
  const groups = new Map<ModuleManifest, SettingContribution[]>();
  for (const { module, setting } of api.settingsList()) {
    const list = groups.get(module) ?? [];
    list.push(setting);
    groups.set(module, list);
  }
  const close = () => openSettings(api, false);
  const current = TABS.find(([id]) => id === tab)!;
  return (
    <Dialog className="st st-sheet" title={api.t("settings.title")} onClose={close} closeLabel={api.t("settings.close")} footer={<Button type="button" onClick={close}>{api.t("settings.done")}</Button>}>
      <SettingsNav api={api} tab={tab} onTab={setTab} />
      <div className="st-pane" role="tabpanel" aria-labelledby={`st-tab-${tab}`}>
        <Pane tab={tab}>
          <header className="st-pane-head">
            <h3 className="st-pane-title">{api.t(current[1])}</h3>
            <p className="st-pane-note">{api.t(current[2])}</p>
          </header>
          {tab === "general" && <General api={api} />}
          {tab === "look" && <LookSettings api={api} />}
          {tab === "keys" && <ShortcutSettings api={api} />}
          {tab === "about" && <AboutSettings api={api} />}
          {tab === "editor" &&
            [...groups].map(([module, list]) => (
              <section key={module.id} className="st-group st-card" aria-label={api.t(module.name)}>
                <h4 className="st-group-title">{api.t(module.name)}</h4>
                {list.map((s) => (
                  <ModuleSetting key={s.id} api={api} setting={s} />
                ))}
              </section>
            ))}
        </Pane>
      </div>
    </Dialog>
  );
}

function SettingsNav({ api, tab, onTab }: { api: StudioApi; tab: Tab; onTab: (t: Tab) => void }) {
  const nav = useRef<HTMLDivElement>(null);
  useIndicator(nav, '.st-tab[aria-selected="true"]', tab);
  return (
    <div ref={nav} className="st-tabs" role="tablist" aria-orientation="vertical" aria-label={api.t("settings.title")}>
      <span className="zs-indicator st-tab-indicator" aria-hidden="true" />
      {TABS.map(([id, label, , Icon]) => (
        <button key={id} id={`st-tab-${id}`} type="button" role="tab" aria-selected={tab === id} className="st-tab" data-autofocus={tab === id ? "" : undefined} onClick={() => onTab(id)}>
          <Icon size={15} strokeWidth={1.5} aria-hidden="true" />
          {api.t(label)}
        </button>
      ))}
    </div>
  );
}

export function SettingsButton({ api }: SlotProps) {
  const title = api.t("settings.title");
  return (
    <button type="button" className="st-open" aria-label={title} title={title} onClick={() => openSettings(api)}>
      <Settings2 size={14} strokeWidth={1.6} />
    </button>
  );
}
