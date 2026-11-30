import { useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { FilePlus2, FileType2, Folder, FolderOpen, X, type LucideProps } from "lucide-react";
import specimenFont from "@fontsource-variable/inter/files/inter-latin-opsz-normal.woff2?url";
import type { SlotProps, StudioApi, TKey } from "../../core/api.ts";
import { Kbd } from "../../ui/Button.tsx";
import { useSetting } from "../../ui/hooks.ts";
import { useEntrance } from "../../ui/motion.ts";
import VariableProximity from "../../ui/bits/VariableProximity.tsx";
import { openNewFont } from "./NewFont.tsx";
import { ago, folderOf, parseRecent } from "./recent.ts";
import "./start.css";

let specimenLoaded: Promise<void> | null = null;

function loadSpecimen(): Promise<void> {
  specimenLoaded ??= new FontFace("ZS Specimen", `url(${specimenFont})`, { weight: "100 900" })
    .load()
    .then((face) => {
      document.fonts.add(face);
    })
    .catch(() => undefined);
  return specimenLoaded;
}

interface Action {
  readonly id: string;
  readonly title: TKey;
  readonly body: TKey;
  readonly icon: ComponentType<LucideProps>;
  readonly run: () => void;
  readonly keys: string | null;
}

export function StartView({ api, describe }: SlotProps & { describe: (api: StudioApi) => string | null }) {
  const { t } = api;
  const root = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [fontReady, setFontReady] = useState(false);
  const raw = useSetting<string>(api, "project.recent");
  const recent = useMemo(() => parseRecent(raw), [raw]);
  const now = Date.now();

  const run = (command: string) => async () => {
    setBusy(true);
    await api.commands.execute(command);
    setBusy(false);
  };
  const actions: Action[] = [
    ...(api.project.canCreate() ? [{ id: "new", title: "command.newFont" as TKey, body: "start.newBody" as TKey, icon: FilePlus2, run: () => openNewFont(api), keys: api.commands.shortcutLabel("project.new") }] : []),
    { id: "file", title: "command.openFile", body: "start.fileBody", icon: FolderOpen, run: () => void run("project.open-file")(), keys: api.commands.shortcutLabel("project.open-file") },
    { id: "folder", title: "command.openFolder", body: "start.folderBody", icon: Folder, run: () => void run("project.open-folder")(), keys: api.commands.shortcutLabel("project.open-folder") },
    ...(api.fonts.available() ? [{ id: "font", title: "command.openFont" as TKey, body: "start.fontBody" as TKey, icon: FileType2, run: () => void run("project.open-font")(), keys: null }] : []),
  ];

  useEffect(() => {
    void loadSpecimen().then(() => setFontReady(true));
  }, []);
  useEntrance(api.stage, root, (tl) => {
    tl.from(".ts-reveal", { y: 14, autoAlpha: 0, duration: 0.7, stagger: 0.05 }, 0.05).from(".ts-card", { autoAlpha: 0, scale: 0.985, duration: 0.9 }, 0.15);
  });

  const failure = describe(api);
  const forget = (path: string) => api.settings.set("project.recent", JSON.stringify(recent.filter((r) => r.path !== path)));
  const when = (at: number) => {
    const a = ago(at, now);
    return a.unit === "now" ? t("start.ago.now") : t(`start.ago.${a.unit}`, { count: a.count });
  };

  return (
    <div ref={root} className="ts-start">
      <div className="ts-grid">
        <section className="ts-side" aria-labelledby="ts-title">
          <h1 id="ts-title" className="ts-title ts-reveal">
            {t("welcome.title")}
          </h1>
          <p className="ts-lead ts-reveal">{t("welcome.body")}</p>
          <ul className="ts-actions">
            {actions.map((a) => (
              <li key={a.id} className="ts-reveal">
                <button type="button" className="ts-action" data-primary={a.id === "new" || undefined} disabled={busy} onClick={a.run}>
                  <span className="ts-action-icon" aria-hidden="true">
                    <a.icon size={17} strokeWidth={1.5} />
                  </span>
                  <span className="ts-action-text">
                    <span className="ts-action-title">{t(a.title)}</span>
                    <span className="ts-action-body">{t(a.body)}</span>
                  </span>
                  {a.keys && <Kbd>{a.keys}</Kbd>}
                </button>
              </li>
            ))}
          </ul>
          {failure && (
            <p className="ts-error ts-reveal" role="alert">
              {failure}
            </p>
          )}
          <h2 className="ts-recent-title ts-reveal">{t("start.recent")}</h2>
          {recent.length === 0 ? (
            <p className="ts-recent-empty ts-reveal">{t("start.recentNone")}</p>
          ) : (
            <ul className="ts-recent">
              {recent.map((r) => (
                <li key={r.path} className="ts-recent-row ts-reveal">
                  <button type="button" className="ts-recent-open" title={r.path} disabled={busy} onClick={() => void api.project.openPath(r.path)}>
                    <span className="ts-recent-name">{r.name}</span>
                    <span className="ts-recent-path">{folderOf(r.path)}</span>
                    <span className="ts-recent-when">{when(r.at)}</span>
                  </button>
                  <button type="button" className="ts-recent-forget" aria-label={t("start.forget", { name: r.name })} title={t("start.forget", { name: r.name })} onClick={() => forget(r.path)}>
                    <X size={13} strokeWidth={1.5} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <figure className="ts-card" aria-label={t("start.specimen")}>
          <div ref={card} className="ts-card-core" data-ready={fontReady || undefined}>
            <div className="ts-specimen">
              <VariableProximity
                label="Hamburgefonstiv"
                fromFontVariationSettings="'wght' 240, 'opsz' 32"
                toFontVariationSettings="'wght' 820, 'opsz' 32"
                containerRef={card}
                radius={140}
                falloff="gaussian"
                idleWave
                className="ts-specimen-line"
              />
              <VariableProximity
                label="Aa Gg Rr Ss 0123"
                fromFontVariationSettings="'wght' 240, 'opsz' 32"
                toFontVariationSettings="'wght' 820, 'opsz' 32"
                containerRef={card}
                radius={140}
                falloff="gaussian"
                className="ts-specimen-line ts-specimen-small"
              />
              <VariableProximity
                label="The quick brown fox jumps over the lazy dog"
                fromFontVariationSettings="'wght' 300, 'opsz' 14"
                toFontVariationSettings="'wght' 700, 'opsz' 14"
                containerRef={card}
                radius={90}
                falloff="gaussian"
                className="ts-specimen-text"
              />
            </div>
            <figcaption className="ts-caption">{t("start.specimen")}</figcaption>
          </div>
        </figure>
      </div>
    </div>
  );
}
