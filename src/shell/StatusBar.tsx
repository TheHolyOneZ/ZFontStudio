import type { Studio } from "../core/api.ts";
import type { StatusContribution } from "../core/manifest.ts";

export function StatusBar({ studio, items }: { studio: Studio; items: StatusContribution[] }) {
  const { api } = studio;
  const start = items.filter((i) => i.align === "start");
  const center = items.filter((i) => i.align === "center");
  const end = items.filter((i) => i.align === "end");
  return (
    <footer className="status-bar" aria-label={api.t("shell.status")}>
      <div className="status-group status-group-start">
        {start.map((i) => (
          <i.component key={i.id} api={api} />
        ))}
      </div>
      <div className="status-group status-group-center">
        {center.map((i) => (
          <i.component key={i.id} api={api} />
        ))}
      </div>
      <div className="status-group status-group-end">
        {end.map((i) => (
          <i.component key={i.id} api={api} />
        ))}
      </div>
    </footer>
  );
}
