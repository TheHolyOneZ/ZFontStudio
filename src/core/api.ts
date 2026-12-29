import { createBridge, type BridgeAccess, type BridgeBackend } from "./bridge.ts";
import { createStage, type StageAccess } from "./stage.ts";
import type { TKey } from "../lib/i18n.ts";
import { createEmitter, type Emitter } from "./events.ts";
import type { Platform } from "./platform.ts";
import { auditFont, type AuditReport } from "./audit.ts";
import { colorCss, FOREGROUND, readColorGlyphs, readPalettes, type ColorGlyph, type Rgba } from "./color.ts";
import type { NewFontPlan } from "./charsets.ts";
import { importSvg as importSvgText, roundExpanded, type RawPoint, type StrokedPath, type SvgImport, type SvgTarget } from "./svg.ts";
import type { CanvasLayerContribution, CanvasToolHandlers, Mode, ModuleManifest, PanelContribution, SettingContribution, ToolContribution, ViewContribution } from "./manifest.ts";
import { createRegistry, type Registry } from "./registry.ts";
import { createStore, type DocumentStore, type StoreListener } from "./document/store.ts";
import { createHistory, type EntryView, type Gesture, type History, type Label, type StepResult, type TxWriter } from "./document/history.ts";
import {
  keys,
  FONT_SCOPE,
  type Contour,
  type DesignspaceRecord,
  type DocRecord,
  type FeaturesRecord,
  type GlyphRecord,
  type GroupRecord,
  type InfoRecord,
  type KerningRecord,
  type LayerRecord,
  type LibRecord,
  type ProjectFailure,
  type ProjectRecord,
  type SourceRecord,
} from "./document/model.ts";
import { glyphBounds, MAX_COMPONENT_DEPTH, type Box, type GlyphLookup } from "./outline.ts";
import { kerningTable, type KerningTable } from "./kerning.ts";
import { createInterpolation, type InterpolationAccess } from "./designspace.ts";
import { buildInstances, type InstanceBuild } from "./instances.ts";
import { explicitPoints } from "./pathedit.ts";
import { bind, formatOverrides, parseOverrides, unbind } from "./keymap.ts";
import { masterAt, removeMaster, sourceId, styleAt, writeMaster, type AxisPreset } from "./masters.ts";
import { createFontImport, type FontImportAccess, type FontImportBackend } from "./fontimport.ts";
import { snapshotRecords, type ProjectSnapshot } from "./document/snapshot.ts";
import { createDirtyTracker } from "./document/dirty.ts";
import { planSave, type SaveRequest } from "./document/saveplan.ts";
import { createSignal } from "./events.ts";
import { createSettings, type Settings, type SettingsBackend } from "./settings.ts";
import { chordFromEvent, chordId, formatChord, parseChord, type KeyEventLike } from "./shortcuts.ts";
export { leaveToField } from "./shortcuts.ts";

export type { TKey } from "../lib/i18n.ts";
export { LOCALES } from "../lib/locale.ts";
export { appearanceFrom, deriveTokens, presetById, PRESETS, TOKEN_GROUPS } from "../lib/themeTokens.ts";
export type { Appearance, Preset, PresetCustom, ThemeBase, TokenGroup, TokenKey } from "../lib/themeTokens.ts";
export type { LocaleInfo } from "../lib/locale.ts";
export type { CanvasFrame, CanvasLayerContribution, CanvasPointer, CanvasToolContext, CanvasToolHandlers, CanvasView, CommandContribution, Mode, ModuleManifest, SettingContribution, ShortcutContribution, SlotProps, ToolContribution } from "./manifest.ts";
export type {
  Anchor,
  Component,
  Contour,
  DocRecord,
  GlyphRecord,
  Guideline,
  InfoRecord,
  LayerRecord,
  LibRecord,
  PlistDict,
  PlistValue,
  Point,
  ProjectRecord,
  SourceRecord,
  Transform,
  KerningRecord,
  GroupRecord,
  FeaturesRecord,
  AxisRecord,
  InstanceRecord,
  MasterRecord,
  DesignspaceRecord,
  RuleRecord,
  ConditionRecord,
} from "./document/model.ts";
export type { Gesture, Label, TxWriter } from "./document/history.ts";
export { createSignal } from "./events.ts";
export { openTarget } from "./files.ts";
export type { OpenTarget } from "./files.ts";
export {
  applyTransform,
  commandsBounds,
  compose,
  contourBounds,
  contourCommands,
  glyphBounds,
  glyphCommands,
  IDENTITY,
  MAX_COMPONENT_DEPTH,
  shiftGlyph,
  sidebearings,
  withLeftSidebearing,
  withRightSidebearing,
} from "./outline.ts";
export type { Box, GlyphLookup, PathCommand, Sidebearings } from "./outline.ts";
export { FIELD_OPS, matchesFilter, parseRange, readSmartFilters, RULE_FIELDS, SMART_FILTERS_KEY, writeSmartFilters } from "./smartFilters.ts";
export type { GlyphFacts, RuleField, RuleOp, SmartFilter, SmartRule } from "./smartFilters.ts";
export { cleanJobs, EXPORT_JOBS, jobFolder, jobRequest, PROFILES_KEY, readProfiles, uniqueName, writeProfiles } from "./exportProfiles.ts";
export type { ExportJob, ExportProfile } from "./exportProfiles.ts";
export { correctDirections, flipContours, ISSUE_KINDS, outlineIssues, signedArea, wrongDirections } from "./quality.ts";
export { balanceCurves, cubicToQuadratic, cutGlyph, dragTunni, ellipse, explicitPoints, harmonize, lineCrossings, moveComponent, movePoint, pointBounds, quadraticToCubic, rectangle, rotateAround, scaleAround, skewAround, transformGlyph, translate, tunniLines } from "./pathedit.ts";
export type { Bounds, Crossing, TunniLine } from "./pathedit.ts";
export { addGlyphs, deleteGlyphs, duplicateGlyphs, freeName, glyphNames, makeComponent, nameProblem, planGlyphs, renameGlyph, ruleUses } from "./glyphSet.ts";
export type { ComponentProblem, NameProblem, PlannedGlyph, RenameResult } from "./glyphSet.ts";
export { addExtremes, insertPoint, nearestOutline, roundCoordinates, tidyPaths, toggleSmooth } from "./outlineEdit.ts";
export type { OutlineHit } from "./outlineEdit.ts";
export { coverageOf, languageChars, languageSets, SCRIPTS, scriptOf } from "./languages.ts";
export type { Coverage, LanguageSet, Script } from "./languages.ts";
export { groupNames, groupOf, setGroup, validGroupName } from "./kernGroups.ts";
export type { KernSide } from "./kernGroups.ts";
export { suggestVertical, USE_TYPO_METRICS, VERTICAL_KEYS, verticalProblems } from "./verticalMetrics.ts";
export type { VerticalExtents, VerticalProblem } from "./verticalMetrics.ts";
export { snap } from "./snap.ts";
export type { SnapGuide, SnapResult, SnapTargets } from "./snap.ts";
export { createInterpolation, designTriple } from "./designspace.ts";
export { buildInstances, instanceInfo, postscriptName } from "./instances.ts";
export { addAxis, AXIS_PRESETS, axisProblem, canRemoveAxis, canRemoveMaster, defaultMaster, masterAt, partnerValue, removeAxis, styleAt, validTag, valueOfStyle, widened } from "./masters.ts";
export type { AxisPreset, AxisProblem } from "./masters.ts";
export { ruleMatches, ruleSwaps } from "./rules.ts";
export { needsLicenceCheck } from "./fontimport.ts";
export { importSvg, looksLikeSvg, roundExpanded, SvgError } from "./svg.ts";
export { otsu, placementFor, placeTrace, traceBitmap } from "./trace.ts";
export { auditFont, isBlank, isMark, SEVERITY, validGlyphName } from "./audit.ts";
export { categoryOf, runScript, ScriptError } from "./scripting.ts";
export { charset, CHARSET_IDS, glyphNameFor, isCharsetId, isComposed, marksFor, newFontPlan } from "./charsets.ts";
export type { CharsetId, NewFontOptions, NewFontPlan, NewGlyph } from "./charsets.ts";
export { CELL_IDS, CELL_MM, cellGlyph, clearBorderLines, extractCell, extraOptionsOf, handwritingExtras, handwritingFeatures, inkPixels, jpegPdf, labelFor, LIGATURES, locatePage, PAPER_IDS, PAPERS, pageBits, specFromPlist, specToPlist, TEMPLATE_KEY, templateChars, templateLayout } from "./handwriting.ts";
export type { CellLayout, CellSize, ExtraOptions, Guides, Paper, PageFix, TemplateExtra, TemplateLayout, TemplateSpec } from "./handwriting.ts";
export { freeCodepoints, iconCss, iconFeature, iconHtml, iconName, ICONS_KEY, ligatureChars, readIcons, writeIcons } from "./icons.ts";
export type { CheatSheetText, IconEntry } from "./icons.ts";
export { colorCss, colorProblems, DEFAULT_PALETTE, FOREGROUND, fromHex, LAYERS_KEY, PALETTES_KEY, readColorGlyphs, readPalettes, renameInLayers, toHex, writeLayers, writePalettes } from "./color.ts";
export type { ColorGlyph, ColorLayer, Rgba } from "./color.ts";
export type { ScriptGlyphChange, ScriptInput, ScriptMasterInput, ScriptOutput } from "./scripting.ts";
export type { AuditCode, AuditFinding, AuditReport, Severity } from "./audit.ts";
export type { Bitmap, FitMode, InkBox, Placement, PlacementMetrics, TraceOptions, TraceResult } from "./trace.ts";
export type { RawPoint, StrokedPath, SvgImport, SvgTarget } from "./svg.ts";
export type { FontImportAccess, FontImportBackend, FontImportFailure, FontLicence, FontSummary, ImportReport } from "./fontimport.ts";
export { bandsFor, flatten, inkProfile, pairGap } from "./profile.ts";
export type { Bands, InkProfile } from "./profile.ts";
export type { InstanceBuild, InstanceBuilds } from "./instances.ts";
export type { InterpolationAccess, MasterSpace, SpaceProblem } from "./designspace.ts";
export { applyFix, canonicalGlyph, compatibility, interpolateGlyph, isBlocking, isNote } from "./interpolate.ts";
export type { CompatFix, CompatKind, CompatProblem } from "./interpolate.ts";
export { normalizeLocation, normalizeValue, piecewiseMap, VariationModel } from "./variation.ts";
export type { Location } from "./variation.ts";
export { applyMetricsKeys, METRICS_LIB_KEYS, metricsKeysOf, parseMetricsKey } from "./metricsKeys.ts";
export type { MetricsKey, MetricsProblem, MetricsProblemKind, MetricsResult, MetricsSide } from "./metricsKeys.ts";
export { editTarget, groupLabel, KERN1, KERN2, kernLookup, kerningTable, pairKey } from "./kerning.ts";
export type { KernHit, KerningTable, KernPair } from "./kerning.ts";
export { ANCHOR_NAMES, componentBounds, decomposeComponents, nextAnchorName, placeAnchor, referencesGlyph, reverseContour } from "./components.ts";
export type { Issue, IssueKind } from "./quality.ts";
export type { ProjectFailure, ProjectWarning } from "./document/model.ts";
export type { SaveRequest } from "./document/saveplan.ts";

