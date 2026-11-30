import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { gsap } from "gsap";
import { DrawSVGPlugin } from "gsap/DrawSVGPlugin";
import { CircleX, Info, TriangleAlert } from "lucide-react";
import type { AuditFinding, AuditReport, SlotProps, StudioApi } from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { GlyphThumb } from "../../ui/GlyphThumb.tsx";
import { reducedMotion, useIndicator } from "../../ui/motion.ts";
import { byArea, type Filter } from "./areas.ts";
import { findingText, sourceName } from "./text.ts";
import "./report.css";

const GLYPH_VIEW = "glyphs.editor";
const INFO_VIEW = "fontinfo.view";
const INFO_CODES = new Set(["noFamily", "noStyle", "badUpm", "badVertical", "clipped", "axisRange", "axisPositive", "axisTag", "noDefaultMaster", "duplicateMaster", "duplicateInstance", "noRegular", "defaultName"]);
const CHIPS = 18;

gsap.registerPlugin(DrawSVGPlugin);

export function openGlyph(api: StudioApi, source: string | undefined, glyph: string) {
  const sid = source ?? api.master.get() ?? api.project.current()?.sources[0];
  if (!sid) return;
  const layer = api.glyphs.defaultLayer(sid);
  if (!layer) return;
  api.master.set(sid);
  api.glyph.set({ source: sid, layer, glyph });
  api.view.set(GLYPH_VIEW);
}

export function useReport(api: StudioApi, delay: number): AuditReport | null {
  const revision = useSyncExternalStore(api.document.subscribe, api.document.revision);
  const [report, setReport] = useState<AuditReport | null>(null);
  useEffect(() => {
    if (!api.project.current()) {
      setReport(null);
      return;
    }
    const timer = setTimeout(() => setReport(api.audit()), report ? delay : 0);
    return () => clearTimeout(timer);
  }, [revision]);
  return report;
}

interface Grouped {
  readonly finding: AuditFinding;
  readonly sources: readonly string[];
}

export function groupFindings(findings: readonly AuditFinding[]): Grouped[] {
  const out: { finding: AuditFinding; sources: string[]; key: string }[] = [];
  for (const f of findings) {
    const key = `${f.code}\u0000${JSON.stringify(f.vars)}\u0000${(f.glyphs ?? []).join("\u0000")}`;
    const hit = f.source !== undefined ? out.find((o) => o.key === key) : undefined;
    if (hit && f.source) hit.sources.push(f.source);
    else out.push({ finding: f, sources: f.source ? [f.source] : [], key });
  }
  return out;
}

const ICONS = { error: CircleX, warning: TriangleAlert, note: Info } as const;

function Finding({ api, f, sources, many }: { api: StudioApi; f: AuditFinding; sources: readonly string[]; many: boolean }) {
  const [open, setOpen] = useState(false);
  const glyphs = f.glyphs ?? [];
  const shown = open ? glyphs : glyphs.slice(0, CHIPS);
  const Icon = ICONS[f.severity];
  const thumbSource = f.source ?? sources[0] ?? api.master.get() ?? api.project.current()?.sources[0];
  return (
    <li className="rp-item" data-severity={f.severity}>
      <span className="rp-icon" title={api.t(`check.section.${f.severity}`)}>
        <Icon size={15} strokeWidth={1.75} aria-label={api.t(`check.section.${f.severity}`)} />
      </span>
      <div className="rp-body">
        <div className="rp-line">
          <p className="rp-text">{findingText(api, f)}</p>
          {many && sources.length === 1 && <span className="rp-source">{sourceName(api, sources[0])}</span>}
          {many && sources.length > 1 && (
            <span className="rp-source" title={sources.map((s) => sourceName(api, s)).join(", ")}>
              {api.t("check.masters", { count: sources.length })}
            </span>
          )}
          {INFO_CODES.has(f.code) && (
            <Button className="rp-action" onClick={() => api.view.set(INFO_VIEW)}>
              {api.t("check.openInfo")}
            </Button>
          )}
        </div>
        {glyphs.length > 0 && thumbSource && (
          <ul className="rp-glyphs">
            {shown.map((g) => (
              <li key={g}>
                <button type="button" className="rp-glyph" title={api.t("check.openGlyph", { name: g })} onClick={() => openGlyph(api, f.source, g)}>
                  <GlyphThumb api={api} source={thumbSource} name={g} size={52} className="rp-thumb" />
                  <span className="rp-glyph-name">{g}</span>
                </button>
              </li>
            ))}
            {glyphs.length > CHIPS && (
              <li>
                <button type="button" className="rp-more" onClick={() => setOpen(!open)}>
                  {open ? api.t("check.less") : api.t("check.more", { count: glyphs.length - CHIPS })}
                </button>
              </li>
            )}
          </ul>
        )}
      </div>
    </li>
  );
}

