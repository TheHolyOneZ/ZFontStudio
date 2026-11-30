import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import type { SlotProps, StudioApi } from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { useEntrance } from "../../ui/motion.ts";
import { PathArt, type ArtHandle } from "./PathArt.tsx";
import { PATH_IDS, PATHS, type PathId } from "./paths.ts";
import { choosePath } from "./state.ts";
import "./guide.css";

export async function startPath(api: StudioApi, path: PathId) {
  choosePath(api, path);
  const first = PATHS[path][0];
  if (first.action) await api.commands.execute(first.action.command, first.action.args);
}

function PathCard({ api, id, busy, onStart, delay, autoplay }: { api: StudioApi; id: PathId; busy: boolean; onStart: () => void; delay: number; autoplay: boolean }) {
  const art = useRef<ArtHandle>(null);
  return (
    <li className="gd-card" data-path={id}>
      <button type="button" className="gd-card-button" disabled={busy} onClick={onStart} onPointerEnter={() => art.current?.play()} onFocus={() => art.current?.play()}>
        <span className="gd-card-art">
          <PathArt ref={art} kind={id} delay={delay} autoplay={autoplay} />
        </span>
        <span className="gd-card-text">
          <span className="gd-card-title">{api.t(`guide.path.${id}`)}</span>
          <span className="gd-card-body">{api.t(`guide.pathBody.${id}`)}</span>
        </span>
        <span className="gd-card-go">
          {api.t("guide.start")}
          <span className="gd-card-go-icon" aria-hidden="true">
            <ArrowRight size={13} strokeWidth={1.75} />
          </span>
        </span>
      </button>
    </li>
  );
}

export function GuideStart({ api }: SlotProps) {
  const [busy, setBusy] = useState(false);
  const [artReady, setArtReady] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    await fn();
    setBusy(false);
  };
  useEntrance(api.stage, root, (tl) => {
    tl.from(".gd-reveal", { y: 12, autoAlpha: 0, duration: 0.7, stagger: 0.04 }, 0).from(".gd-card", { y: 18, autoAlpha: 0, duration: 0.8, stagger: 0.07 }, 0.1);
  });
  useEffect(() => api.stage.whenFree(() => setArtReady(true)), [api]);
  return (
    <div ref={root} className="gd-start">
      <header className="gd-head">
        <h1 className="gd-title gd-reveal">{api.t("guide.title")}</h1>
        <p className="gd-lead gd-reveal">{api.t("guide.lead")}</p>
      </header>
      <ul className="gd-bento">
        {PATH_IDS.map((id, i) => (
          <PathCard key={id} api={api} id={id} busy={busy} delay={0.25 + i * 0.12} autoplay={artReady} onStart={() => void run(() => startPath(api, id))} />
        ))}
      </ul>
      <footer className="gd-foot gd-reveal">
        <span>{api.t("guide.already")}</span>
        <Button disabled={busy} onClick={() => void run(() => api.commands.execute("project.open-file"))}>
          {api.t("command.openFile")}
        </Button>
        <Button disabled={busy} onClick={() => void run(() => api.commands.execute("project.open-folder"))}>
          {api.t("command.openFolder")}
        </Button>
        <button type="button" className="gd-link" onClick={() => api.setMode("designer")}>
          {api.t("guide.fullEditor")}
        </button>
      </footer>
    </div>
  );
}