export interface SaveSummary {
  readonly written: readonly string[];
  readonly removed: readonly string[];
  readonly backup: string | null;
}

export type SaveFailure =
  | { readonly kind: "notUfo3"; readonly path: string; readonly version: string }
  | { readonly kind: "missingLayer"; readonly path: string; readonly layer: string }
  | { readonly kind: "io" | "malformed"; readonly path: string; readonly message: string }
  | { readonly kind: "fileName"; readonly glyph: string }
  | { readonly kind: "unsupported"; readonly keys: readonly string[] }
  | { readonly kind: "other"; readonly message: string };

export type ExportKind = "staticTtf" | "staticOtf" | "variable" | "instancesTtf" | "instancesOtf";

export interface ExportRequest extends SaveRequest {
  readonly kind: ExportKind;
  readonly folder: string;
  readonly instances?: readonly InstanceBuild[];
  readonly hint?: boolean;
  readonly web?: boolean;
}

export interface ExportOptions {
  readonly hint?: boolean;
  readonly web?: boolean;
  readonly folder?: string;
}

export type Hinting = { readonly kind: "off" | "cff" | "missing" | "unsupported" } | { readonly kind: "ttfautohint"; readonly version: string } | { readonly kind: "failed"; readonly message: string };

export interface ExportedFont {
  readonly path: string;
  readonly bytes: number;
}

export interface ExportSummary {
  readonly folder: string;
  readonly fonts: readonly ExportedFont[];
  readonly hinting?: Hinting;
}

export type ExportFailure =
  | { readonly kind: "notAProject" | "scattered" | "notVariable" | "noMasters" | "noInstances"; readonly path: string }
  | { readonly kind: "designspace" | "io" | "malformed"; readonly path: string; readonly message: string }
  | { readonly kind: "notUfo3"; readonly path: string; readonly version: string }
  | { readonly kind: "missingLayer"; readonly path: string; readonly layer: string }
  | { readonly kind: "fileName"; readonly glyph: string }
  | { readonly kind: "compile"; readonly input: string; readonly message: string }
  | { readonly kind: "overlap"; readonly glyph: string; readonly message: string }
  | { readonly kind: "unsupported"; readonly keys: readonly string[] }
  | { readonly kind: "other"; readonly message: string };

export interface ColorAccess {
  palettes(source: string): readonly (readonly Rgba[])[];
  glyph(source: string, name: string): ColorGlyph | null;
  layers(source: string, name: string): readonly { readonly glyph: string; readonly css: string | null }[] | null;
  isColorFont(source: string): boolean;
}

export interface TextFile {
  readonly path: string;
  readonly text: string;
}

export interface BinaryFile {
  readonly path: string;
  readonly bytes: Uint8Array;
}

export interface NewFontBackend {
  pickFolder(title: string): Promise<string | null>;
  create(folder: string, plan: NewFontPlan): Promise<string>;
}

export interface NewDesignspace {
  readonly ufo: string;
  readonly family: string;
  readonly axis: AxisPreset & { readonly hidden: boolean; readonly map: readonly (readonly [number, number])[] };
  readonly source: { readonly styleName: string; readonly location: Readonly<Record<string, number>> };
}

export interface MasterBackend {
  freePath(beside: string, family: string, style: string, taken: readonly string[]): Promise<string>;
  createDesignspace(request: NewDesignspace): Promise<string>;
}

export interface NewMaster {
  readonly from: string;
  readonly name: string;
  readonly at: Readonly<Record<string, number>>;
  readonly instance: boolean;
}

export interface FirstMasters {
  readonly axis: { readonly tag: string; readonly name: string };
  readonly here: number;
  readonly there: number;
  readonly name: string;
  readonly instance: boolean;
}

export type MasterResult = { readonly ok: true; readonly source: string } | { readonly ok: false; readonly failure: SaveFailure };

export interface MasterAccess {
  available(): boolean;
  add(master: NewMaster): Promise<MasterResult>;
  makeVariable(first: FirstMasters): Promise<MasterResult>;
  remove(source: string): boolean;
}

export interface SaveTarget {
  readonly title: string;
  readonly name: string;
  readonly extensions: readonly string[];
}

export interface FolderTexts {
  readonly folder: string;
  readonly files: readonly TextFile[];
}

export interface OutlineBackend {
  expandStrokes(fills: readonly Contour[], strokes: readonly StrokedPath[]): Promise<RawPoint[][]>;
  combine(op: CombineOp, a: readonly Contour[], b: readonly Contour[]): Promise<RawPoint[][]>;
}

export type CombineOp = "union" | "subtract" | "intersect" | "exclude";

export interface OutlineAccess {
  available(): boolean;
  importSvg(text: string, target: SvgTarget): Promise<SvgImport>;
  removeOverlap(contours: readonly Contour[]): Promise<Contour[] | null>;
  combine(op: CombineOp, a: readonly Contour[], b: readonly Contour[]): Promise<Contour[] | null>;
}