function Clean({ api, glyphs }: { api: StudioApi; glyphs: number }) {
  const art = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    if (!art.current || reducedMotion()) return;
    const ctx = gsap.context(() => {
      gsap
        .timeline({ defaults: { ease: "power2.inOut" } })
        .fromTo(".rp-clean-ring", { drawSVG: "0%" }, { drawSVG: "100%", duration: 0.9 }, 0)
        .fromTo(".rp-clean-node", { scale: 0, transformOrigin: "50% 50%" }, { scale: 1, duration: 0.3, ease: "back.out(2.2)", stagger: 0.08 }, 0.35)
        .fromTo(".rp-clean-tick", { drawSVG: "0%" }, { drawSVG: "100%", duration: 0.45, ease: "power3.out" }, 0.75);
    }, art);
    return () => ctx.revert();
  }, []);
  return (
    <div className="rp-clean">
      <svg ref={art} className="rp-clean-art" viewBox="0 0 120 120" aria-hidden="true">
        <circle className="rp-clean-ring" cx={60} cy={60} r={44} />
        {[
          [60, 16],
          [104, 60],
          [60, 104],
          [16, 60],
        ].map(([x, y]) => (
          <rect key={`${x}-${y}`} className="rp-clean-node" x={x - 4} y={y - 4} width={8} height={8} />
        ))}
        <path className="rp-clean-tick" d="M42 61 L55 74 L80 46" />
      </svg>
      <p className="rp-clean-text">{api.t("check.clean", { count: glyphs })}</p>
    </div>
  );
}

export function ReportView({ api }: SlotProps) {
  const report = useReport(api, 400);
  const [filter, setFilter] = useState<Filter>("all");
  const tabs = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useIndicator(tabs, '.rp-filter[aria-checked="true"]', `${filter}-${report ? 1 : 0}`);
  useLayoutEffect(() => {
    if (!list.current || reducedMotion()) return;
    const tween = gsap.fromTo(list.current.querySelectorAll(".rp-area"), { autoAlpha: 0, y: 8 }, { autoAlpha: 1, y: 0, duration: 0.35, ease: "power3.out", stagger: 0.04, clearProps: "opacity,visibility,transform" });
    return () => {
      tween.kill();
    };
  }, [filter, report === null]);
  if (!report) return <div className="rp-view" aria-busy="true" />;
  const sources = api.project.current()?.sources.length ?? 1;
  const many = sources > 1;
  const grouped = groupFindings(report.findings);
  const counts: Record<Filter, number> = { all: grouped.length, error: 0, warning: 0, note: 0 };
  for (const g of grouped) counts[g.finding.severity] += 1;
  const total = counts.all;
  const groups = byArea(grouped, filter);
  const options: readonly Filter[] = ["all", "error", "warning", "note"];
  return (
    <div className="rp-view">
      <div className="rp-page">
        <header className="rp-head">
          <div className="rp-head-text">
            <h1 className="rp-title">{api.t("view.check")}</h1>
            {total > 0 && (
              <p className="rp-summary">
                {[counts.error > 0 && api.t("check.errors", { count: counts.error }), counts.warning > 0 && api.t("check.warnings", { count: counts.warning }), counts.note > 0 && api.t("check.notes", { count: counts.note })].filter(Boolean).join(", ")}
              </p>
            )}
          </div>
          {total > 0 && (
            <div ref={tabs} className="rp-filters" role="radiogroup" aria-label={api.t("check.filter")}>
              <span className="zs-indicator rp-filter-indicator" aria-hidden="true" />
              {options.map((o) => (
                <button key={o} type="button" role="radio" aria-checked={filter === o} className="rp-filter" data-severity={o} disabled={counts[o] === 0} onClick={() => setFilter(o)}>
                  {api.t(o === "all" ? "check.all" : `check.section.${o}`)}
                  <span className="rp-filter-count">{counts[o]}</span>
                </button>
              ))}
            </div>
          )}
        </header>
        {total === 0 ? (
          <Clean api={api} glyphs={report.glyphs} />
        ) : (
          <div ref={list} className="rp-areas">
            {groups.map(({ area, items }) => (
              <section key={area} className="rp-area" aria-labelledby={`rp-area-${area}`}>
                <h2 id={`rp-area-${area}`} className="rp-heading">
                  {api.t(`check.area.${area}`)}
                </h2>
                <ul className="rp-list">
                  {items.map((g, i) => (
                    <Finding key={`${g.finding.code}-${g.sources[0] ?? ""}-${i}`} api={api} f={g.finding} sources={g.sources} many={many} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function ReportStatus({ api }: SlotProps) {
  const report = useReport(api, 1500);
  if (!report) return null;
  const label = report.errors > 0 ? api.t("check.errors", { count: report.errors }) : report.warnings > 0 ? api.t("check.warnings", { count: report.warnings }) : api.t("check.statusClean");
  return (
    <button type="button" className={`rp-status${report.errors > 0 ? " rp-status-error" : report.warnings > 0 ? " rp-status-warning" : ""}`} onClick={() => api.view.set("report.view")} title={api.t("command.showCheck")}>
      {label}
    </button>
  );
}
