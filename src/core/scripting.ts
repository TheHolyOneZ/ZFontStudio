import type { Anchor, Component, Contour, GlyphRecord, PlistDict, PlistValue, Transform } from "./document/model.ts";
import { glyphBounds, type Box } from "./outline.ts";

export interface ScriptMasterInput {
  readonly id: string;
  readonly name: string;
  readonly info: PlistDict;
  readonly glyphs: readonly GlyphRecord[];
  readonly order: readonly string[];
  readonly kerning: readonly (readonly [string, string, number])[];
  readonly groups: readonly (readonly [string, readonly string[]])[];
}

export interface ScriptInput {
  readonly masters: readonly ScriptMasterInput[];
  readonly current: string;
  readonly selection: readonly string[];
  readonly glyph: string | null;
}

export interface ScriptGlyphChange {
  readonly source: string;
  readonly name: string;
  readonly record: GlyphRecord | null;
}

export interface ScriptOutput {
  readonly ok: boolean;
  readonly output: readonly string[];
  readonly error?: { readonly message: string; readonly line?: number };
  readonly glyphs: readonly ScriptGlyphChange[];
  readonly info: readonly { readonly source: string; readonly key: string; readonly value: PlistValue | null }[];
  readonly kerning: readonly { readonly source: string; readonly first: string; readonly second: string; readonly value: number | null }[];
  readonly groups: readonly { readonly source: string; readonly name: string; readonly members: readonly string[] | null }[];
  readonly added: readonly { readonly source: string; readonly name: string }[];
  readonly commands: readonly string[];
}

export class ScriptError extends Error {}

const clean = (v: number) => {
  if (!Number.isFinite(v)) throw new ScriptError(`${v} is not a coordinate`);
  const r = Math.round(v);
  if (Math.abs(v - r) < 1e-6) return Object.is(r, -0) ? 0 : r;
  return Math.round(v * 1e4) / 1e4;
};

function toJs(v: PlistValue): unknown {
  switch (v.t) {
    case "array":
      return v.v.map(toJs);
    case "dict":
      return Object.fromEntries(Object.entries(v.v).map(([k, x]) => [k, toJs(x)]));
    default:
      return v.v;
  }
}

function toPlist(v: unknown, path: string): PlistValue {
  if (typeof v === "string") return { t: "string", v };
  if (typeof v === "boolean") return { t: "bool", v };
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new ScriptError(`${path} must be a finite number`);
    return Number.isInteger(v) ? { t: "integer", v } : { t: "real", v };
  }
  if (Array.isArray(v)) return { t: "array", v: v.map((x, i) => toPlist(x, `${path}[${i}]`)) };
  if (v && typeof v === "object") return { t: "dict", v: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toPlist(x, `${path}.${k}`)])) };
  throw new ScriptError(`${path} cannot hold ${v === null ? "null" : typeof v}`);
}

const CATEGORIES: readonly [string, RegExp][] = [
  ["uppercase", /\p{Lu}|\p{Lt}/u],
  ["lowercase", /\p{Ll}/u],
  ["letter", /\p{L}/u],
  ["figure", /\p{N}/u],
  ["mark", /\p{M}/u],
  ["space", /\p{Zs}/u],
  ["punctuation", /\p{P}/u],
  ["symbol", /\p{S}/u],
];

export function categoryOf(unicode: number | null): string {
  if (unicode === null) return "unencoded";
  const ch = String.fromCodePoint(unicode);
  for (const [name, re] of CATEGORIES) if (re.test(ch)) return name;
  return "other";
}

const clone = <T>(v: T): T => structuredClone(v);

interface Host {
  readonly master: ScriptMaster;
  touch(glyph: ScriptGlyph): void;
}

type WorkRecord = Omit<GlyphRecord, "contours" | "components" | "anchors" | "unicodes" | "note"> & { contours: Contour[]; components: Component[]; anchors: Anchor[]; unicodes: number[]; note?: string };

export class ScriptGlyph {
  #r: WorkRecord;
  readonly #host: Host;

  constructor(record: GlyphRecord, host: Host) {
    this.#r = clone(record) as WorkRecord;
    this.#host = host;
  }