export interface FileBackend {
  openText(title: string, extensions: readonly string[]): Promise<TextFile | null>;
  openBinary(title: string, extensions: readonly string[]): Promise<BinaryFile | null>;
  openBinaries(title: string, extensions: readonly string[]): Promise<BinaryFile[] | null>;
  openFolderTexts(title: string, extensions: readonly string[]): Promise<FolderTexts | null>;
  saveBinary(target: SaveTarget, bytes: Uint8Array): Promise<string | null>;
  writeText(path: string, text: string): Promise<void>;
  pickFolder(title: string): Promise<string | null>;
}

export interface LinkBackend {
  open(url: string): Promise<void>;
}

export interface LinkAccess {
  available(): boolean;
  open(url: string): Promise<boolean>;
}

export interface FileAccess {
  available(): boolean;
  openText(title: string, extensions: readonly string[]): Promise<TextFile | null>;
  openBinary(title: string, extensions: readonly string[]): Promise<BinaryFile | null>;
  openBinaries(title: string, extensions: readonly string[]): Promise<BinaryFile[] | null>;
  openFolderTexts(title: string, extensions: readonly string[]): Promise<FolderTexts | null>;
  saveBinary(target: SaveTarget, bytes: Uint8Array): Promise<string | null>;
  writeText(path: string, text: string): Promise<boolean>;
  pickFolder(title: string): Promise<string | null>;
}

export interface FeaDiagnostic {
  readonly start: number;
  readonly end: number;
  readonly message: string;
  readonly error: boolean;
}

export interface FeaAxis {
  readonly name: string;
  readonly tag: string;
  readonly minimum: number;
  readonly default: number;
  readonly maximum: number;
}

export interface FeaCheck {
  readonly diagnostics: readonly FeaDiagnostic[];
  readonly features: readonly string[];
}

export interface FeatureBackend {
  check(text: string, glyphs: readonly string[], ufo: string, axes: readonly FeaAxis[]): Promise<FeaCheck>;
}

export interface FeatureCodeAccess {
  available(): boolean;
  check(source: string, text: string): Promise<FeaCheck>;
  generated(source: string, defined?: readonly string[]): string;
}

export interface ExportBackend {
  pickFolder(project: string): Promise<string | null>;
  run(request: ExportRequest): Promise<ExportSummary>;
}

const EXPORT_FAILURE_KINDS = new Set([
  "notAProject",
  "scattered",
  "notVariable",
  "noMasters",
  "noInstances",
  "designspace",
  "io",
  "malformed",
  "notUfo3",
  "missingLayer",
  "fileName",
  "compile",
  "overlap",
]);

export function toExportFailure(error: unknown): ExportFailure {
  if (typeof error === "object" && error !== null && "kind" in error && EXPORT_FAILURE_KINDS.has(String(error.kind))) {
    return error as ExportFailure;
  }
  return { kind: "other", message: error instanceof Error ? error.message : String(error) };
}

export interface RecoveryPayload {
  readonly format: 1;
  readonly savedAt: number;
  readonly records: readonly (readonly [string, DocRecord | null])[];
}

export interface RecoveryBackend {
  write(project: string, payload: RecoveryPayload): Promise<void>;
  read(project: string): Promise<RecoveryPayload | null>;
  clear(project: string): Promise<void>;
}

export interface GlyphRef {
  readonly source: string;
  readonly layer: string;
  readonly glyph: string;
}

const SAVE_FAILURE_KINDS = new Set(["notUfo3", "missingLayer", "io", "malformed", "fileName"]);

export function toSaveFailure(error: unknown): SaveFailure {
  if (typeof error === "object" && error !== null && "kind" in error && SAVE_FAILURE_KINDS.has(String(error.kind))) {
    return error as SaveFailure;
  }
  const message = typeof error === "object" && error !== null && "message" in error ? error.message : error;
  return { kind: "other", message: String(message) };
}

const FAILURE_KINDS = new Set(["notAProject", "noSources", "designspace", "ufo", "interrupted"]);

export function toFailure(path: string, error: unknown): ProjectFailure {
  if (typeof error === "object" && error !== null && "kind" in error && FAILURE_KINDS.has(String(error.kind))) {
    const e = error as { kind: string; path?: unknown; message?: unknown };
    const at = typeof e.path === "string" ? e.path : path;
    if (e.kind === "notAProject" || e.kind === "noSources") return { kind: e.kind, path: at };
    return { kind: e.kind as "designspace" | "ufo" | "interrupted", path: at, message: String(e.message ?? "") };
  }
  return { kind: "other", path, message: error instanceof Error ? error.message : String(error) };
}

export type Translate = (key: TKey, vars?: Record<string, string | number>) => string;

export type PickKind = "file" | "folder";

export interface ProjectBackend {
  pick(kind: PickKind): Promise<string | null>;
  load(path: string): Promise<ProjectSnapshot>;
  save?(request: SaveRequest): Promise<SaveSummary>;
  confirmDiscard?(unsaved: number): Promise<boolean>;
}

export interface StudioEvents {
  "project:opened": ProjectRecord | undefined;
  "project:tabsChanged": null;
  "project:failed": ProjectFailure;
  "project:saved": SaveSummary;
  "project:saveFailed": SaveFailure;
  "project:recovery": RecoveryPayload | null;
  "export:started": ExportKind;
  "export:done": ExportSummary;
  "export:failed": ExportFailure;
  "mode:changed": Mode;
}

export interface UnsavedAccess {
  count(): number;
  keys(): string[];
  has(key: string): boolean;
  subscribe(listener: () => void): () => void;
  version(): number;
}

export interface Observable<T> {
  get(): T;
  set(value: T): void;
  subscribe(listener: () => void): () => void;
  version(): number;
}

export interface DocumentAccess {
  get<T extends DocRecord = DocRecord>(key: string): T | undefined;
  has(key: string): boolean;
  list(prefix: string): string[];
  size(): number;
  version(key: string): number;
  revision(): number;
  structure(): number;
  subscribe(listener: StoreListener): () => void;
  subscribeKey(key: string, listener: () => void): () => void;
}

export interface HistoryAccess {
  undo(scope?: string): StepResult | null;
  redo(scope?: string): StepResult | null;
  canUndo(scope?: string): boolean;
  canRedo(scope?: string): boolean;
  undoLabel(scope?: string): Label | null;
  redoLabel(scope?: string): Label | null;
  entries(scope?: string): EntryView[];
  subscribe(listener: () => void): () => void;
  version(): number;
}

export interface CommandEntry {
  readonly id: string;
  readonly title: TKey;
  readonly group: TKey;
}

export interface CommandAccess {
  execute(id: string, args?: unknown): Promise<boolean>;
  isEnabled(id: string): boolean;
  shortcutLabel(id: string): string | null;
  list(): CommandEntry[];
}

export interface ExportAccess {
  run(kind: ExportKind, options?: ExportOptions): Promise<boolean>;
  running(): ExportKind | null;
  result(): ExportSummary | null;
  failure(): ExportFailure | null;
  dismiss(): void;
  canVariable(): boolean;
  canInstances(): boolean;
  subscribe(listener: () => void): () => void;
  version(): number;
}

export interface DocTab {
  readonly id: string;
  readonly path: string;
  readonly name: string;
  readonly dirty: number;
}

interface DocSession {
  readonly id: string;
  readonly path: string;
  name: string;
  records: ReadonlyMap<string, DocRecord>;
  saved: Map<string, DocRecord>;
  dirtyKeys: string[];
  readonly history: History;
  glyph: GlyphRef | null;
  selection: readonly string[];
  master: string | null;
  view: string | null;
  recovered: RecoveryPayload | null;
  saveFailure: SaveFailure | null;
}

export interface ProjectAccess {
  create(plan: NewFontPlan): Promise<boolean>;
  canCreate(): boolean;
  current(): ProjectRecord | undefined;
  failure(): ProjectFailure | null;
  open(kind: PickKind): Promise<boolean>;
  openPath(path: string): Promise<boolean>;
  save(): Promise<boolean>;
  saving(): boolean;
  saveFailure(): SaveFailure | null;
  readonly unsaved: UnsavedAccess;
  recovery(): RecoveryPayload | null;
  restoreRecovery(): boolean;
  discardRecovery(): Promise<void>;
  backups(): Promise<readonly BackupSet[]>;
  restoreBackup(id: string): Promise<boolean>;
  tabs(): readonly DocTab[];
  activeTab(): string | null;
  activateTab(id: string): void;
  closeTab(id: string): Promise<boolean>;
  reload(id: string): Promise<boolean>;
}

