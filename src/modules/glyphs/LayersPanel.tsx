import { useSyncExternalStore } from "react";
import { Eye, EyeOff, Lock, LockOpen } from "lucide-react";
import type { GlyphRecord, SlotProps, StudioApi } from "../../core/api.ts";
import { useObservable, useRecord, useRevision, useSetting } from "../../ui/hooks.ts";
import { BACKGROUND } from "./extras.ts";
import { editLayer, layersOf, layerShown, lockedLayers, MASK, toggleLock, toggleShown } from "./layers.ts";
import { sessionFor } from "./session.ts";

function layerName(api: StudioApi, layer: string, base: string | null): string {
  if (layer === base) return api.t("layers.main");
  if (layer === BACKGROUND) return api.t("layers.background");
  if (layer === MASK) return api.t("layers.mask");
  return layer;
}

export function LayersPanel({ api }: SlotProps) {
  const session = sessionFor(api);
  useSyncExternalStore(session.subscribe, session.version);
  useSetting<boolean>(api, "glyphs.background");
  useRevision(api);
  const ref = useObservable(api.glyph);
  useRecord(api, ref ? api.keys.lib(ref.source) : "");
  if (!ref) return <p className="tf-empty">{api.t("layers.none")}</p>;
  const base = api.glyphs.defaultLayer(ref.source);
  const locked = lockedLayers(api, ref.source);
  const all = layersOf(api, ref.source);
  const firstOther = all.findIndex((l) => l !== base && l !== BACKGROUND && l !== MASK);
  return (
    <ul className="ly">
      {all.map((layer, index) => {
        const name = layerName(api, layer, base);
        const current = layer === ref.layer;
        const g = api.document.get<GlyphRecord>(api.keys.glyph(ref.source, layer, ref.glyph));
        const filled = !!g && (g.contours.length > 0 || g.components.length > 0);
        const shown = layerShown(api, layer);
        const lock = locked.has(layer);
        const showLabel = api.t(shown ? "layers.hide" : "layers.show", { name });
        const lockLabel = api.t(lock ? "layers.unlock" : "layers.lock", { name });
        const heading = index === firstOther ? "layers.others" : layer === BACKGROUND ? "layers.behind" : null;
        return [
          heading && (
            <li key={`h-${layer}`} role="presentation" className="ly-group">
              {api.t(heading)}
            </li>
          ),
          <li key={layer} className="ly-row" data-current={current || undefined}>
            <button type="button" className="ly-name" aria-pressed={current} data-empty={!filled || undefined} onClick={() => editLayer(api, layer)}>
              {name}
            </button>
            <button type="button" className="ly-icon" data-on={shown || current || undefined} disabled={current} aria-pressed={shown} aria-label={showLabel} title={showLabel} onClick={() => toggleShown(api, layer)}>
              {shown || current ? <Eye size={13} /> : <EyeOff size={13} />}
            </button>
            <button type="button" className="ly-icon" data-on={lock || undefined} aria-pressed={lock} aria-label={lockLabel} title={lockLabel} onClick={() => toggleLock(api, ref.source, layer)}>
              {lock ? <Lock size={13} /> : <LockOpen size={13} />}
            </button>
          </li>,
        ];
      })}
    </ul>
  );
}