  #mutate() {
    this.#host.touch(this);
  }

  get name(): string {
    return this.#r.name;
  }

  get master(): ScriptMaster {
    return this.#host.master;
  }

  get unicodes(): number[] {
    this.#mutate();
    return this.#r.unicodes;
  }

  set unicodes(v: number[]) {
    if (!Array.isArray(v) || v.some((u) => !Number.isInteger(u) || u < 0 || u > 0x10ffff)) throw new ScriptError(`unicodes of ${this.name} must be a list of code points`);
    this.#mutate();
    this.#r.unicodes = [...v];
  }

  get unicode(): number | null {
    return this.#r.unicodes[0] ?? null;
  }

  set unicode(v: number | null) {
    this.unicodes = v === null ? [] : [v, ...this.#r.unicodes.filter((u) => u !== v).slice(1)];
  }

  get char(): string {
    const u = this.unicode;
    return u === null ? "" : String.fromCodePoint(u);
  }

  get category(): string {
    return categoryOf(this.unicode);
  }

  get isUppercase(): boolean {
    return this.category === "uppercase";
  }

  get isLowercase(): boolean {
    return this.category === "lowercase";
  }

  get width(): number {
    return this.#r.width;
  }

  set width(v: number) {
    this.#mutate();
    this.#r = { ...this.#r, width: clean(v) };
  }

  get contours(): Contour[] {
    this.#mutate();
    return this.#r.contours;
  }

  set contours(v: Contour[]) {
    this.#mutate();
    this.#r.contours = clone(v);
  }

  get components(): Component[] {
    this.#mutate();
    return this.#r.components;
  }

  set components(v: Component[]) {
    this.#mutate();
    this.#r.components = clone(v);
  }

  get anchors(): Anchor[] {
    this.#mutate();
    return this.#r.anchors;
  }

  set anchors(v: Anchor[]) {
    this.#mutate();
    this.#r.anchors = clone(v);
  }

  get note(): string {
    return this.#r.note ?? "";
  }

  set note(v: string) {
    this.#mutate();
    const next: WorkRecord = { ...this.#r };
    if (v) next.note = String(v);
    else delete next.note;
    this.#r = next;
  }

  get markColor(): string | null {
    const v = this.#r.lib["public.markColor"];
    return v?.t === "string" ? v.v : null;
  }

  set markColor(v: string | null) {
    this.#mutate();
    const lib = { ...this.#r.lib };
    if (v === null) delete lib["public.markColor"];
    else lib["public.markColor"] = { t: "string", v: String(v) };
    this.#r = { ...this.#r, lib };
  }

  get bounds(): Box | null {
    return glyphBounds(this.#r, (n) => this.#host.master.recordOf(n));
  }

  get leftMargin(): number | null {
    const b = this.bounds;
    return b ? clean(b.xMin) : null;
  }

  set leftMargin(v: number | null) {
    const current = this.leftMargin;
    if (current === null || v === null) return;
    const delta = v - current;
    this.move(delta, 0);
    this.width = this.#r.width + delta;
  }

  get rightMargin(): number | null {
    const b = this.bounds;
    return b ? clean(this.#r.width - b.xMax) : null;
  }

  set rightMargin(v: number | null) {
    const current = this.rightMargin;
    if (current === null || v === null) return;
    this.width = this.#r.width + (v - current);
  }

  get isEmpty(): boolean {
    return this.#r.contours.length === 0 && this.#r.components.length === 0;
  }

  move(dx: number, dy = 0): this {
    this.transform([1, 0, 0, 1, dx, dy]);
    return this;
  }

  scale(sx: number, sy = sx, origin: readonly [number, number] = [0, 0]): this {
    const [ox, oy] = origin;
    this.transform([sx, 0, 0, sy, ox - sx * ox, oy - sy * oy]);
    return this;
  }

  transform(m: Transform): this {
    const [a, b, c, d, e, f] = m;
    const map = (x: number, y: number): [number, number] => [a * x + c * y + e, b * x + d * y + f];
    this.#mutate();
    this.#r.contours = this.#r.contours.map((ct) => ({ ...ct, points: ct.points.map((p) => {
      const [x, y] = map(p.x, p.y);
      return { ...p, x, y };
    }) }));
    this.#r.components = this.#r.components.map((comp) => {
      const [ca, cb, cc, cd, ce, cf] = comp.transform;
      return { ...comp, transform: [a * ca + c * cb, b * ca + d * cb, a * cc + c * cd, b * cc + d * cd, a * ce + c * cf + e, b * ce + d * cf + f] as Transform };
    });
    this.#r.anchors = this.#r.anchors.map((an) => {
      const [x, y] = map(an.x, an.y);
      return { ...an, x, y };
    });
    return this;
  }

  clear(): this {
    this.#mutate();
    this.#r.contours = [];
    this.#r.components = [];
    return this;
  }

  addComponent(base: string, dx = 0, dy = 0): this {
    this.#mutate();
    this.#r.components.push({ base: String(base), transform: [1, 0, 0, 1, dx, dy] });
    return this;
  }

  addAnchor(name: string, x: number, y: number): this {
    this.#mutate();
    this.#r.anchors.push({ name: String(name), x, y });
    return this;
  }

  rect(x: number, y: number, w: number, h: number): this {
    this.#mutate();
    const pts: [number, number][] = [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ];
    this.#r.contours.push({ points: pts.map(([px, py]) => ({ x: px, y: py, type: "line" as const, smooth: false })) });
    return this;
  }

  toString(): string {
    return `<glyph ${this.name}>`;
  }

  record(): GlyphRecord {
    const r = this.#r;
    const point = (p: Contour["points"][number]) => ({ ...p, x: clean(p.x), y: clean(p.y) });
    return {
      ...r,
      width: clean(r.width),
      unicodes: [...r.unicodes],
      contours: r.contours.map((c) => ({ ...c, points: c.points.map(point) })),
      components: r.components.map((c) => ({ ...c, transform: c.transform.map(clean) as unknown as Transform })),
      anchors: r.anchors.map((a) => ({ ...a, x: clean(a.x), y: clean(a.y) })),
    };
  }
}