export interface BackupSet {
  readonly id: string;
  readonly files: number;
  readonly bytes: number;
}

export interface BackupBackend {
  list(project: string): Promise<readonly BackupSet[]>;
  restore(project: string, id: string): Promise<number>;
}

export interface ShortcutBinding {
  readonly command: string;
  readonly title: TKey;
  readonly keys: readonly string[];
  readonly defaults: readonly string[];
  readonly changed: boolean;
}

export interface ShortcutAccess {
  list(): readonly ShortcutBinding[];
  owner(chord: string): string | null;
  fromEvent(event: KeyEventLike): string | null;
  show(chord: string): string;
  set(command: string, chord: string | null): void;
  reset(command: string): void;
  resetAll(): void;
}

export interface GlyphRow {
  readonly name: string;
  readonly unicode: number | null;
}

export interface FontMetrics {
  readonly unitsPerEm: number;
  readonly ascender: number;
  readonly descender: number;
  readonly xHeight: number | null;
  readonly capHeight: number | null;
}

export interface GlyphAccess {
  ordered(source: string, layer: string): GlyphRow[];
  defaultLayer(source: string): string | null;
  lookup(source: string, layer: string): GlyphLookup;
  bounds(source: string, layer: string, name: string): Box | null;
  metrics(source: string): FontMetrics;
  kerning(source: string): KerningTable;
}

export function matchesGlyph(row: GlyphRow, query: string): boolean {
  const q = query.trim();
  if (!q) return true;
  if (row.name.toLowerCase().includes(q.toLowerCase())) return true;
  if (row.unicode === null) return false;
  if ([...q].length === 1 && q.codePointAt(0) === row.unicode) return true;
  const hex = q.replace(/^(u\+|0x|uni)/i, "");
  return /^[0-9a-f]{4,6}$/i.test(hex) && parseInt(hex, 16) === row.unicode;
}

export function matchRank(row: GlyphRow, query: string): number {
  const q = query.trim();
  if (!q) return 0;
  if ([...q].length === 1 && row.unicode !== null && q.codePointAt(0) === row.unicode) return 0;
  if (row.name === q) return 1;
  if (row.name.toLowerCase() === q.toLowerCase()) return 2;
  if (row.name.toLowerCase().startsWith(q.toLowerCase())) return 3;
  return matchesGlyph(row, q) ? 4 : 5;
}

export function bestMatch<T extends GlyphRow>(rows: readonly T[], query: string): T | null {
  let best: T | null = null;
  let rank = 5;
  for (const r of rows) {
    const k = matchRank(r, query);
    if (k < rank) {
      best = r;
      rank = k;
      if (k === 0) break;
    }
  }
  return best;
}

export function glyphChar(unicode: number | null): string {
  if (unicode === null || unicode < 0x20 || (unicode >= 0x7f && unicode < 0xa0)) return "";
  const c = String.fromCodePoint(unicode);
  if (/[\p{Co}\p{Cn}\p{Cs}]/u.test(c)) return "";
  return /\p{M}/u.test(c) ? `◌${c}` : c;
}

export type { StageAccess };
export type { BridgeAccess, BridgeBackend, BridgeMessage, BridgePeer } from "./bridge.ts";

export interface StudioApi {
  readonly version: string;
  readonly platform: Platform;
  readonly t: Translate;
  readonly document: DocumentAccess;
  readonly history: HistoryAccess;
  readonly commands: CommandAccess;
  readonly settings: Settings;
  readonly shortcuts: ShortcutAccess;
  readonly project: ProjectAccess;
  readonly exports: ExportAccess;
  readonly events: Emitter<StudioEvents>;
  readonly stage: StageAccess;
  readonly bridge: BridgeAccess;
  readonly fontScope: string;
  readonly glyph: Observable<GlyphRef | null>;
  readonly tool: Observable<string | null>;
  readonly view: Observable<string | null>;
  readonly master: Observable<string | null>;
  readonly glyphSelection: Observable<readonly string[]>;
  readonly glyphs: GlyphAccess;
  readonly interpolation: InterpolationAccess;
  readonly featureCode: FeatureCodeAccess;
  readonly fonts: FontImportAccess;
  readonly masters: MasterAccess;
  readonly files: FileAccess;
  readonly links: LinkAccess;
  readonly outlines: OutlineAccess;
  readonly color: ColorAccess;
  views(): readonly ViewContribution[];
  activeView(): ViewContribution | null;
  panels(): readonly PanelContribution[];
  canvasLayers(): readonly CanvasLayerContribution[];
  canvasTool(): CanvasToolHandlers | null;
  activeTool(): ToolContribution | null;
  settingsList(): readonly { readonly module: ModuleManifest; readonly setting: SettingContribution }[];
  audit(): AuditReport;
  undoScope(): string | undefined;
  mode(): Mode;
  setMode(mode: Mode): void;
  transact(label: Label, fn: (tx: TxWriter) => void): EntryView | null;
  gesture(label: Label): Gesture;
  keys: typeof keys;
}

export interface Studio {
  readonly api: StudioApi;
  readonly registry: Registry;
  readonly store: DocumentStore;
  readonly history: History;
  readonly settings: Settings;
  install(modules: readonly ModuleManifest[]): void;
  dispatchKey(event: KeyEventLike, beforeRun?: () => void): boolean;
}

export interface StudioOptions {
  version?: string;
  platform: Platform;
  t: Translate;
  settingsBackend?: SettingsBackend;
  projectBackend?: ProjectBackend;
  recoveryBackend?: RecoveryBackend;
  exportBackend?: ExportBackend;
  featureBackend?: FeatureBackend;
  fontImportBackend?: FontImportBackend;
  fileBackend?: FileBackend;
  linkBackend?: LinkBackend;
  newFontBackend?: NewFontBackend;
  masterBackend?: MasterBackend;
  outlineBackend?: OutlineBackend;
  backupBackend?: BackupBackend;
  bridgeBackend?: BridgeBackend;
  recoveryDelayMs?: number;
}

function numberField(info: InfoRecord | undefined, key: string): number | null {
  const v = info?.fields[key];
  return v && (v.t === "integer" || v.t === "real") ? v.v : null;
}

function componentNames(g: GlyphRecord, lookup: GlyphLookup, out: Set<string>, depth: number) {
  if (depth >= MAX_COMPONENT_DEPTH) return;
  for (const c of g.components) {
    if (out.has(c.base)) continue;
    out.add(c.base);
    const base = lookup(c.base);
    if (base) componentNames(base, lookup, out, depth + 1);
  }
}

function createGlyphAccess(store: DocumentStore): GlyphAccess {
  const cache = new WeakMap<GlyphRecord, { names: string[]; deps: (GlyphRecord | undefined)[]; box: Box | null }>();
  const tables = new Map<string, { revision: number; table: KerningTable }>();
  const lookup = (source: string, layer: string): GlyphLookup => (name) => store.get<GlyphRecord>(keys.glyph(source, layer, name));
  return {
    ordered(source, layer) {
      const rows = new Map<string, GlyphRow>();
      for (const key of store.list(keys.glyphsOf(source, layer))) {
        const g = store.get<GlyphRecord>(key);
        if (g) rows.set(g.name, { name: g.name, unicode: g.unicodes[0] ?? null });
      }
      const order = store.get<LibRecord>(keys.lib(source))?.value["public.glyphOrder"];
      const out: GlyphRow[] = [];
      if (order?.t === "array") {
        for (const item of order.v) {
          if (item.t !== "string") continue;
          const row = rows.get(item.v);
          if (row) {
            out.push(row);
            rows.delete(item.v);
          }
        }
      }
      return [...out, ...[...rows.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))];
    },
    defaultLayer(source) {
      const record = store.get<SourceRecord>(keys.source(source));
      if (!record) return null;
      return record.layers.find((l) => store.get<LayerRecord>(keys.layer(source, l))?.isDefault) ?? record.layers[0] ?? null;
    },
    lookup,
    bounds(source, layer, name) {
      const find = lookup(source, layer);
      const g = find(name);
      if (!g) return null;
      const hit = cache.get(g);
      if (hit && hit.names.every((n, i) => find(n) === hit.deps[i])) return hit.box;
      const names = new Set<string>();
      componentNames(g, find, names, 0);
      const list = [...names];
      const box = glyphBounds(g, find);
      cache.set(g, { names: list, deps: list.map(find), box });
      return box;
    },
    kerning(source) {
      const revision = store.revision();
      const hit = tables.get(source);
      if (hit && hit.revision === revision) return hit.table;
      const pairs = store.list(keys.kernOf(source)).flatMap((k) => {
        const r = store.get<KerningRecord>(k);
        return r ? [r] : [];
      });
      const groups = new Map<string, readonly string[]>();
      for (const k of store.list(keys.groupsOf(source))) {
        const g = store.get<GroupRecord>(k);
        if (g) groups.set(g.name, g.members);
      }
      const table = kerningTable(pairs, groups);
      tables.set(source, { revision, table });
      return table;
    },
    metrics(source) {
      const info = store.get<InfoRecord>(keys.info(source));
      const upm = numberField(info, "unitsPerEm") ?? 1000;
      return {
        unitsPerEm: upm,
        ascender: numberField(info, "ascender") ?? Math.round(upm * 0.75),
        descender: numberField(info, "descender") ?? -Math.round(upm * 0.25),
        xHeight: numberField(info, "xHeight"),
        capHeight: numberField(info, "capHeight"),
      };
    },
  };
}

