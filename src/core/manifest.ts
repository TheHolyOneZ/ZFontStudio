import type { ComponentType } from "react";
import type { GlyphRef, StudioApi } from "./api.ts";
import type { GlyphRecord } from "./document/model.ts";
import type { TKey } from "../lib/i18n.ts";
import type { Platform } from "./platform.ts";

export type Mode = "designer" | "beginner";
export const MODES: readonly Mode[] = ["designer", "beginner"];

export type PanelSlot = "left" | "right" | "bottom";

export interface ContributionBase {
  readonly id: string;
  readonly order?: number;
  readonly modes?: readonly Mode[];
}

export interface SlotProps {
  readonly api: StudioApi;
}

export interface ViewContribution extends ContributionBase {
  readonly title: TKey;
  readonly component: ComponentType<SlotProps>;
  readonly when?: (api: StudioApi) => boolean;
  readonly undoScope?: "glyph" | "font";
  readonly sharedPanels?: boolean;
}

export interface PanelContribution extends ContributionBase {
  readonly title: TKey;
  readonly slot: PanelSlot;
  readonly component: ComponentType<SlotProps>;
  readonly defaultSize?: number;
  readonly fill?: boolean;
  readonly views?: readonly string[];
  readonly when?: (api: StudioApi) => boolean;
}

export interface CanvasPointer {
  readonly x: number;
  readonly y: number;
  readonly shift: boolean;
  readonly alt: boolean;
}

export interface CanvasToolContext {
  readonly api: StudioApi;
  readonly glyph: GlyphRecord;
  readonly key: string;
  readonly scale: number;
  begin(label: { readonly key: string; readonly vars?: Readonly<Record<string, string | number>> }): void;
  update(record: GlyphRecord): void;
  commit(): void;
  cancel(): void;
  redraw(): void;
  snap(x: number, y: number): [number, number];
}

export interface CanvasView {
  readonly scale: number;
  readonly width: number;
  readonly height: number;
  readonly accent: string;
  readonly ink: string;
  readonly font: string;
  readonly glyph: GlyphRecord;
  toScreen(x: number, y: number): [number, number];
}

export interface CanvasToolHandlers {
  readonly down: (ctx: CanvasToolContext, p: CanvasPointer) => void;
  readonly move: (ctx: CanvasToolContext, p: CanvasPointer) => void;
  readonly up: (ctx: CanvasToolContext, p: CanvasPointer) => void;
  readonly draw?: (g: CanvasRenderingContext2D, view: CanvasView) => void;
  readonly reset?: () => void;
}

export interface ToolContribution extends ContributionBase {
  readonly title: TKey;
  readonly icon: ComponentType<{ size?: number }>;
  readonly shortcut?: string;
  readonly canvas?: CanvasToolHandlers;
  readonly help?: { readonly title: TKey; readonly lead: TKey; readonly tips: readonly TKey[] };
}

export interface CommandContribution extends ContributionBase {
  readonly title: TKey;
  readonly run: (api: StudioApi, args?: unknown) => void | Promise<void>;
  readonly enabled?: (api: StudioApi) => boolean;
  readonly palette?: boolean;
}

export interface ShortcutContribution extends ContributionBase {
  readonly command: string;
  readonly keys: string;
  readonly platforms?: readonly Platform[];
}

export type SettingType = "boolean" | "number" | "string" | "enum";

export interface SettingContribution extends ContributionBase {
  readonly title: TKey;
  readonly internal?: boolean;
  readonly session?: boolean;
  readonly type: SettingType;
  readonly default: boolean | number | string;
  readonly options?: readonly string[];
  readonly min?: number;
  readonly max?: number;
}

export interface StatusContribution extends ContributionBase {
  readonly align: "start" | "center" | "end";
  readonly component: ComponentType<SlotProps>;
}

export interface NoticeContribution extends ContributionBase {
  readonly component: ComponentType<SlotProps>;
}

export interface OverlayContribution extends ContributionBase {
  readonly component: ComponentType<SlotProps>;
}

export interface TitlebarContribution extends ContributionBase {
  readonly component: ComponentType<SlotProps>;
}

export interface TabbarContribution extends ContributionBase {
  readonly component: ComponentType<SlotProps>;
}

export interface CanvasFrame {
  readonly glyph: GlyphRef;
  readonly record: GlyphRecord;
  readonly scale: number;
  readonly ox: number;
  readonly oy: number;
  readonly width: number;
  readonly height: number;
  readonly accent: string;
  readonly ink: string;
}

export interface CanvasBounds {
  readonly xMin: number;
  readonly yMin: number;
  readonly xMax: number;
  readonly yMax: number;
}

export interface CanvasLayerContribution extends ContributionBase {
  readonly draw: (ctx: CanvasRenderingContext2D, api: StudioApi, frame: CanvasFrame) => void;
  readonly bounds?: (api: StudioApi) => CanvasBounds | null;
  readonly subscribe?: (api: StudioApi, listener: () => void) => () => void;
}

export interface FeatureWriterContribution extends ContributionBase {
  readonly write: (api: StudioApi, source: string, code: string, defined: ReadonlySet<string>) => string;
}

export interface Contributions {
  readonly views?: readonly ViewContribution[];
  readonly panels?: readonly PanelContribution[];
  readonly tools?: readonly ToolContribution[];
  readonly commands?: readonly CommandContribution[];
  readonly shortcuts?: readonly ShortcutContribution[];
  readonly settings?: readonly SettingContribution[];
  readonly status?: readonly StatusContribution[];
  readonly notices?: readonly NoticeContribution[];
  readonly overlays?: readonly OverlayContribution[];
  readonly titlebar?: readonly TitlebarContribution[];
  readonly tabbar?: readonly TabbarContribution[];
  readonly featureWriters?: readonly FeatureWriterContribution[];
  readonly canvasLayers?: readonly CanvasLayerContribution[];
}

export type ContributionKind = keyof Contributions;

export type ContributionOf<K extends ContributionKind> = NonNullable<Contributions[K]>[number];

export interface ModuleManifest {
  readonly id: string;
  readonly name: TKey;
  readonly modes: readonly Mode[];
  readonly contributes?: Contributions;
  readonly activate?: (api: StudioApi) => void;
}

export const CONTRIBUTION_KINDS: readonly ContributionKind[] = ["views", "panels", "tools", "commands", "shortcuts", "settings", "status", "notices", "overlays", "titlebar", "tabbar", "featureWriters", "canvasLayers"];