export class ScriptMaster {
  readonly id: string;
  readonly name: string;
  readonly info: Record<string, unknown>;
  readonly #glyphs = new Map<string, ScriptGlyph>();
  readonly #originals = new Map<string, GlyphRecord>();
  readonly #order: string[];
  readonly #touched: Set<ScriptGlyph>;
  readonly #added = new Set<string>();
  readonly #removed = new Set<string>();
  readonly #kerning = new Map<string, number>();
  readonly #groups = new Map<string, string[]>();
  readonly #input: ScriptMasterInput;
  masters: readonly ScriptMaster[] = [];

  constructor(input: ScriptMasterInput, touched: Set<ScriptGlyph>) {
    this.#input = input;
    this.id = input.id;
    this.name = input.name;
    this.info = Object.fromEntries(Object.entries(input.info).map(([k, v]) => [k, toJs(v)]));
    this.#touched = touched;
    const host: Host = { master: this, touch: (g) => this.#touched.add(g) };
    for (const g of input.glyphs) {
      this.#originals.set(g.name, g);
      this.#glyphs.set(g.name, new ScriptGlyph(g, host));
    }
    const known = new Set(input.order.filter((n) => this.#glyphs.has(n)));
    this.#order = [...known, ...input.glyphs.map((g) => g.name).filter((n) => !known.has(n))];
    for (const [a, b, v] of input.kerning) this.#kerning.set(`${a}\u0000${b}`, v);
    for (const [n, m] of input.groups) this.#groups.set(n, [...m]);
  }

  recordOf(name: string): GlyphRecord | undefined {
    const g = this.#glyphs.get(name);
    return g ? g.record() : undefined;
  }

  get glyphs(): ScriptGlyph[] {
    return this.#order.flatMap((n) => {
      const g = this.#glyphs.get(n);
      return g ? [g] : [];
    });
  }

  glyph(name: string): ScriptGlyph | null {
    return this.#glyphs.get(name) ?? null;
  }

  has(name: string): boolean {
    return this.#glyphs.has(name);
  }

  newGlyph(name: string, options: { unicode?: number; width?: number } = {}): ScriptGlyph {
    const n = String(name);
    if (!/^[A-Za-z_.][A-Za-z0-9_.-]*$/.test(n)) throw new ScriptError(`${JSON.stringify(n)} is not a usable glyph name`);
    if (this.#glyphs.has(n)) throw new ScriptError(`${n} already exists in ${this.name}`);
    const record: GlyphRecord = { kind: "glyph", name: n, width: options.width ?? 500, height: 0, unicodes: options.unicode === undefined ? [] : [options.unicode], contours: [], components: [], anchors: [], guidelines: [], lib: {} };
    const g = new ScriptGlyph(record, { master: this, touch: (x) => this.#touched.add(x) });
    this.#glyphs.set(n, g);
    this.#order.push(n);
    this.#removed.delete(n);
    this.#added.add(n);
    this.#touched.add(g);
    return g;
  }

  removeGlyph(name: string): boolean {
    const g = this.#glyphs.get(name);
    if (!g) return false;
    this.#glyphs.delete(name);
    const i = this.#order.indexOf(name);
    if (i >= 0) this.#order.splice(i, 1);
    if (this.#added.has(name)) this.#added.delete(name);
    else this.#removed.add(name);
    this.#touched.delete(g);
    return true;
  }

  get kerning() {
    const map = this.#kerning;
    return {
      get: (first: string, second: string): number | null => map.get(`${first}\u0000${second}`) ?? null,
      set: (first: string, second: string, value: number) => {
        if (!Number.isFinite(value)) throw new ScriptError("a kerning value must be a number");
        map.set(`${first}\u0000${second}`, Math.round(value));
      },
      remove: (first: string, second: string) => map.delete(`${first}\u0000${second}`),
      pairs: (): [string, string, number][] => [...map.entries()].map(([k, v]) => {
        const [a, b] = k.split("\u0000");
        return [a, b, v];
      }),
    };
  }

  get groups() {
    const map = this.#groups;
    return {
      get: (name: string): string[] | null => (map.has(name) ? [...map.get(name)!] : null),
      set: (name: string, members: string[]) => {
        if (!Array.isArray(members)) throw new ScriptError("group members must be a list of glyph names");
        map.set(String(name), members.map(String));
      },
      remove: (name: string) => map.delete(name),
      names: (): string[] => [...map.keys()],
    };
  }

  collect(touched: ReadonlySet<ScriptGlyph>) {
    const glyphs: ScriptGlyphChange[] = [];
    for (const g of this.#glyphs.values()) {
      if (!touched.has(g)) continue;
      const record = g.record();
      const original = this.#originals.get(g.name);
      if (!original || JSON.stringify(original) !== JSON.stringify(record)) glyphs.push({ source: this.id, name: g.name, record });
    }
    for (const name of this.#removed) glyphs.push({ source: this.id, name, record: null });
    const info: { source: string; key: string; value: PlistValue | null }[] = [];
    const keysSeen = new Set([...Object.keys(this.#input.info), ...Object.keys(this.info)]);
    for (const key of keysSeen) {
      const before = this.#input.info[key];
      const now = this.info[key];
      if (now === undefined || now === null) {
        if (before !== undefined) info.push({ source: this.id, key, value: null });
        continue;
      }
      const value = toPlist(now, `font.info.${key}`);
      if (!before || JSON.stringify(toJs(before)) !== JSON.stringify(toJs(value))) info.push({ source: this.id, key, value });
    }
    const kerning: { source: string; first: string; second: string; value: number | null }[] = [];
    const beforeKern = new Map<string, number>(this.#input.kerning.map(([a, b, v]) => [`${a}\u0000${b}`, v]));
    for (const [k, v] of this.#kerning) if (beforeKern.get(k) !== v) {
      const [first, second] = k.split("\u0000");
      kerning.push({ source: this.id, first, second, value: v });
    }
    for (const k of beforeKern.keys()) if (!this.#kerning.has(k)) {
      const [first, second] = k.split("\u0000");
      kerning.push({ source: this.id, first, second, value: null });
    }
    const groups: { source: string; name: string; members: string[] | null }[] = [];
    const beforeGroups = new Map(this.#input.groups.map(([n, m]) => [n, m] as const));
    for (const [n, m] of this.#groups) if (JSON.stringify(beforeGroups.get(n)) !== JSON.stringify(m)) groups.push({ source: this.id, name: n, members: m });
    for (const n of beforeGroups.keys()) if (!this.#groups.has(n)) groups.push({ source: this.id, name: n, members: null });
    const added = [...this.#added].filter((n) => this.#glyphs.has(n)).map((name) => ({ source: this.id, name }));
    return { glyphs, info, kerning, groups, added };
  }
}

const SOURCE = "zfontstudio-script.js";
const PARAMS = ["font", "masters", "selection", "glyph", "print", "run"] as const;
const wrap = (code: string) => `"use strict";\n${code}\n//# sourceURL=${SOURCE}`;

function rawLine(error: unknown): number | undefined {
  const stack = error instanceof Error ? (error.stack ?? "") : "";
  const m = new RegExp(`${SOURCE.replace(/[.]/g, "\\.")}:(\\d+)(?::\\d+)?`).exec(stack) ?? /<anonymous>:(\d+):\d+/.exec(stack);
  if (m) return Number(m[1]);
  const line = (error as { line?: unknown; lineNumber?: unknown } | null)?.line ?? (error as { lineNumber?: unknown } | null)?.lineNumber;
  return typeof line === "number" && !(error instanceof ScriptError) ? line : undefined;
}

let probe: number | null | undefined;

function errorLine(error: unknown): number | undefined {
  if (probe === undefined) {
    try {
      new Function(...PARAMS, wrap("throw new Error()"))();
      probe = null;
    } catch (e) {
      probe = rawLine(e) ?? null;
    }
  }
  const raw = rawLine(error);
  if (raw === undefined || probe === null) return undefined;
  const line = raw - probe + 1;
  return line > 0 ? line : undefined;
}

export function runScript(code: string, input: ScriptInput): ScriptOutput {
  const output: string[] = [];
  const commands: string[] = [];
  const touched = new Set<ScriptGlyph>();
  const masters = input.masters.map((m) => new ScriptMaster(m, touched));
  for (const m of masters) m.masters = masters;
  const font = masters.find((m) => m.id === input.current) ?? masters[0];
  const format = (v: unknown): string => {
    if (typeof v === "string") return v;
    if (v instanceof ScriptGlyph) return v.toString();
    try {
      return JSON.stringify(v, (_k, x) => (x instanceof ScriptGlyph ? x.toString() : x)) ?? String(v);
    } catch {
      return String(v);
    }
  };
  const print = (...args: unknown[]) => {
    if (output.length < 2000) output.push(args.map(format).join(" "));
  };
  const run = (id: string) => {
    commands.push(String(id));
  };
  const selection = font ? input.selection.flatMap((n) => font.glyph(n) ?? []) : [];
  const glyph = font && input.glyph ? font.glyph(input.glyph) : null;
  const empty = { glyphs: [], info: [], kerning: [], groups: [], added: [], commands: [] };
  try {
    const fn = new Function(...PARAMS, wrap(code));
    fn(font, masters, selection, glyph, print, run);
  } catch (error) {
    const message = error instanceof Error ? `${error.name === "Error" || error instanceof ScriptError ? "" : `${error.name}: `}${error.message}` : String(error);
    return { ok: false, output, error: { message, line: errorLine(error) }, ...empty };
  }
  try {
    const parts = masters.map((m) => m.collect(touched));
    return {
      ok: true,
      output,
      glyphs: parts.flatMap((p) => p.glyphs),
      info: parts.flatMap((p) => p.info),
      kerning: parts.flatMap((p) => p.kerning),
      groups: parts.flatMap((p) => p.groups),
      added: parts.flatMap((p) => p.added),
      commands,
    };
  } catch (error) {
    return { ok: false, output, error: { message: error instanceof Error ? error.message : String(error) }, ...empty };
  }
}