function observable<T>(initial: T): Observable<T> {
  let value = initial;
  const signal = createSignal();
  return {
    get: () => value,
    set(next) {
      if (Object.is(next, value)) return;
      value = next;
      signal.notify();
    },
    subscribe: signal.subscribe,
    version: signal.version,
  };
}

function createColorAccess(store: DocumentStore): ColorAccess {
  const parsed = new WeakMap<LibRecord, { palettes: Rgba[][]; glyphs: Map<string, ColorGlyph> }>();
  const of = (source: string) => {
    const lib = store.get<LibRecord>(keys.lib(source));
    if (!lib) return null;
    let p = parsed.get(lib);
    if (!p) {
      p = { palettes: readPalettes(lib.value), glyphs: readColorGlyphs(lib.value) };
      parsed.set(lib, p);
    }
    return p;
  };
  return {
    palettes: (source) => of(source)?.palettes ?? [],
    glyph: (source, name) => of(source)?.glyphs.get(name) ?? null,
    layers(source, name) {
      const p = of(source);
      const g = p?.glyphs.get(name);
      if (!p || !g || g.kind !== "layers" || p.palettes.length === 0) return null;
      const palette = p.palettes[0];
      return g.layers.map((l) => ({ glyph: l.glyph, css: l.color === FOREGROUND ? null : colorCss(palette[l.color], "rgba(255, 0, 255, 1)") }));
    },
    isColorFont: (source) => (of(source)?.palettes.length ?? 0) > 0,
  };
}

