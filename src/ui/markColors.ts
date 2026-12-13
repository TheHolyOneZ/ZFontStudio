export const MARK_COLORS = [
  { id: "red", value: "0.95,0.33,0.33,1" },
  { id: "orange", value: "0.97,0.6,0.25,1" },
  { id: "yellow", value: "0.96,0.83,0.27,1" },
  { id: "green", value: "0.4,0.8,0.42,1" },
  { id: "teal", value: "0.25,0.75,0.75,1" },
  { id: "blue", value: "0.33,0.55,0.95,1" },
  { id: "purple", value: "0.65,0.45,0.9,1" },
  { id: "gray", value: "0.6,0.6,0.6,1" },
] as const;

export type MarkColorId = (typeof MARK_COLORS)[number]["id"];

export function markColorId(value: string | null): MarkColorId | null {
  return MARK_COLORS.find((c) => c.value === value)?.id ?? null;
}

export function nearestMarkColor(rgba: readonly [number, number, number, number]): MarkColorId {
  const [r, g, b] = rgba;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max - min < 0.12) return "gray";
  const d = max - min;
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  if (h < 18 || h >= 330) return "red";
  if (h < 45) return "orange";
  if (h < 70) return "yellow";
  if (h < 160) return "green";
  if (h < 200) return "teal";
  if (h < 255) return "blue";
  return "purple";
}

export function hexColor(rgba: readonly [number, number, number, number]): string {
  return `#${rgba
    .slice(0, 3)
    .map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()}`;
}

export function distinctLabels(entries: readonly { readonly label: string; readonly detail: string }[]): string[] {
  const counts = new Map<string, number>();
  for (const e of entries) counts.set(e.label, (counts.get(e.label) ?? 0) + 1);
  return entries.map((e) => ((counts.get(e.label) ?? 0) > 1 && e.detail ? `${e.label} ${e.detail}` : e.label));
}
