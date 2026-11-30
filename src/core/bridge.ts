export type BridgeMessage =
  | { readonly type: "hello" | "capabilities"; readonly app: string; readonly version: string; readonly capabilities: readonly string[] }
  | { readonly type: "open-font"; readonly paths: readonly string[] }
  | { readonly type: "test-install"; readonly path: string; readonly family: string }
  | { readonly type: "end-test"; readonly family: string }
  | { readonly type: "font-changed"; readonly path: string }
  | { readonly type: "reveal-in-library"; readonly family: string }
  | { readonly type: "ack" }
  | { readonly type: "refused"; readonly reason: string };

export interface BridgePeer {
  readonly app: string;
  readonly version: string;
  readonly capabilities: readonly string[];
}

export interface BridgeBackend {
  start(): Promise<boolean>;
  stop(): Promise<void>;
  manager(): Promise<BridgePeer | null>;
  send(message: BridgeMessage): Promise<BridgeMessage>;
  testFolder(): Promise<string>;
  takePending(): Promise<string[]>;
  onOpen(listener: (paths: string[]) => void): Promise<() => void>;
  onChanged(listener: (path: string) => void): Promise<() => void>;
}

export interface BridgeAccess {
  available(): boolean;
  running(): boolean;
  manager(): BridgePeer | null;
  supports(capability: string): boolean;
  start(): Promise<boolean>;
  stop(): Promise<void>;
  refresh(): Promise<BridgePeer | null>;
  send(message: BridgeMessage): Promise<BridgeMessage | null>;
  testFolder(): Promise<string | null>;
  takePending(): Promise<string[]>;
  onOpen(listener: (paths: string[]) => void): () => void;
  onChanged(listener: (path: string) => void): () => void;
  subscribe(listener: () => void): () => void;
  version(): number;
}

export function samePeer(a: BridgePeer | null, b: BridgePeer | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.app === b.app && a.version === b.version && a.capabilities.length === b.capabilities.length && a.capabilities.every((c, i) => c === b.capabilities[i]);
}

export function createBridge(backend?: BridgeBackend): BridgeAccess {
  const listeners = new Set<() => void>();
  const openers = new Set<(paths: string[]) => void>();
  const watchers = new Set<(path: string) => void>();
  let revision = 0;
  let running = false;
  let peer: BridgePeer | null = null;
  let wired = false;
  let asking: Promise<BridgePeer | null> | null = null;
  const notify = () => {
    revision += 1;
    for (const l of [...listeners]) l();
  };
  const setPeer = (next: BridgePeer | null) => {
    if (samePeer(peer, next)) return;
    peer = next;
    notify();
  };
  const wire = () => {
    if (wired || !backend) return;
    wired = true;
    void backend.onOpen((paths) => {
      for (const l of [...openers]) l(paths);
    });
    void backend.onChanged((path) => {
      for (const l of [...watchers]) l(path);
    });
  };
  return {
    available: () => !!backend,
    running: () => running,
    manager: () => peer,
    supports: (capability) => running && !!peer && peer.capabilities.includes(capability),
    async start() {
      if (!backend) return false;
      running = await backend.start().catch(() => false);
      notify();
      return running;
    },
    async stop() {
      if (!backend) return;
      await backend.stop().catch(() => undefined);
      running = false;
      peer = null;
      notify();
    },
    refresh() {
      if (!backend || !running) {
        setPeer(null);
        return Promise.resolve(null);
      }
      if (asking) return asking;
      const pending = backend
        .manager()
        .catch(() => null)
        .then((next) => {
          asking = null;
          const live = running ? next : null;
          setPeer(live);
          return live;
        });
      asking = pending;
      return pending;
    },
    async send(message) {
      if (!backend || !running) return null;
      try {
        return await backend.send(message);
      } catch {
        setPeer(null);
        return null;
      }
    },
    async testFolder() {
      return backend ? backend.testFolder().catch(() => null) : null;
    },
    async takePending() {
      return backend ? backend.takePending().catch(() => []) : [];
    },
    onOpen(listener) {
      wire();
      openers.add(listener);
      return () => openers.delete(listener);
    },
    onChanged(listener) {
      wire();
      watchers.add(listener);
      return () => watchers.delete(listener);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    version: () => revision,
  };
}