export function createStudio(options: StudioOptions): Studio {
  const { platform, t } = options;
  const registry = createRegistry(platform);
  const store = createStore();
  const history = createHistory(store);
  const settings = createSettings(options.settingsBackend);
  const events = createEmitter<StudioEvents>();

  let keymap: Map<string, string> | null = null;
  let keymapFor = "";

  function currentKeymap(): Map<string, string> {
    const custom = settings.get<string>("core.shortcuts");
    const stamp = `${registry.version()}:${settings.get<string>("core.mode")}:${custom}`;
    if (keymap && keymapFor === stamp) return keymap;
    const map = new Map<string, string>();
    const overrides = parseOverrides(custom);
    for (const s of registry.list("shortcuts", api.mode())) {
      if (overrides.has(s.command) || (s.platforms && !s.platforms.includes(platform))) continue;
      map.set(chordId(parseChord(s.keys, platform)), s.command);
    }
    const known = new Set(registry.list("commands", api.mode()).map((c) => c.id));
    for (const [command, chord] of overrides) if (chord && known.has(command)) map.set(chord, command);
    keymap = map;
    keymapFor = stamp;
    return map;
  }

  function defaultChords(): Map<string, string[]> {
    const out = new Map<string, string[]>();
    for (const s of registry.list("shortcuts", api.mode())) {
      if (s.platforms && !s.platforms.includes(platform)) continue;
      out.set(s.command, [...(out.get(s.command) ?? []), chordId(parseChord(s.keys, platform))]);
    }
    return out;
  }

  let lastFailure: ProjectFailure | null = null;
  let lastSaveFailure: SaveFailure | null = null;
  let saving = false;
  let recovered: RecoveryPayload | null = null;
  let recoveryTimer: ReturnType<typeof setTimeout> | null = null;
  const dirty = createDirtyTracker(store);
  const glyph = observable<GlyphRef | null>(null);
  const tool = observable<string | null>(null);
  const view = observable<string | null>(null);
  const master = observable<string | null>(null);
  const glyphSelection = observable<readonly string[]>([]);
  glyph.subscribe(() => {
    if (switching) return;
    const ref = glyph.get();
    if (ref && ref.source !== master.get()) master.set(ref.source);
    if (ref && !glyphSelection.get().includes(ref.glyph)) glyphSelection.set([ref.glyph]);
  });
  const recoveryDelay = options.recoveryDelayMs ?? 2000;

  const projectPath = () => store.get<ProjectRecord>(keys.project())?.path;

  let switching = false;
  let pinned = false;
  let unwritten = false;
  const sessions: DocSession[] = [];
  let activeSession: DocSession | null = null;
  let activeHistory: History = history;
  let sessionSeq = 0;

  const busy = () => pinned || activeHistory.busy();

  async function settled(): Promise<void> {
    while (busy()) await new Promise((resolve) => setTimeout(resolve, 30));
  }

  function dropRecoveryTimer() {
    if (recoveryTimer !== null) clearTimeout(recoveryTimer);
    recoveryTimer = null;
  }

  function parkActive() {
    const s = activeSession;
    if (!s) return;
    dropRecoveryTimer();
    if (unwritten) writeJournal();
    const cap = dirty.capture();
    s.records = new Map(store.list("").map((k) => [k, store.get(k)!] as const));
    s.saved = new Map(cap.saved);
    s.dirtyKeys = [...cap.dirty];
    s.name = store.get<ProjectRecord>(keys.project())?.name ?? s.name;
    s.glyph = glyph.get();
    s.selection = glyphSelection.get();
    s.master = master.get();
    s.view = view.get();
    s.recovered = recovered;
    s.saveFailure = lastSaveFailure;
  }

  function showSession(s: DocSession | null) {
    switching = true;
    activeSession = s;
    activeHistory = s?.history ?? createHistory(store);
    store.replaceAll(s?.records ?? []);
    dirty.hydrate(s?.saved ?? new Map(), s?.dirtyKeys ?? []);
    recovered = s?.recovered ?? null;
    lastSaveFailure = s?.saveFailure ?? null;
    master.set(s?.master ?? null);
    glyph.set(s?.glyph ?? null);
    glyphSelection.set(s?.selection ?? []);
    view.set(s?.view ?? null);
    switching = false;
    dropRecoveryTimer();
    unwritten = false;
    events.emit("project:opened", store.get<ProjectRecord>(keys.project()));
    events.emit("project:recovery", recovered);
    events.emit("project:tabsChanged", null);
  }

  function sessionOf(snap: ProjectSnapshot, id: string, keepView: string | null): DocSession {
    const records = new Map(snapshotRecords(snap));
    return {
      id,
      path: snap.path,
      name: snap.name,
      records,
      saved: new Map(records),
      dirtyKeys: [],
      history: createHistory(store),
      glyph: null,
      selection: [],
      master: snap.sources[0]?.id ?? null,
      view: keepView,
      recovered: null,
      saveFailure: null,
    };
  }

  function tabs(): readonly DocTab[] {
    return sessions.map((s) => ({
      id: s.id,
      path: s.path,
      name: s === activeSession ? store.get<ProjectRecord>(keys.project())?.name ?? s.name : s.name,
      dirty: s === activeSession ? dirty.count() : s.dirtyKeys.length,
    }));
  }

  function activateTab(id: string): void {
    if (busy()) {
      void settled().then(() => activateTab(id));
      return;
    }
    const s = sessions.find((s) => s.id === id);
    if (!s || s === activeSession) return;
    parkActive();
    showSession(s);
  }

  async function closeTab(id: string): Promise<boolean> {
    await settled();
    const s = sessions.find((s) => s.id === id);
    if (!s) return false;
    const unsaved = () => (s === activeSession ? dirty.count() : s.dirtyKeys.length);
    if (unsaved() > 0) {
      activateTab(id);
      if (options.projectBackend?.confirmDiscard && !(await options.projectBackend.confirmDiscard(unsaved()))) return false;
      await settled();
    }
    const i = sessions.indexOf(s);
    if (i < 0) return false;
    const discarded = unsaved() > 0;
    sessions.splice(i, 1);
    if (s === activeSession) showSession(sessions[Math.min(i, sessions.length - 1)] ?? null);
    else events.emit("project:tabsChanged", null);
    if (discarded) await options.recoveryBackend?.clear(s.path).catch(() => {});
    return true;
  }

  function writeJournal() {
    unwritten = false;
    const project = projectPath();
    const backend = options.recoveryBackend;
    if (!project || !backend) return;
    const current = dirty.keys().map((key) => [key, store.get(key) ?? null] as const);
    const pending = recovered ? recovered.records.filter(([key]) => !dirty.has(key)) : [];
    const records = [...pending, ...current];
    if (records.length === 0) {
      void backend.clear(project).catch(() => {});
      return;
    }
    void backend.write(project, { format: 1, savedAt: Date.now(), records }).catch(() => {});
  }

  function scheduleJournal() {
    if (!options.recoveryBackend || switching) return;
    unwritten = true;
    recoveryTimer ??= setTimeout(() => {
      recoveryTimer = null;
      writeJournal();
    }, recoveryDelay);
  }

  dirty.subscribe(scheduleJournal);
  store.subscribe((changed) => {
    if (changed.some(dirty.has)) scheduleJournal();
    if (!switching && changed.includes(keys.project())) {
      const sources = store.get<ProjectRecord>(keys.project())?.sources ?? [];
      const current = master.get();
      if (current && !sources.includes(current)) master.set(sources[0] ?? null);
    }
  });

  async function readRecovery(path: string): Promise<RecoveryPayload | null> {
    const found = options.recoveryBackend ? await options.recoveryBackend.read(path).catch(() => null) : null;
    return found && found.format === 1 && found.records.length > 0 ? found : null;
  }

  function failOpen(path: string, e: unknown): false {
    lastFailure = toFailure(path, e);
    events.emit("project:failed", lastFailure);
    return false;
  }

  async function openPath(path: string): Promise<boolean> {
    if (!options.projectBackend) return false;
    const opened = (p: string) => sessions.find((s) => s.path === p);
    const existing = opened(path);
    if (existing) {
      activateTab(existing.id);
      return true;
    }
    try {
      const snap = await options.projectBackend.load(path);
      const found = await readRecovery(snap.path);
      await settled();
      lastFailure = null;
      const same = opened(snap.path);
      if (same) {
        activateTab(same.id);
        return true;
      }
      const session = sessionOf(snap, `tab-${++sessionSeq}`, null);
      session.recovered = found;
      parkActive();
      sessions.push(session);
      showSession(session);
      return true;
    } catch (e) {
      return failOpen(path, e);
    }
  }

  async function reload(id: string): Promise<boolean> {
    const before = sessions.find((s) => s.id === id);
    if (!before || !options.projectBackend) return false;
    try {
      const snap = await options.projectBackend.load(before.path);
      const found = await readRecovery(snap.path);
      await settled();
      const i = sessions.indexOf(before);
      if (i < 0) return false;
      const active = before === activeSession;
      const session = sessionOf(snap, id, active ? view.get() : before.view);
      session.recovered = found;
      sessions[i] = session;
      lastFailure = null;
      if (active) showSession(session);
      else events.emit("project:tabsChanged", null);
      return true;
    } catch (e) {
      return failOpen(before.path, e);
    }
  }

  function markParkedSaved(s: DocSession, written: ReadonlyMap<string, DocRecord | undefined>) {
    const done = new Set<string>();
    for (const [key, record] of written) {
      if (s.records.get(key) !== record) continue;
      if (record === undefined) s.saved.delete(key);
      else s.saved.set(key, record);
      done.add(key);
    }
    s.dirtyKeys = s.dirtyKeys.filter((key) => !done.has(key));
    events.emit("project:tabsChanged", null);
  }

  async function save(): Promise<boolean> {
    const project = projectPath();
    const backend = options.projectBackend;
    if (!project || !backend?.save || saving || dirty.count() === 0) return false;
    const plan = planSave(store, project, dirty.keys());
    if (plan.unsupported.length > 0) {
      lastSaveFailure = { kind: "unsupported", keys: plan.unsupported };
      events.emit("project:saveFailed", lastSaveFailure);
      return false;
    }
    const snapshot = new Map(plan.keys.map((key) => [key, store.get(key)] as const));
    const session = activeSession;
    const settle = (failure: SaveFailure | null) => {
      if (session === activeSession) lastSaveFailure = failure;
      else if (session) session.saveFailure = failure;
    };
    saving = true;
    try {
      const summary = await backend.save(plan.request);
      const active = session === activeSession;
      if (active) dirty.markSaved([...snapshot].filter(([key, record]) => store.get(key) === record).map(([key]) => key));
      else if (session) markParkedSaved(session, snapshot);
      settle(null);
      if ((active ? dirty.count() : session?.dirtyKeys.length) === 0) await options.recoveryBackend?.clear(project).catch(() => {});
      events.emit("project:saved", summary);
      return true;
    } catch (e) {
      const failure = toSaveFailure(e);
      settle(failure);
      events.emit("project:saveFailed", failure);
      return false;
    } finally {
      saving = false;
    }
  }

  let exporting: ExportKind | null = null;
  let exportResult: ExportSummary | null = null;
  let exportFailure: ExportFailure | null = null;
  const exportSignal = createSignal();

  function settleExport(result: ExportSummary | null, failure: ExportFailure | null) {
    exportResult = result;
    exportFailure = failure;
    exportSignal.notify();
  }

  function generatedFor(source: string, code: string, defined: ReadonlySet<string>): string {
    return registry
      .list("featureWriters")
      .map((w) => w.write(api, source, code, defined).trim())
      .filter(Boolean)
      .join("\n\n");
  }

  const featureCodeOf = (source: string) => store.get<FeaturesRecord>(keys.features(source))?.text ?? "";
  const NO_CHECK: FeaCheck = { diagnostics: [], features: [] };

  const featureCode: FeatureCodeAccess = {
    available: () => !!options.featureBackend,
    generated: (source, defined = []) => generatedFor(source, featureCodeOf(source), new Set(defined)),
    async check(source, text) {
      const backend = options.featureBackend;
      const record = store.get<SourceRecord>(keys.source(source));
      const layer = glyphAccess.defaultLayer(source);
      if (!backend || !record || !layer) return NO_CHECK;
      const axes = (store.get<DesignspaceRecord>(keys.designspace())?.axes ?? []).map(({ name, tag, minimum, default: def, maximum }) => ({ name, tag, minimum, default: def, maximum }));
      return backend.check(
        text,
        glyphAccess.ordered(source, layer).map((r) => r.name),
        record.path,
        axes,
      );
    },
  };

  async function definedFeatures(): Promise<ReadonlyMap<string, ReadonlySet<string>>> {
    const project = store.get<ProjectRecord>(keys.project());
    const out = new Map<string, ReadonlySet<string>>();
    if (!project || registry.list("featureWriters").length === 0) return out;
    for (const sid of project.sources) {
      const found = await featureCode.check(sid, featureCodeOf(sid)).catch(() => NO_CHECK);
      out.set(sid, new Set(found.features));
    }
    return out;
  }

  function withGeneratedFeatures(request: SaveRequest, defined: ReadonlyMap<string, ReadonlySet<string>>): SaveRequest {
    const writers = registry.list("featureWriters");
    const project = store.get<ProjectRecord>(keys.project());
    if (writers.length === 0 || !project) return request;
    const sources = request.sources.map((s) => ({ ...s }));
    for (const sid of project.sources) {
      const source = store.get<SourceRecord>(keys.source(sid));
      if (!source) continue;
      const code = featureCodeOf(sid);
      const generated = generatedFor(sid, code, defined.get(sid) ?? new Set());
      if (!generated) continue;
      let entry = sources.find((s) => s.path === source.path);
      if (!entry) {
        entry = { path: source.path, glyphs: [], layers: [] };
        sources.push(entry);
      }
      const base = code.trimEnd();
      entry.features = base ? `${base}\n\n${generated}\n` : `${generated}\n`;
    }
    return { ...request, sources };
  }

  const glyphAccess = createGlyphAccess(store);
  master.subscribe(() => {
    if (switching) return;
    const ref = glyph.get();
    const next = master.get();
    if (!ref || !next || ref.source === next) return;
    const layer = glyphAccess.defaultLayer(next);
    glyph.set(layer && store.has(keys.glyph(next, layer, ref.glyph)) ? { source: next, layer, glyph: ref.glyph } : null);
  });
  const interpolation = createInterpolation(store);
  let auditCache: { revision: number; report: AuditReport } | null = null;

  async function runExport(kind: ExportKind, exportOptions: ExportOptions = {}): Promise<boolean> {
    const backend = options.exportBackend;
    const start = projectPath();
    if (!start || !backend || exporting) return false;
    const folder = exportOptions.folder ?? (await backend.pickFolder(start));
    const project = projectPath();
    if (!folder || !project) return false;
    const plan = planSave(store, project, dirty.keys());
    if (plan.unsupported.length > 0) {
      settleExport(null, { kind: "unsupported", keys: plan.unsupported });
      events.emit("export:failed", exportFailure!);
      return false;
    }
    exporting = kind;
    settleExport(null, null);
    events.emit("export:started", kind);
    try {
      pinned = true;
      const defined = await definedFeatures();
      const request = withGeneratedFeatures(plan.request, defined);
      const instances =
        kind === "instancesTtf" || kind === "instancesOtf"
          ? buildInstances(store, interpolation, glyphAccess.ordered, (sid, code) => generatedFor(sid, code, defined.get(sid) ?? new Set())).builds
          : undefined;
      pinned = false;
      const hint = exportOptions.hint ?? false;
      const web = exportOptions.web ?? false;
      const summary = await backend.run(instances ? { ...request, kind, folder, instances, hint, web } : { ...request, kind, folder, hint, web });
      exporting = null;
      settleExport(summary, null);
      events.emit("export:done", summary);
      return true;
    } catch (e) {
      pinned = false;
      exporting = null;
      settleExport(null, toExportFailure(e));
      events.emit("export:failed", exportFailure!);
      return false;
    }
  }

  const familyOf = (source: string): string => {
    const family = store.get<InfoRecord>(keys.info(source))?.fields.familyName;
    return family?.t === "string" && family.v.trim() ? family.v : (store.get<ProjectRecord>(keys.project())?.name ?? "");
  };
  const refuse = (message: string): MasterResult => ({ ok: false, failure: { kind: "other", message } });

  function placeMaster(path: string, next: NewMaster): MasterResult {
    let id: string | null = null;
    activeHistory.transact({ key: "edit.addMaster", vars: { master: next.name } }, (tx) => {
      id = writeMaster(store, tx, { ...next, path });
    });
    if (id === null) return refuse(sourceId("", path));
    master.set(id);
    return { ok: true, source: id };
  }

  const masters: MasterAccess = {
    available: () => !!options.masterBackend && store.has(keys.project()),
    async add(next) {
      const backend = options.masterBackend;
      const project = store.get<ProjectRecord>(keys.project());
      const ds = store.get<DesignspaceRecord>(keys.designspace());
      const from = store.get<SourceRecord>(keys.source(next.from));
      if (!backend || !project || !ds || !from) return refuse(next.name);
      const there = masterAt(ds, next.at);
      if (there !== null) return refuse(there);
      const session = activeSession;
      try {
        const path = await backend.freePath(from.path, familyOf(next.from), next.name, project.sources.map((sid) => sourceId("", sid)));
        await settled();
        return session === activeSession ? placeMaster(path, next) : refuse(next.name);
      } catch (e) {
        return { ok: false, failure: toSaveFailure(e) };
      }
    },
    async makeVariable({ axis, here, there, name, instance }) {
      const backend = options.masterBackend;
      const session = activeSession;
      const sid = store.get<ProjectRecord>(keys.project())?.sources[0];
      const from = sid === undefined ? undefined : store.get<SourceRecord>(keys.source(sid));
      if (!backend || !session || !from || store.has(keys.designspace()) || here === there) return refuse(name);
      const family = familyOf(from.id);
      try {
        const ufo = sourceId("", from.path);
        const path = await backend.freePath(from.path, family, name, [ufo]);
        if (dirty.count() > 0 && !(await save()) && dirty.count() > 0) return { ok: false, failure: lastSaveFailure ?? { kind: "other", message: ufo } };
        const file = await backend.createDesignspace({
          ufo: from.path,
          family,
          axis: { ...axis, minimum: here, default: here, maximum: here, hidden: false, map: [] },
          source: { styleName: from.name || styleAt(axis.tag, here) || family, location: { [axis.name]: here } },
        });
        if (!(await openPath(file))) return { ok: false, failure: { kind: "other", message: lastFailure && "message" in lastFailure ? lastFailure.message : file } };
        const first = store.get<ProjectRecord>(keys.project())?.sources[0] ?? ufo;
        const placed = placeMaster(path, { from: first, name, at: { [axis.name]: there }, instance });
        if (placed.ok) await closeTab(session.id);
        return placed;
      } catch (e) {
        return { ok: false, failure: toSaveFailure(e) };
      }
    },
    remove(source) {
      const name = store.get<SourceRecord>(keys.source(source))?.name ?? source;
      let done = false;
      activeHistory.transact({ key: "edit.removeMaster", vars: { master: name } }, (tx) => {
        done = removeMaster(store, tx, source);
      });
      return done;
    },
  };

  events.on("project:opened", () => settleExport(null, null));

  const api: StudioApi = {
    version: options.version ?? "0.0.0",
    platform,
    t,
    document: store,
    get history() {
      return activeHistory;
    },
    settings,
    events,
    stage: createStage(),
    bridge: createBridge(options.bridgeBackend),
    fontScope: FONT_SCOPE,
    keys,
    glyph,
    tool,
    view,
    master,
    glyphSelection,
    glyphs: glyphAccess,
    interpolation,
    featureCode,
    fonts: createFontImport(options.fontImportBackend, (path) => api.project.openPath(path)),
    masters,
    color: createColorAccess(store),
    outlines: {
      available: () => !!options.outlineBackend,
      async importSvg(text, target) {
        const result = importSvgText(text, target);
        const backend = options.outlineBackend;
        if (!backend || result.strokePaths.length === 0) return result;
        const raw = await backend.expandStrokes(result.contours, result.strokePaths);
        return { ...result, contours: roundExpanded(raw), strokes: 0, strokePaths: [] };
      },
      async removeOverlap(contours) {
        const backend = options.outlineBackend;
        if (!backend) return null;
        const closed = contours.filter((c) => c.points.length > 2 && c.points[0].type !== "move");
        const open = contours.filter((c) => !closed.includes(c));
        if (closed.length === 0) return [...contours];
        return [...roundExpanded(await backend.expandStrokes(closed.map(explicitPoints), [])), ...open];
      },
      async combine(op, a, b) {
        const backend = options.outlineBackend;
        if (!backend) return null;
        const closed = (list: readonly Contour[]) => list.filter((c) => c.points.length > 2 && c.points[0].type !== "move").map(explicitPoints);
        const open = [...a, ...b].filter((c) => c.points[0]?.type === "move");
        return [...roundExpanded(await backend.combine(op, closed(a), closed(b))), ...open];
      },
    },
    files: {
      available: () => !!options.fileBackend,
      openText: async (title, extensions) => (options.fileBackend ? options.fileBackend.openText(title, extensions) : null),
      openBinary: async (title, extensions) => (options.fileBackend ? options.fileBackend.openBinary(title, extensions) : null),
      openBinaries: async (title, extensions) => (options.fileBackend ? options.fileBackend.openBinaries(title, extensions) : null),
      openFolderTexts: async (title, extensions) => (options.fileBackend ? options.fileBackend.openFolderTexts(title, extensions) : null),
      pickFolder: async (title) => (options.fileBackend ? options.fileBackend.pickFolder(title) : null),
      saveBinary: async (target, bytes) => (options.fileBackend ? options.fileBackend.saveBinary(target, bytes) : null),
      async writeText(path, text) {
        if (!options.fileBackend) return false;
        await options.fileBackend.writeText(path, text);
        return true;
      },
    },
    links: {
      available: () => !!options.linkBackend,
      async open(url) {
        if (!options.linkBackend || !/^https:\/\//.test(url)) return false;
        try {
          await options.linkBackend.open(url);
          return true;
        } catch {
          return false;
        }
      },
    },
    views: () => registry.list("views", api.mode()).filter((v) => !v.when || v.when(api)),
    activeView() {
      const list = api.views();
      return list.find((v) => v.id === view.get()) ?? list[0] ?? null;
    },
    panels() {
      const active = api.activeView();
      return registry
        .list("panels", api.mode())
        .filter((p) => (p.views ? !!active && p.views.includes(active.id) : active?.sharedPanels !== false) && (!p.when || p.when(api)));
    },
    canvasLayers: () => registry.list("canvasLayers", api.mode()),
    canvasTool: () => registry.list("tools", api.mode()).find((t) => t.id === tool.get())?.canvas ?? null,
    activeTool: () => registry.list("tools", api.mode()).find((t) => t.id === tool.get()) ?? null,
    settingsList: () => {
      const byId = new Map(registry.modules().map((m) => [m.id, m]));
      return registry.owned("settings", api.mode()).flatMap((o) => {
        const module = byId.get(o.moduleId);
        return o.item.internal || !module ? [] : [{ module, setting: o.item }];
      });
    },
    audit() {
      const revision = store.revision();
      if (!auditCache || auditCache.revision !== revision) auditCache = { revision, report: auditFont(store, interpolation) };
      return auditCache.report;
    },
    undoScope() {
      const ref = glyph.get();
      return ref && api.activeView()?.undoScope === "glyph" ? keys.glyph(ref.source, ref.layer, ref.glyph) : undefined;
    },
    mode: () => settings.get<Mode>("core.mode"),
    setMode(mode) {
      if (mode === api.mode()) return;
      settings.set("core.mode", mode);
      const tools = registry.list("tools", mode);
      const current = tool.get();
      if (current !== null && tools.length > 0 && !tools.some((t) => t.id === current)) tool.set(tools[0].id);
      events.emit("mode:changed", mode);
    },
    transact: (label, fn) => activeHistory.transact(label, fn, api.undoScope()),
    gesture: (label) => activeHistory.gesture(label, api.undoScope()),
    commands: {
      async execute(id, args) {
        const cmd = registry.get("commands", id);
        if (!cmd) return false;
        const owner = registry.owned("commands", api.mode()).some((o) => o.item.id === id);
        if (!owner) return false;
        if (cmd.enabled && !cmd.enabled(api)) return false;
        await cmd.run(api, args);
        return true;
      },
      isEnabled(id) {
        const cmd = registry.get("commands", id);
        return !!cmd && (!cmd.enabled || cmd.enabled(api));
      },
      shortcutLabel(id) {
        for (const [chord, command] of currentKeymap()) if (command === id) return formatChord(parseChord(chord, platform), platform);
        return null;
      },
      list() {
        const names = new Map(registry.modules().map((m) => [m.id, m.name]));
        return registry
          .owned("commands", api.mode())
          .filter((o) => o.item.palette !== false)
          .map((o) => ({ id: o.item.id, title: o.item.title, group: names.get(o.moduleId) ?? o.item.title }));
      },
    },
    exports: {
      run: runExport,
      running: () => exporting,
      result: () => exportResult,
      failure: () => exportFailure,
      dismiss: () => settleExport(null, null),
      canVariable() {
        const project = store.get<ProjectRecord>(keys.project());
        return !!project && project.format === "designspace" && project.sources.length >= 2;
      },
      canInstances() {
        const ds = store.get<DesignspaceRecord>(keys.designspace());
        return !!ds && ds.instances.length > 0 && typeof interpolation.space() !== "string";
      },
      subscribe: exportSignal.subscribe,
      version: exportSignal.version,
    },
    shortcuts: {
      list() {
        const overrides = parseOverrides(settings.get<string>("core.shortcuts"));
        const defaults = defaultChords();
        return registry.list("commands", api.mode()).filter((c) => c.palette !== false || defaults.has(c.id)).map((c) => {
          const own = defaults.get(c.id) ?? [];
          const changed = overrides.has(c.id);
          const chord = overrides.get(c.id);
          return { command: c.id, title: c.title, keys: changed ? (chord ? [chord] : []) : own, defaults: own, changed };
        });
      },
      owner: (chord) => currentKeymap().get(chord) ?? null,
      fromEvent(event) {
        const chord = chordFromEvent(event, platform);
        return chord ? chordId(chord) : null;
      },
      show: (chord) => formatChord(parseChord(chord, platform), platform),
      set(command, chord) {
        let next = bind(parseOverrides(settings.get<string>("core.shortcuts")), command, chord);
        const own = defaultChords().get(command) ?? [];
        if (own.length === 1 && own[0] === chord) next = unbind(next, command);
        settings.set("core.shortcuts", formatOverrides(next));
      },
      reset: (command) => void settings.set("core.shortcuts", formatOverrides(unbind(parseOverrides(settings.get<string>("core.shortcuts")), command))),
      resetAll: () => void settings.set("core.shortcuts", ""),
    },
    project: {
      canCreate: () => !!options.newFontBackend && !!options.projectBackend,
      async create(plan) {
        const backend = options.newFontBackend;
        if (!backend || !options.projectBackend) return false;
        const folder = await backend.pickFolder(t("newFont.pickFolder"));
        if (!folder) return false;
        let path: string;
        try {
          path = await backend.create(folder, plan);
        } catch (e) {
          lastFailure = { kind: "other", path: folder, message: e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : String(e) };
          events.emit("project:failed", lastFailure);
          return false;
        }
        return openPath(path);
      },
      current: () => store.get<ProjectRecord>(keys.project()),
      failure: () => lastFailure,
      async open(kind) {
        if (!options.projectBackend) return false;
        const path = await options.projectBackend.pick(kind);
        if (!path) return false;
        return openPath(path);
      },
      openPath,
      save,
      saving: () => saving,
      saveFailure: () => lastSaveFailure,
      unsaved: { count: dirty.count, keys: dirty.keys, has: dirty.has, subscribe: dirty.subscribe, version: dirty.version },
      recovery: () => recovered,
      restoreRecovery() {
        const payload = recovered;
        if (!payload) return false;
        recovered = null;
        activeHistory.transact({ key: "history.restore", vars: { count: payload.records.length } }, (tx) => {
          for (const [key, record] of payload.records) {
            if (record === null) tx.delete(key);
            else tx.set(key, record);
          }
        });
        events.emit("project:recovery", null);
        return true;
      },
      tabs,
      activeTab: () => activeSession?.id ?? null,
      activateTab,
      closeTab,
      reload,
      async discardRecovery() {
        const project = projectPath();
        recovered = null;
        events.emit("project:recovery", null);
        if (project) await options.recoveryBackend?.clear(project).catch(() => {});
      },
      async backups() {
        const project = projectPath();
        return project && options.backupBackend ? options.backupBackend.list(project) : [];
      },
      async restoreBackup(id) {
        const project = projectPath();
        const tab = activeSession;
        if (!project || !tab || !options.backupBackend) return false;
        await options.backupBackend.restore(project, id);
        await options.recoveryBackend?.clear(project).catch(() => {});
        return reload(tab.id);
      },
    },
  };

  return {
    api,
    registry,
    store,
    get history() {
      return activeHistory;
    },
    settings,
    install(modules) {
      for (const m of modules) {
        registry.register(m);
        settings.define((m.contributes?.settings ?? []).map((s) => ({ id: s.id, type: s.type, default: s.default, options: s.options, min: s.min, max: s.max, session: s.session })));
        m.activate?.(api);
      }
    },
    dispatchKey(event, beforeRun) {
      const chord = chordFromEvent(event, platform);
      if (!chord) return false;
      const command = currentKeymap().get(chordId(chord));
      if (!command) return false;
      beforeRun?.();
      if (!api.commands.isEnabled(command)) return false;
      void api.commands.execute(command);
      return true;
    },
  };
}
