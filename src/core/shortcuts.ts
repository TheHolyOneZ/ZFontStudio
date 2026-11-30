import type { Platform } from "./platform.ts";

export interface Chord {
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
  key: string;
}

export interface KeyEventLike {
  key: string;
  code?: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

const NAMED: Record<string, string> = {
  esc: "escape",
  escape: "escape",
  enter: "enter",
  return: "enter",
  space: "space",
  " ": "space",
  tab: "tab",
  backspace: "backspace",
  delete: "delete",
  del: "delete",
  up: "arrowup",
  down: "arrowdown",
  left: "arrowleft",
  right: "arrowright",
  arrowup: "arrowup",
  arrowdown: "arrowdown",
  arrowleft: "arrowleft",
  arrowright: "arrowright",
  plus: "+",
  minus: "-",
};

const MODIFIER_KEYS = new Set(["control", "shift", "alt", "meta", "os", "altgraph"]);

function normalizeKey(raw: string): string {
  const lower = raw.toLowerCase();
  return NAMED[lower] ?? lower;
}

export function parseChord(spec: string, platform: Platform): Chord {
  const parts = spec.split("+").map((p) => p.trim()).filter((p) => p.length > 0);
  if (spec.endsWith("++")) parts.push("+");
  const chord: Chord = { ctrl: false, alt: false, shift: false, meta: false, key: "" };
  for (const part of parts) {
    const p = part.toLowerCase();
    if (p === "mod") {
      if (platform === "mac") chord.meta = true;
      else chord.ctrl = true;
    } else if (p === "ctrl" || p === "control") chord.ctrl = true;
    else if (p === "alt" || p === "option") chord.alt = true;
    else if (p === "shift") chord.shift = true;
    else if (p === "meta" || p === "cmd" || p === "command" || p === "super") chord.meta = true;
    else if (chord.key) throw new Error(`Shortcut "${spec}" names more than one key`);
    else chord.key = normalizeKey(part);
  }
  if (!chord.key) throw new Error(`Shortcut "${spec}" has no key`);
  return chord;
}

export function chordId(chord: Chord): string {
  return `${chord.ctrl ? "ctrl+" : ""}${chord.alt ? "alt+" : ""}${chord.shift ? "shift+" : ""}${chord.meta ? "meta+" : ""}${chord.key}`;
}

export function chordFromEvent(e: KeyEventLike, platform: Platform): Chord | null {
  const lower = e.key.toLowerCase();
  if (MODIFIER_KEYS.has(lower)) return null;
  let key = normalizeKey(e.key);
  if (e.code && /^Key[A-Z]$/.test(e.code) && (e.altKey && platform === "mac")) key = e.code.slice(3).toLowerCase();
  if (e.code && /^Digit[0-9]$/.test(e.code) && e.shiftKey) key = e.code.slice(5);
  return { ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, meta: e.metaKey, key };
}

const MAC_SYMBOLS: Record<string, string> = {
  arrowup: "↑",
  arrowdown: "↓",
  arrowleft: "←",
  arrowright: "→",
  enter: "↩",
  escape: "⎋",
  backspace: "⌫",
  delete: "⌦",
  tab: "⇥",
  space: "Space",
};

const NAMES: Record<string, string> = {
  arrowup: "Up",
  arrowdown: "Down",
  arrowleft: "Left",
  arrowright: "Right",
  enter: "Enter",
  escape: "Esc",
  backspace: "Backspace",
  delete: "Delete",
  tab: "Tab",
  space: "Space",
};

export function formatChord(chord: Chord, platform: Platform): string {
  const key = chord.key.length === 1 ? chord.key.toUpperCase() : platform === "mac" ? (MAC_SYMBOLS[chord.key] ?? chord.key) : (NAMES[chord.key] ?? chord.key);
  if (platform === "mac") {
    return `${chord.ctrl ? "⌃" : ""}${chord.alt ? "⌥" : ""}${chord.shift ? "⇧" : ""}${chord.meta ? "⌘" : ""}${key}`;
  }
  const parts: string[] = [];
  if (chord.ctrl) parts.push("Ctrl");
  if (chord.alt) parts.push("Alt");
  if (chord.shift) parts.push("Shift");
  if (chord.meta) parts.push(platform === "windows" ? "Win" : "Super");
  parts.push(key);
  return parts.join("+");
}

const FIELD_KEYS = new Set(["z", "y", "a", "c", "x", "v", "arrowleft", "arrowright", "arrowup", "arrowdown", "backspace", "delete", "home", "end"]);

export function leaveToField(e: KeyEventLike, platform: Platform): boolean {
  if (!e.ctrlKey && !e.metaKey) return true;
  if (e.ctrlKey && e.altKey && !e.metaKey) return true;
  if (platform === "mac" && e.ctrlKey && !e.metaKey) return true;
  return FIELD_KEYS.has(e.key.toLowerCase());
}
