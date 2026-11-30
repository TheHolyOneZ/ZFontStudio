import { useState } from "react";
import { decomposeComponents, nextAnchorName, placeAnchor, referencesGlyph, type GlyphRecord, type StudioApi, type Transform } from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { FieldRow, NumberField, TextField } from "../../ui/Field.tsx";

interface PartProps {
  readonly api: StudioApi;
  readonly glyphKey: string;
  readonly glyph: GlyphRecord;
  readonly source: string;
  readonly layer: string;
}

function update(api: StudioApi, key: string, label: Parameters<StudioApi["transact"]>[0], change: (g: GlyphRecord) => GlyphRecord) {
  api.transact(label, (tx) => {
    const g = tx.get<GlyphRecord>(key);
    if (!g) return;
    const next = change(g);
    if (next !== g) tx.set(key, next);
  });
}

const offset = (t: Transform, x: number, y: number): Transform => [t[0], t[1], t[2], t[3], x, y];

export function Components({ api, glyphKey, glyph, source, layer }: PartProps) {
  const [error, setError] = useState<string | null>(null);
  const lookup = api.glyphs.lookup(source, layer);
  const add = (text: string) => {
    const base = text.trim();
    if (!base) return setError(null);
    if (!lookup(base)) return setError(api.t("glyphinfo.noGlyph", { glyph: base }));
    if (referencesGlyph(base, glyph.name, lookup)) return setError(api.t("glyphinfo.cycle", { glyph: base }));
    setError(null);
    update(api, glyphKey, { key: "edit.addComponent", vars: { glyph: base } }, (g) => ({ ...g, components: [...g.components, { base, transform: [1, 0, 0, 1, 0, 0] }] }));
  };
  return (
    <section className="gi-section" aria-label={api.t("glyphinfo.components")}>
      <div className="gi-section-head">
        <span className="zs-field-label">{api.t("glyphinfo.components")}</span>
        {glyph.components.length > 0 && (
          <Button
            onClick={() =>
              update(api, glyphKey, { key: "edit.decompose", vars: { count: glyph.components.length } }, (g) => decomposeComponents(g, lookup))
            }
          >
            {api.t("glyphinfo.decomposeAll")}
          </Button>
        )}
      </div>
      {glyph.components.map((c, i) => (
        <div key={`${i}:${c.base}`} className="gi-item">
          <div className="gi-item-head gi-item-head-center">
            <button type="button" className="gi-link" onClick={() => api.glyph.set({ source, layer, glyph: c.base })} disabled={!lookup(c.base)}>
              {c.base}
            </button>
            {!lookup(c.base) && <span className="gi-missing">{api.t("glyphinfo.missing")}</span>}
            <Button
              className="gi-item-action"
              onClick={() => update(api, glyphKey, { key: "edit.decompose", vars: { count: 1 } }, (g) => decomposeComponents(g, lookup, new Set([i])))}
            >
              {api.t("glyphinfo.decompose")}
            </Button>
          </div>
          <FieldRow>
            <NumberField
              label="X"
              value={c.transform[4]}
              onCommit={(x) =>
                update(api, glyphKey, { key: "edit.moveComponent", vars: { glyph: c.base } }, (g) => ({
                  ...g,
                  components: g.components.map((k, j) => (j === i ? { ...k, transform: offset(k.transform, Math.round(x), k.transform[5]) } : k)),
                }))
              }
            />
            <NumberField
              label="Y"
              value={c.transform[5]}
              onCommit={(y) =>
                update(api, glyphKey, { key: "edit.moveComponent", vars: { glyph: c.base } }, (g) => ({
                  ...g,
                  components: g.components.map((k, j) => (j === i ? { ...k, transform: offset(k.transform, k.transform[4], Math.round(y)) } : k)),
                }))
              }
            />
          </FieldRow>
        </div>
      ))}
      <TextField label={api.t("glyphinfo.addComponent")} value="" placeholder="acutecomb" error={error} onCommit={add} />
    </section>
  );
}

export function Anchors({ api, glyphKey, glyph, source }: PartProps) {
  const [error, setError] = useState<string | null>(null);
  const metrics = api.glyphs.metrics(source);
  const rename = (i: number, text: string) => {
    const name = text.trim();
    if (!name) return setError(api.t("glyphinfo.anchorName"));
    if (glyph.anchors.some((a, j) => j !== i && a.name === name)) return setError(api.t("glyphinfo.anchorTaken", { name }));
    setError(null);
    update(api, glyphKey, { key: "edit.renameAnchor", vars: { name } }, (g) => ({ ...g, anchors: g.anchors.map((a, j) => (j === i ? { ...a, name } : a)) }));
  };
  const move = (i: number, axis: "x" | "y", v: number) =>
    update(api, glyphKey, { key: "edit.moveAnchor", vars: { name: glyph.anchors[i]?.name ?? "" } }, (g) => ({
      ...g,
      anchors: g.anchors.map((a, j) => (j === i ? { ...a, [axis]: Math.round(v) } : a)),
    }));
  return (
    <section className="gi-section" aria-label={api.t("glyphinfo.anchors")}>
      <div className="gi-section-head">
        <span className="zs-field-label">{api.t("glyphinfo.anchors")}</span>
        <Button
          onClick={() => {
            const name = nextAnchorName(glyph);
            update(api, glyphKey, { key: "edit.addAnchor", vars: { name } }, (g) => placeAnchor(g, name, metrics));
          }}
        >
          {api.t("glyphinfo.addAnchor")}
        </Button>
      </div>
      {glyph.anchors.map((a, i) => (
        <div key={i} className="gi-item">
          <div className="gi-item-head">
            <TextField label={api.t("glyphinfo.anchorLabel")} value={a.name ?? ""} onCommit={(t) => rename(i, t)} />
            <Button
              className="gi-item-action"
              aria-label={api.t("glyphinfo.removeAnchor", { name: a.name ?? "" })}
              onClick={() => update(api, glyphKey, { key: "edit.removeAnchor", vars: { name: a.name ?? "" } }, (g) => ({ ...g, anchors: g.anchors.filter((_, j) => j !== i) }))}
            >
              {api.t("glyphinfo.remove")}
            </Button>
          </div>
          <FieldRow>
            <NumberField label="X" value={a.x} onCommit={(v) => move(i, "x", v)} />
            <NumberField label="Y" value={a.y} onCommit={(v) => move(i, "y", v)} />
          </FieldRow>
        </div>
      ))}
      {error && (
        <p className="zs-field-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
