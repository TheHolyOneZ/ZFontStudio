import { useSyncExternalStore } from "react";
import { openTarget, type InfoRecord, type ModuleManifest, type SlotProps, type StudioApi, type TKey } from "../../core/api.ts";
import { familyName, sameFile } from "./logic.ts";
import "./bridge.css";

const POLL_MS = 4000;
const NOTE_MS = 6000;

interface BridgeState {
  testing: string | null;
  note: { key: TKey; family: string } | null;
  timer: ReturnType<typeof setTimeout> | null;
  revision: number;
  readonly listeners: Set<() => void>;
}

const states = new WeakMap<StudioApi, BridgeState>();

function stateOf(api: StudioApi): BridgeState {
  let st = states.get(api);
  if (!st) {
    st = { testing: null, note: null, timer: null, revision: 0, listeners: new Set() };
    states.set(api, st);
  }
  return st;
}

function changed(st: BridgeState) {
  st.revision += 1;
  for (const l of [...st.listeners]) l();
}

function note(api: StudioApi, key: TKey, family = "") {
  const st = stateOf(api);
  if (st.timer) clearTimeout(st.timer);
  st.note = { key, family };
  st.timer = setTimeout(() => {
    st.note = null;
    st.timer = null;
    changed(st);
  }, NOTE_MS);
  changed(st);
}

const hasProject = (api: StudioApi) => api.project.current() !== undefined;

function familyOf(api: StudioApi): string {
  const project = api.project.current();
  const sid = api.master.get() ?? project?.sources[0];
  const info = sid ? api.document.get<InfoRecord>(api.keys.info(sid)) : undefined;
  return familyName(info?.fields["familyName"], project?.name ?? "");
}

async function openFrom(api: StudioApi, path: string | undefined) {
  if (!path) return;
  const target = openTarget(path);
  if (target === "project") await api.project.openPath(path);
  else if (target === "font") await api.fonts.start(path);
  else note(api, "bridge.cannotOpen");
}

async function endTest(api: StudioApi) {
  const st = stateOf(api);
  const family = st.testing;
  if (!family) return;
  st.testing = null;
  changed(st);
  const reply = await api.bridge.send({ type: "end-test", family });
  note(api, reply?.type === "ack" ? "bridge.ended" : "bridge.unreachable", family);
}

async function runTest(api: StudioApi) {
  const st = stateOf(api);
  if (st.testing) await endTest(api);
  const family = familyOf(api);
  const folder = await api.bridge.testFolder();
  if (!folder) return note(api, "bridge.failed", family);
  if (!(await api.exports.run("staticTtf", { folder }))) return;
  const fonts = api.exports.result()?.fonts ?? [];
  api.exports.dismiss();
  let installed = 0;
  for (const font of fonts) {
    const reply = await api.bridge.send({ type: "test-install", path: font.path, family });
    if (reply?.type === "ack") installed += 1;
  }
  if (installed > 0) {
    st.testing = family;
    changed(st);
    note(api, "bridge.installed", family);
  } else note(api, "bridge.refused", family);
}

function BridgeStatus({ api }: SlotProps) {
  const st = stateOf(api);
  useSyncExternalStore(api.bridge.subscribe, api.bridge.version);
  useSyncExternalStore(
    (l) => {
      st.listeners.add(l);
      return () => st.listeners.delete(l);
    },
    () => st.revision,
  );
  if (!api.bridge.running() || !api.bridge.manager()) return null;
  const text = st.note ? api.t(st.note.key, { family: st.note.family }) : st.testing ? api.t("bridge.testing", { family: st.testing }) : api.t("bridge.linked");
  return (
    <span className="br-status" role="status">
      <span className="br-dot" data-testing={st.testing ? "" : undefined} aria-hidden="true" />
      <span className="br-text">{text}</span>
      {st.testing && (
        <button type="button" className="br-end" onClick={() => void endTest(api)}>
          {api.t("bridge.end")}
        </button>
      )}
    </span>
  );
}

const manifest: ModuleManifest = {
  id: "bridge",
  name: "module.bridge",
  modes: ["designer", "beginner"],
  activate: (api) => {
    let timer: ReturnType<typeof setInterval> | null = null;
    let syncing = false;
    const sync = async () => {
      if (syncing) return;
      syncing = true;
      const on = api.settings.get<boolean>("bridge.enabled") === true;
      if (on && !api.bridge.running()) {
        if (await api.bridge.start()) {
          await api.bridge.refresh();
          timer = setInterval(() => void api.bridge.refresh(), POLL_MS);
        }
      } else if (!on && api.bridge.running()) {
        if (timer) clearInterval(timer);
        timer = null;
        await api.bridge.stop();
      }
      syncing = false;
    };
    api.settings.subscribe(() => void sync());
    api.bridge.subscribe(() => {
      const st = stateOf(api);
      if (!api.bridge.manager() && st.testing) {
        st.testing = null;
        changed(st);
      }
    });
    api.bridge.onOpen((paths) => void openFrom(api, paths[0]));
    api.bridge.onChanged((path) => {
      const project = api.project.current();
      if (project?.path && sameFile(project.path, path, api.platform !== "linux") && api.project.unsaved.count() === 0) void api.project.openPath(project.path);
    });
    if (typeof window !== "undefined") window.addEventListener("focus", () => void api.bridge.refresh());
    void sync().then(async () => openFrom(api, (await api.bridge.takePending())[0]));
  },
  contributes: {
    settings: [{ id: "bridge.enabled", title: "setting.bridge", type: "boolean", default: true }],
    commands: [
      {
        id: "bridge.test",
        title: "command.bridgeTest",
        enabled: (api) => hasProject(api) && api.bridge.supports("test-install") && api.exports.running() === null,
        run: (api) => runTest(api),
      },
      {
        id: "bridge.end-test",
        title: "command.bridgeEndTest",
        enabled: (api) => stateOf(api).testing !== null && api.bridge.supports("end-test"),
        run: (api) => endTest(api),
      },
      {
        id: "bridge.reveal",
        title: "command.bridgeReveal",
        enabled: (api) => hasProject(api) && api.bridge.supports("reveal-in-library"),
        run: async (api) => {
          const reply = await api.bridge.send({ type: "reveal-in-library", family: familyOf(api) });
          if (reply?.type !== "ack") note(api, "bridge.unreachable", familyOf(api));
        },
      },
    ],
    status: [{ id: "bridge.status", align: "end", component: BridgeStatus, order: 4 }],
  },
};

export default manifest;
