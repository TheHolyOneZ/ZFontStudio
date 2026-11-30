import { applyFix, isNote, type CompatProblem, type GlyphRecord, type StudioApi } from "../../core/api.ts";

export function InterpolationInfo({ api, name }: { api: StudioApi; name: string }) {
  const space = api.interpolation.space();
  if (typeof space === "string") return null;
  const all = api.interpolation.problems(name);
  const problems = all.filter((p) => !isNote(p));
  const sparse = all.filter(isNote).length;
  const fix = (p: CompatProblem) => {
    if (!p.fix) return;
    const key = api.keys.glyph(space.sources[p.master], space.layers[p.master], name);
    api.transact({ key: "edit.fixInterpolation", vars: { glyph: name } }, (tx) => {
      const rec = tx.get<GlyphRecord>(key);
      if (rec) tx.set(key, applyFix(rec, p.fix!));
    });
  };
  return (
    <div className="zs-field zs-field-wide">
      <span className="zs-field-label">{api.t("glyphinfo.interpolation")}</span>
      {problems.length === 0 ? (
        <p className="gi-ok">{api.t("glyphinfo.interpolates", { count: space.sources.length - sparse })}</p>
      ) : (
        <ul className="gi-interp">
          {problems.map((p, i) => (
            <li key={i}>
              <span>{api.t(`interp.${p.kind}`, { master: space.names[p.master], contour: (p.contour ?? 0) + 1 })}</span>
              {p.fix && (
                <button type="button" className="gi-link" onClick={() => fix(p)}>
                  {api.t(`interp.fix.${p.fix.kind}`)}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {sparse > 0 && <p className="gi-sub">{api.t("glyphinfo.sparse", { count: sparse })}</p>}
    </div>
  );
}
