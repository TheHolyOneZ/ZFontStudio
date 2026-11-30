import type { PlistDict, PlistValue } from "./document/model.ts";

export type ExportJob = "ttf" | "otf" | "woff2" | "variable" | "variableWoff2" | "instancesTtf" | "instancesOtf";
export type JobKind = "staticTtf" | "staticOtf" | "variable" | "instancesTtf" | "instancesOtf";

export const EXPORT_JOBS: readonly ExportJob[] = ["ttf", "otf", "woff2", "variable", "variableWoff2", "instancesTtf", "instancesOtf"];

export const PROFILES_KEY = "com.zfontstudio.exportProfiles";

export interface ExportProfile {
  readonly name: string;
  readonly jobs: readonly ExportJob[];
  readonly hint: boolean;
  readonly folder: string | null;
}

export function jobRequest(job: ExportJob): { kind: JobKind; web: boolean } {
  switch (job) {
    case "ttf":
      return { kind: "staticTtf", web: false };
    case "otf":
      return { kind: "staticOtf", web: false };
    case "woff2":
      return { kind: "staticTtf", web: true };
    case "variable":
      return { kind: "variable", web: false };
    case "variableWoff2":
      return { kind: "variable", web: true };
    case "instancesTtf":
      return { kind: "instancesTtf", web: false };
    case "instancesOtf":
      return { kind: "instancesOtf", web: false };
  }
}

const MASTER_OF: Partial<Record<ExportJob, ExportJob>> = { instancesTtf: "ttf", instancesOtf: "otf" };

export function jobFolder(jobs: readonly ExportJob[], job: ExportJob, folder: string): string {
  const master = MASTER_OF[job];
  if (!master || !jobs.includes(master)) return folder;
  const sep = folder.includes("\\") && !folder.includes("/") ? "\\" : "/";
  return folder.endsWith(sep) ? `${folder}instances` : `${folder}${sep}instances`;
}

const isJob = (v: string): v is ExportJob => (EXPORT_JOBS as readonly string[]).includes(v);

export function readProfiles(lib: PlistDict): ExportProfile[] {
  const raw = lib[PROFILES_KEY];
  if (raw?.t !== "array") return [];
  const out: ExportProfile[] = [];
  for (const item of raw.v) {
    if (item.t !== "dict") continue;
    const name = item.v.name?.t === "string" ? item.v.name.v.trim() : "";
    if (!name || out.some((p) => p.name === name)) continue;
    const list = item.v.jobs?.t === "array" ? item.v.jobs.v : [];
    const jobs = EXPORT_JOBS.filter((j) => list.some((v) => v.t === "string" && v.v === j));
    const hint = item.v.hint?.t === "bool" ? item.v.hint.v : true;
    const folder = item.v.folder?.t === "string" && item.v.folder.v ? item.v.folder.v : null;
    out.push({ name, jobs, hint, folder });
  }
  return out;
}

export function writeProfiles(lib: PlistDict, profiles: readonly ExportProfile[]): PlistDict {
  const next: Record<string, PlistValue> = { ...lib };
  if (profiles.length === 0) {
    delete next[PROFILES_KEY];
    return next;
  }
  next[PROFILES_KEY] = {
    t: "array",
    v: profiles.map((p) => {
      const d: Record<string, PlistValue> = {
        name: { t: "string", v: p.name },
        jobs: { t: "array", v: EXPORT_JOBS.filter((j) => p.jobs.includes(j)).map((v) => ({ t: "string", v })) },
        hint: { t: "bool", v: p.hint },
      };
      if (p.folder) d.folder = { t: "string", v: p.folder };
      return { t: "dict", v: d };
    }),
  };
  return next;
}

export function cleanJobs(jobs: readonly string[]): ExportJob[] {
  return EXPORT_JOBS.filter((j) => jobs.some((v) => isJob(v) && v === j));
}

export function uniqueName(wanted: string, taken: readonly string[]): string {
  const base = wanted.trim() || "Profile";
  if (!taken.includes(base)) return base;
  for (let n = 2; ; n++) {
    const name = `${base} ${n}`;
    if (!taken.includes(name)) return name;
  }
}
