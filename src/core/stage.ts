export interface StageAccess {
  hold(key: string): void;
  release(key: string): void;
  busy(ignore?: string): boolean;
  whenFree(run: () => void, ignore?: string): () => void;
}

interface Waiting {
  readonly run: () => void;
  readonly ignore: string | undefined;
}

export function createStage(): StageAccess {
  const holds = new Set<string>();
  const waiting = new Set<Waiting>();
  const busy = (ignore?: string) => [...holds].some((h) => h !== ignore);
  return {
    hold(key) {
      holds.add(key);
    },
    release(key) {
      if (!holds.delete(key)) return;
      for (const w of [...waiting]) {
        if (busy(w.ignore)) continue;
        waiting.delete(w);
        w.run();
      }
    },
    busy,
    whenFree(run, ignore) {
      if (!busy(ignore)) {
        run();
        return () => {};
      }
      const entry = { run, ignore };
      waiting.add(entry);
      return () => {
        waiting.delete(entry);
      };
    },
  };
}
