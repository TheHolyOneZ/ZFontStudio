import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import type { StudioApi } from "../../core/api.ts";
import { ABOUT_LINKS, shownUrl } from "./about.ts";

export function AboutSettings({ api }: { api: StudioApi }) {
  const [failed, setFailed] = useState(false);
  const open = async (url: string) => setFailed(!(await api.links.open(url)));
  return (
    <div className="st-about">
      <div className="st-about-head">
        <img className="st-about-icon" src="/app-icon.png" alt="" width={64} height={64} draggable={false} />
        <div className="st-about-name">
          <span className="st-about-title">ZFontStudio</span>
          <span className="st-about-version">{api.t("about.version", { version: api.version })}</span>
          <span className="st-about-tagline">{api.t("about.tagline")}</span>
        </div>
      </div>
      <section className="st-group st-card" aria-label={api.t("about.links")}>
        <h4 className="st-group-title">{api.t("about.links")}</h4>
        {ABOUT_LINKS.map((link) => (
          <div key={link.url} className="st-row">
            <span className="st-label">{api.t(link.label)}</span>
            <div className="st-control">
              <button type="button" className="st-link" aria-label={`${api.t(link.label)}, ${shownUrl(link.url)}`} onClick={() => void open(link.url)}>
                {shownUrl(link.url)}
                <ArrowUpRight size={13} strokeWidth={1.6} aria-hidden="true" />
              </button>
            </div>
          </div>
        ))}
      </section>
      {failed && (
        <p className="st-about-error" role="alert">
          {api.t("about.openFailed")}
        </p>
      )}
      <p className="st-about-legal">
        {api.t("about.copyright")}
        <br />
        {api.t("about.licence")}
      </p>
    </div>
  );
}
