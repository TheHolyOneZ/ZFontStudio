import type { SettingContribution } from "./manifest.ts";
import { createSignal } from "./events.ts";

export type SettingValue = boolean | number | string;

export interface SettingDefinition {
  readonly id: string;
  readonly type: SettingContribution["type"];
  readonly default: SettingValue;
  readonly options?: readonly string[];
  readonly min?: number;
  readonly max?: number;
  readonly session?: boolean;
}

export const CORE_SETTINGS: readonly SettingDefinition[] = [
  { id: "core.mode", type: "enum", default: "designer", options: ["designer", "beginner"] },
  { id: "core.modeChosen", type: "boolean", default: false },
  { id: "core.theme", type: "enum", default: "dark", options: ["dark", "light", "system"] },
  { id: "core.radius", type: "number", default: 1, min: 0, max: 2 },
  { id: "core.locale", type: "string", default: "system" },
  { id: "core.uiFont", type: "string", default: "" },
  { id: "shell.panel-left", type: "number", default: 248, min: 160, max: 520 },
  { id: "shell.panel-right", type: "number", default: 272, min: 180, max: 560 },
  { id: "shell.panel-bottom", type: "number", default: 160, min: 80, max: 480 },
  { id: "core.shortcuts", type: "string", default: "" },
  { id: "core.appearance", type: "string", default: "" },
  { id: "core.workspaces", type: "string", default: "" },
  { id: "shell.collapsed", type: "string", default: "" },
  { id: "shell.order", type: "string", default: "" },
];

export interface SettingsBackend {
  save(values: Readonly<Record<string, unknown>>): void;
}

export interface Settings {
  get<T extends SettingValue>(id: string): T;
  set(id: string, value: unknown): boolean;
  define(defs: readonly SettingDefinition[]): void;
  hydrate(values: unknown): void;
  snapshot(): Readonly<Record<string, unknown>>;
  subscribe(listener: () => void): () => void;
  version(): number;
}

export function coerce(def: SettingDefinition, value: unknown): SettingValue | undefined {
  switch (def.type) {
    case "boolean":
      return typeof value === "boolean" ? value : undefined;
    case "number": {
      if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
      const lo = def.min ?? -Infinity;
      const hi = def.max ?? Infinity;
      return Math.min(hi, Math.max(lo, value));
    }
    case "string":
      return typeof value === "string" ? value : undefined;
    case "enum":
      return typeof value === "string" && (def.options ?? []).includes(value) ? value : undefined;
  }
}

export function createSettings(backend?: SettingsBackend): Settings {
  const defs = new Map<string, SettingDefinition>();
  const stored: Record<string, unknown> = {};
  const session: Record<string, unknown> = {};
  const signal = createSignal();
  const lasting = () => Object.fromEntries(Object.entries(stored).filter(([k]) => !defs.get(k)?.session));

  const settings: Settings = {
    get<T extends SettingValue>(id: string) {
      const def = defs.get(id);
      if (!def) throw new Error(`Unknown setting "${id}"`);
      const v = coerce(def, def.session ? session[id] : stored[id]);
      return (v ?? def.default) as T;
    },
    set(id, value) {
      const def = defs.get(id);
      if (!def) throw new Error(`Unknown setting "${id}"`);
      const v = coerce(def, value);
      if (v === undefined) return false;
      if (def.session) {
        if (session[id] === v) return true;
        session[id] = v;
        signal.notify();
        return true;
      }
      if (stored[id] === v) return true;
      stored[id] = v;
      backend?.save(lasting());
      signal.notify();
      return true;
    },
    define(list) {
      for (const d of list) {
        const existing = defs.get(d.id);
        if (existing && existing !== d) throw new Error(`Setting "${d.id}" is defined twice`);
        defs.set(d.id, d);
      }
      signal.notify();
    },
    hydrate(values) {
      if (!values || typeof values !== "object") return;
      for (const [k, v] of Object.entries(values as Record<string, unknown>)) stored[k] = v;
      signal.notify();
    },
    snapshot: lasting,
    subscribe: signal.subscribe,
    version: signal.version,
  };
  settings.define(CORE_SETTINGS);
  return settings;
}
